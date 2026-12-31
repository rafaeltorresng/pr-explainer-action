const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
const words = JSON.parse($('#words').textContent);
const calm = matchMedia('(prefers-reduced-motion: reduce)');
const root = document.documentElement;
root.classList.add('js');

/* Theme. Storage can be blocked in sandboxed frames, so it is only a convenience. */
const memory = {
  get(key) { try { return localStorage.getItem(key); } catch { return null; } },
  set(key, value) { try { localStorage.setItem(key, value); } catch { /* Not kept. */ } }
};
const themeButton = $('[data-theme-toggle]');
function setTheme(theme) {
  root.dataset.theme = theme;
  const next = theme === 'dark' ? 'light' : 'dark';
  themeButton.textContent = words.theme[next];
  themeButton.setAttribute('aria-label', words.themeSwitch[next]);
  const bar = $('meta[name="theme-color"]');
  if (bar) bar.content = getComputedStyle(root).getPropertyValue('--page').trim();
}
setTheme(memory.get('pr-explainer-theme') || root.dataset.theme);
themeButton.addEventListener('click', () => {
  const next = root.dataset.theme === 'dark' ? 'light' : 'dark';
  setTheme(next);
  memory.set('pr-explainer-theme', next);
});

/* Margin art and mascot. */
const spine = createSpine($('.spine canvas'), { still: calm.matches });
calm.addEventListener('change', () => { if (spine) spine.setStill(calm.matches); });
const mascot = $('.mascot');
let mascotTimer = 0;
function pose(name, hold = 0) {
  if (!mascot) return;
  $$('[data-pose]', mascot).forEach((image) => { image.hidden = image.dataset.pose !== name; });
  stir();
  clearTimeout(mascotTimer);
  if (hold) mascotTimer = setTimeout(() => pose('laptop'), hold);
}

/* Nothing moves for more than five seconds unless the reader does something. */
let stillTimer = 0;
function stir() {
  if (spine) spine.stir();
  if (!mascot || calm.matches) return;
  const stills = $$('source', mascot);
  const freeze = (media) => stills.forEach((source) => { source.media = media; });
  freeze('(prefers-reduced-motion: reduce)');
  clearTimeout(stillTimer);
  stillTimer = setTimeout(() => freeze('all'), 4800);
}

/* Contents: the section crossing the upper third of the window is the current one. */
const links = $$('.contents a');
const sections = links.map((link) => $(link.getAttribute('href')));
let shown = -1;
function markCurrent() {
  const line = innerHeight * 0.34;
  let index = 0;
  sections.forEach((section, position) => { if (section.getBoundingClientRect().top <= line) index = position; });
  if (innerHeight + scrollY >= root.scrollHeight - 4) index = sections.length - 1;
  links.forEach((link, position) => {
    if (position === index) link.setAttribute('aria-current', 'true');
    else link.removeAttribute('aria-current');
  });
  const bar = $('.contents-bar');
  if (bar && links[index].offsetParent) {
    bar.style.transform = `translateY(${links[index].offsetTop}px) scaleY(${links[index].offsetHeight})`;
  }
  if (index === shown) return;
  shown = index;
  if (spine) spine.show(Number(links[index].dataset.ramp));
  stir();
}
let queued = false;
const queueMark = () => {
  if (queued) return;
  queued = true;
  requestAnimationFrame(() => { queued = false; markCurrent(); });
};
addEventListener('scroll', queueMark, { passive: true });
addEventListener('resize', queueMark);
markCurrent();
const menu = $('.menu');
const menuButton = $('summary', menu);
const menuLabel = $('.menu-label', menu);
const wide = matchMedia('(min-width: 961px)');
/* Beside the page the contents are always open, so there is nothing to toggle. */
function layoutMenu() {
  menu.open = wide.matches;
  if (wide.matches) menuButton.tabIndex = -1;
  else menuButton.removeAttribute('tabindex');
  queueMark();
}
layoutMenu();
wide.addEventListener('change', layoutMenu);
menu.addEventListener('toggle', () => {
  menuLabel.textContent = menu.open ? words.close : words.contents;
  queueMark();
});
menuButton.addEventListener('click', (event) => { if (wide.matches) event.preventDefault(); });
links.forEach((link) => link.addEventListener('click', () => { if (!wide.matches) menu.open = false; }));
document.addEventListener('keydown', (event) => {
  if (event.key !== 'Escape' || wide.matches || !menu.open) return;
  menu.open = false;
  menuButton.focus();
});

/* A used answer keeps its focus: a disabled button would drop it. */
const settled = (option) => option.getAttribute('aria-disabled') === 'true';
const settle = (option) => option.setAttribute('aria-disabled', 'true');

/* A link to code on this page lights the lines up once. */
document.addEventListener('click', (event) => {
  const link = event.target.closest('a[href^="#c-"]');
  const target = link && $(link.getAttribute('href'));
  if (!target) return;
  target.classList.remove('flash');
  requestAnimationFrame(() => target.classList.add('flash'));
});

/* Guess first. Without this script the answer is simply part of the page. */
$$('[data-predict]').forEach((box) => {
  const answer = Number(box.dataset.predict);
  const options = $$('.option', box);
  const reveal = $(`#${box.dataset.reveals}`);
  const verdict = $('.verdict', box);
  const skip = $('[data-skip]', box);
  const after = $('.after-guess', box);
  reveal.classList.add('held');
  reveal.inert = true;
  const open = () => {
    reveal.classList.remove('held');
    reveal.inert = false;
    skip.hidden = true;
  };
  skip.addEventListener('click', () => {
    choose(-1);
    after.focus({ preventScroll: true });
    open();
  });
  function choose(index) {
    options.forEach((option, position) => {
      settle(option);
      if (position === answer) option.dataset.state = 'right';
      else if (position === index) option.dataset.state = 'wrong';
    });
    verdict.textContent = index === answer ? words.predictRight : index >= 0 ? words.predictWrong : '';
    box.classList.add('answered');
  }
  options.forEach((option, index) => option.addEventListener('click', () => {
    if (settled(option)) return;
    choose(index);
    after.focus({ preventScroll: true });
    pose(index === answer ? 'cheer' : 'think', 2600);
    open();
  }));
});

