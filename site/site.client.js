/* A diff becomes an explanation. Each line of code in the explanation starts out
   at its own place in the diff, and scrolling moves it there and back. */
const story = $('[data-story]');
if (story) {
  const stage = $('.story-stage', story);
  const wall = $('.wall', story);
  const told = $('.told', story);
  const [diffLine, toldLine] = ['diff', 'told'].map((name) => $(`[data-line="${name}"]`, story));
  const tells = $$('.tell', story).map((tell) => ({
    say: $('.tell-say', tell),
    lines: $$('[data-from]', tell).map((element) => ({ element, source: $(`[data-wall="${element.dataset.from}"]`, wall) }))
  }));
  const roomy = matchMedia('(min-width: 1180px)');
  const clamp = (value) => Math.min(1, Math.max(0, value));
  const smooth = (value) => value * value * value * (value * (value * 6 - 15) + 10);
  let live = false;

  /* Everything in its final place, as it is without this script. */
  function settle() {
    live = false;
    story.classList.remove('live');
    tells.forEach(({ say, lines }) => {
      say.removeAttribute('style');
      lines.forEach(({ element, source }) => {
        element.removeAttribute('style');
        source.classList.remove('taken');
      });
    });
    [wall, diffLine, toldLine].forEach((element) => element.removeAttribute('style'));
  }

  function measure() {
    settle();
    if (!roomy.matches || calm.matches) return;
    story.classList.add('live');
    if (told.offsetHeight + toldLine.offsetHeight + 60 > innerHeight) return settle();
    live = true;
    tells.forEach(({ lines }) => lines.forEach(({ source }) => source.classList.add('taken')));
    tells.forEach(({ lines }) => lines.forEach((line) => {
      const to = line.element.getBoundingClientRect();
      const from = line.source.getBoundingClientRect();
      line.scale = from.height / to.height;
      line.x = from.left - to.left;
      line.y = from.top - to.top;
      // In the diff a long line is cut at the edge of its column.
      line.cut = Math.max(0, to.width - line.source.parentElement.clientWidth / line.scale);
    }));
    paint();
  }

  function paint() {
    if (!live) return;
    const box = story.getBoundingClientRect();
    const progress = clamp(-box.top / (box.height - innerHeight));
    const fade = clamp((progress - 0.1) / 0.3);
    wall.style.opacity = 1 - fade;
    diffLine.style.opacity = 1 - clamp((progress - 0.22) / 0.1);
    const named = clamp((progress - 0.34) / 0.12);
    toldLine.style.opacity = named;
    toldLine.style.transform = `translateY(${(1 - named) * 8}px)`;
    tells.forEach(({ say, lines }, index) => {
      const moved = clamp((progress - 0.12 - index * 0.11) / 0.28);
      lines.forEach(({ element, x, y, scale, cut }) => {
        const left = 1 - smooth(moved);
        element.style.transform = `translate(${x * left}px, ${y * left}px) scale(${1 + (scale - 1) * left})`;
        element.style.clipPath = left > 0.001 ? `inset(0 ${cut * left}px 0 0)` : 'none';
      });
      const spoken = clamp((progress - 0.68 - index * 0.06) / 0.14);
      say.style.opacity = spoken;
      say.style.transform = `translateY(${(1 - spoken) * 8}px)`;
    });
  }

  let waiting = false;
  addEventListener('scroll', () => {
    if (waiting || !live) return;
    waiting = true;
    requestAnimationFrame(() => { waiting = false; paint(); });
  }, { passive: true });
  let width = 0;
  new ResizeObserver(() => {
    const now = `${stage.clientWidth}x${innerHeight}`;
    if (now === width) return;
    width = now;
    measure();
  }).observe(root);
  calm.addEventListener('change', measure);
  addEventListener('beforeprint', settle);
  addEventListener('afterprint', measure);
  document.fonts.ready.then(measure);
}

/* Install: the snippet follows the chosen provider. */
const provider = $('#provider');
if (provider) {
  const update = () => {
    const [option] = provider.selectedOptions;
    $$('[data-provider]').forEach((element) => { element.textContent = option.value; });
    $$('[data-secret]:not(option)').forEach((element) => { element.textContent = option.dataset.secret; });
  };
  provider.addEventListener('change', update);
  update();
}
$$('[data-copy-text]').forEach((button) => button.addEventListener('click', async () => {
  let message = words.copied;
  try {
    await navigator.clipboard.writeText($('pre', button.parentElement).textContent);
  } catch {
    message = words.copyFailed;
    getSelection().selectAllChildren($('pre', button.parentElement));
  }
  button.textContent = message === words.copied ? words.copied : words.copy;
  $('[data-copy-status]').textContent = message;
  setTimeout(() => {
    button.textContent = words.copy;
    $('[data-copy-status]').textContent = '';
  }, 1800);
}));