/* The trace is a finished figure. Stepping only dims what has not happened yet. */
$$('[data-trace]').forEach((figure) => {
  const steps = $$('.trace-step', figure);
  const controls = $('.trace-controls', figure);
  const [play, back, next, all] = ['play', 'back', 'next', 'all'].map((name) => $(`[data-${name}]`, controls));
  const count = $('.trace-count', controls);
  let position = -1;
  controls.hidden = false;
  function go(to) {
    position = to;
    const walking = position >= 0;
    figure.classList.toggle('walking', walking);
    steps.forEach((step, index) => {
      step.classList.toggle('ahead', walking && index > position);
      step.classList.toggle('here', walking && index === position);
    });
    play.hidden = walking;
    [back, next, all, count].forEach((element) => { element.hidden = !walking; });
    // Focus leaves a button before it is disabled, or it would be lost.
    const focused = document.activeElement;
    if (focused === next && position >= steps.length - 1) back.focus();
    if (focused === back && position <= 0) next.focus();
    back.disabled = position <= 0;
    next.disabled = position >= steps.length - 1;
    if (walking) {
      const box = steps[position].getBoundingClientRect();
      if (box.bottom > innerHeight - 20 || box.top < 90) scrollBy({ top: box.top - innerHeight * 0.4, behavior: calm.matches ? 'auto' : 'smooth' });
    }
    count.textContent = walking ? words.traceCount.replace('{0}', position + 1).replace('{1}', steps.length) : '';
  }
  play.addEventListener('click', () => { go(0); next.focus(); });
  back.addEventListener('click', () => go(Math.max(0, position - 1)));
  next.addEventListener('click', () => go(Math.min(steps.length - 1, position + 1)));
  all.addEventListener('click', () => { go(-1); play.focus(); });
  controls.addEventListener('keydown', (event) => {
    if (position < 0) return;
    if (event.key === 'ArrowRight' || event.key === 'ArrowDown') go(Math.min(steps.length - 1, position + 1));
    else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') go(Math.max(0, position - 1));
    else return;
    event.preventDefault();
  });
  go(-1);
});

/* Quiz. The first try is what counts; every question stays open until it is right. */
const questions = $$('[data-question]');
const results = new Array(questions.length).fill(null);
function report() {
  const right = results.filter((result) => result && result.first).length;
  const solved = results.filter((result) => result && result.solved).length;
  $$('[data-progress]').forEach((element) => {
    element.hidden = !results.some(Boolean);
    const answered = results.filter(Boolean).length;
    element.textContent = answered < questions.length
      ? words.quizAnswered.replace('{0}', answered).replace('{1}', questions.length)
      : words.quizProgress.replace('{0}', right).replace('{1}', questions.length);
  });
  const done = $('.quiz-done');
  if (done && solved === questions.length) {
    done.hidden = false;
    done.textContent = (right === questions.length ? words.quizPerfect : words.quizDone).replace('{0}', right).replace('{1}', questions.length);
    pose('cheer', 6000);
  }
}
questions.forEach((question, position) => {
  const answer = Number(question.dataset.question);
  $$('.option', question).forEach((option, index) => option.addEventListener('click', () => {
    if (settled(option)) return;
    const correct = index === answer;
    const result = results[position] || (results[position] = { first: correct, solved: false });
    result.solved = correct;
    option.dataset.state = correct ? 'right' : 'wrong';
    settle(option);
    // Linked only now: a hidden description would still be read out with the option.
    const why = $(`#${option.dataset.why}`);
    why.hidden = false;
    option.setAttribute('aria-describedby', option.dataset.why);
    if (correct) {
      $$('.option', question).forEach(settle);
      question.classList.add('solved');
    }
    const source = $('.quiz-source', question);
    if (source) source.hidden = false;
    // The reason is on the page beside the option, and read out with the verdict.
    const reason = document.createElement('span');
    reason.className = 'sr';
    reason.textContent = ` ${why.textContent}`;
    $('.verdict', question).replaceChildren(correct ? words.quizRight : `${words.quizWrong} ${words.quizRetry}`, reason);
    pose(correct ? 'cheer' : 'think', 2600);
    report();
  }));
});

/* The note is what the reader takes back to the pull request. */
const copy = $('[data-copy]');
if (copy) {
  const field = $('#note-text');
  const status = $('.copy-status');
  copy.addEventListener('click', async () => {
    const asked = $$('[data-ask]:checked').map((box) => `- ${box.value}`);
    const text = [field.value.trim(), asked.length ? `${words.noteQuestions}\n${asked.join('\n')}` : ''].filter(Boolean).join('\n\n');
    if (!text) { field.focus(); return; }
    let copied = false;
    try {
      await navigator.clipboard.writeText(text);
      copied = true;
    } catch {
      const area = document.createElement('textarea');
      area.value = text;
      area.className = 'offscreen';
      document.body.append(area);
      area.select();
      try { copied = document.execCommand('copy'); } catch { copied = false; }
      area.remove();
      copy.focus();
    }
    status.textContent = copied ? words.noteCopied : words.noteFailed;
    setTimeout(() => { status.textContent = ''; }, 2400);
  });
}
