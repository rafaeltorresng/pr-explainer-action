/**
 * Renders the explanation as one HTML file that works offline.
 *
 * Styles, scripts, fonts and pictures are inlined, and the page's security
 * policy blocks every network request. All model text goes through `text()`,
 * which escapes it; code comes from the parsed diff, never from the model.
 */

const { randomBytes } = require('node:crypto');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');

const { escapeHtml } = require('../content/parser');
const { lineUrl, rangeLabel, renderLines } = require('./code');
const { strings } = require('./strings');

const ASSETS = join(__dirname, 'assets');
const asset = (name) => readFileSync(join(ASSETS, name), 'utf8');
const dataUri = (name, type) => `data:${type};base64,${readFileSync(join(ASSETS, name)).toString('base64')}`;

const FONTS = [
  ['EB Garamond', 'normal', '400 800', 'eb-garamond'],
  ['EB Garamond', 'italic', '400 800', 'eb-garamond-italic'],
  ['Geist', 'normal', '100 900', 'geist'],
  ['Geist Mono', 'normal', '100 900', 'geist-mono']
];

const fontFaces = () => FONTS.map(([family, style, weight, file]) => (
  `@font-face{font-family:"${family}";font-style:${style};font-weight:${weight};font-display:block;src:url(${dataUri(`fonts/${file}.woff2`, 'font/woff2')}) format("woff2")}`
)).join('\n');

/** Escapes a value and turns `backticks` into code. The only markup prose can carry. */
function text(value) {
  return escapeHtml(value).replace(/`([^`\n]+)`/g, '<code>$1</code>');
}

const paragraphs = (list, className = '') => list.map((entry) => `<p${className ? ` class="${className}"` : ''}>${text(entry)}</p>`).join('\n');
const join2 = (parts) => parts.filter(Boolean).join('\n');

function createView(report) {
  const { explanation, pull, language } = report;
  const t = strings[language] || strings.en;
  const number = (value) => Number(value || 0).toLocaleString(t.htmlLang);

  /** Where a citation can be seen: on this page when the walkthrough shows it, else on GitHub. */
  function citeTarget(cite) {
    for (const [stepIndex, step] of explanation.walkthrough.entries()) {
      const citeIndex = step.cites.findIndex((shown) => shown.path === cite.path && cite.lines.every((line) => shown.lines.includes(line)));
      if (citeIndex >= 0) return `#c-${stepIndex}-${citeIndex}`;
    }
    return lineUrl(pull, cite);
  }

  const place = (cite) => `${escapeHtml(cite.path)}<span class="at">:${rangeLabel(cite)}</span>`;

  function placeLink(cite, href = lineUrl(pull, cite)) {
    const external = href && !href.startsWith('#') ? ' target="_blank" rel="noopener noreferrer"' : '';
    return href ? `<a class="place" href="${escapeHtml(href)}"${external}>${place(cite)}</a>` : `<span class="place">${place(cite)}</span>`;
  }

  function codeBlock(cite, id) {
    return `<figure class="code"${id ? ` id="${id}"` : ''}>
<figcaption>${placeLink(cite)}${cite.note ? `<span class="caption">${text(cite.note)}</span>` : ''}</figcaption>
<pre tabindex="0" aria-label="${escapeHtml(`${cite.path}:${rangeLabel(cite)}`)}"><code>${renderLines(cite.lines, cite.path)}</code></pre>
${cite.clipped ? `<p class="aside">${t.clipped}</p>` : ''}</figure>`;
  }

  const citeList = (cites) => (cites.length > 0 ? `<p class="cites">${cites.map((cite) => placeLink(cite, citeTarget(cite))).join(' ')}</p>` : '');

  return { ...report, t, number, codeBlock, placeLink, citeTarget, citeList };
}

function renderHeader({ t, pull, explanation, placeLink, citeTarget }) {
  const { brief } = explanation;
  const repo = pull.repoOwner && pull.repoName ? `${pull.repoOwner}/${pull.repoName}` : '';
  const sha = /^[0-9a-f]{7,64}$/i.test(pull.commitSha || '') ? pull.commitSha.slice(0, 7) : '';
  const line = escapeHtml(t.pull(`#${pull.prNumber}`, repo, sha));
  const link = repo && Number(pull.prNumber) > 0 ? `${pull.serverUrl}/${repo}/pull/${Number(pull.prNumber)}` : '';
  const [, type, title] = pull.prTitle.match(/^([a-z]+(?:\([^)]*\))?!?:)\s*(.+)$/i) || [null, '', pull.prTitle];

  const row = (label, body, className = '') => `<div${className ? ` class="${className}"` : ''}><dt>${label}</dt><dd>${body}</dd></div>`;
  return `<header class="top" id="overview">
<p class="origin">${link ? `<a href="${escapeHtml(link)}" target="_blank" rel="noopener noreferrer">${line}</a>` : line}</p>
<h1>${type ? `<span class="type">${escapeHtml(type)}</span> ` : ''}${text(title)}</h1>
<p class="standfirst">${text(brief.change)}</p>
<dl class="brief">
${join2([
    brief.before && row(`<span class="sign" aria-hidden="true">−</span>${t.before}`, text(brief.before), 'del'),
    brief.after && row(`<span class="sign" aria-hidden="true">+</span>${t.after}`, text(brief.after), 'add'),
    brief.why && row(t.why, `${text(brief.why)} <span class="source">(${t.whyFrom[brief.whyFrom]})</span>`),
    brief.lookFirst.length > 0 && row(t.lookFirst, `<ul>${brief.lookFirst.map((cite) => `<li>${placeLink(cite, citeTarget(cite))}${cite.note ? ` <span>${text(cite.note)}</span>` : ''}</li>`).join('')}</ul>`)
  ])}
</dl>
</header>`;
}

function renderBackground({ t, explanation }) {
  if (explanation.background.length === 0) return '';
  return `<section id="background">
<h2>${t.background}</h2>
<p class="aside"><a href="#intuition">${t.backgroundSkip}</a></p>
<div class="prose">${paragraphs(explanation.background)}</div>
</section>`;
}

function renderPrediction({ t, citeList }, predict) {
  return `<div class="predict" data-predict="${predict.answer}" data-reveals="idea">
<p class="aside">${t.predictLead}</p>
<p class="situation">${text(predict.situation)}</p>
<h3>${text(predict.question)}</h3>
<ol class="options">
${predict.options.map((option) => `<li><button type="button" class="option"><span class="mark" aria-hidden="true"></span><span>${text(option)}</span></button></li>`).join('\n')}
</ol>
<div class="after-guess" tabindex="-1"><p><span class="verdict" role="status"></span> ${text(predict.because)}</p>${citeList(predict.cites)}</div>
<button type="button" class="quiet" data-skip>${t.predictSkip}</button>
</div>`;
}

/** Lines between two rows of the trace: they run together, part, or meet again. */
function wire(from, to, isNew) {
  if (from === to) {
    const lines = to === 'two' ? '<i class="del"></i><i class="add"></i>' : `<i class="${isNew ? 'add only' : 'same'}"></i>`;
    return `<span class="wire" aria-hidden="true">${lines}</span>`;
  }
  const [del, add] = to === 'two'
    ? ['M50 0C50 26 25 14 25 40', 'M50 0C50 26 75 14 75 40']
    : ['M25 0C25 26 50 14 50 40', 'M75 0C75 26 50 14 50 40'];
  return `<svg class="wire" viewBox="0 0 100 40" preserveAspectRatio="none" aria-hidden="true"><path class="del" d="${del}"/><path class="add" d="${add}"/></svg>`;
}

function renderTrace({ t, citeList }, trace) {
  let previous = 'one';
  const comparable = (value) => value.replace(/[`\s]/g, '').toLowerCase();
  const missing = `<span class="none">${t.traceNone}</span>`;
  const node = (kind, label, value) => `<div class="node ${kind}">${label ? `<span class="sr">${label}: </span>` : ''}${value ? text(value.replace(/^`([^`]*)`$/, '$1')) : missing}</div>`;

  const steps = trace.steps.map((step, index) => {
    const shape = trace.isNew || comparable(step.before) === comparable(step.after) ? 'one' : 'two';
    const lines = wire(previous, shape, trace.isNew);
    previous = shape;
    const nodes = shape === 'one'
      ? node(trace.isNew ? 'add' : 'same', '', step.after)
      : node('del', t.traceOld, step.before) + node('add', t.traceNewCode, step.after);
    return `<li class="trace-step">
<div class="trace-say"><h4>${text(step.label)}</h4>${step.note ? `<p>${text(step.note)}</p>` : ''}${index === trace.divergesAt ? `<p class="split">${t.traceSplit}</p>` : ''}${citeList(step.cites)}</div>
<div class="trace-flow ${shape}${trace.isNew ? ' fresh' : ''}">${lines}<div class="nodes">${nodes}</div></div>
</li>`;
  });

  return `<figure class="trace" data-trace>
<div class="trace-top"><figcaption><h3>${text(trace.title || (trace.isNew ? t.traceNew : t.trace))}</h3>${!trace.isNew && trace.divergesAt < 0 ? `<p class="aside">${t.traceSame}</p>` : ''}</figcaption>
<div class="trace-controls" hidden><button type="button" class="button" data-play>${t.tracePlay}</button><button type="button" class="button" data-back>${t.traceBack}</button><button type="button" class="button" data-next>${t.traceNext}</button><span class="trace-count" role="status"></span><button type="button" class="quiet" data-all>${t.traceDone}</button></div></div>
<div class="trace-head" aria-hidden="true">${trace.isNew ? `<span class="add">+ ${t.traceNewCode}</span>` : `<span class="del">− ${t.traceOld}</span><span class="add">+ ${t.traceNewCode}</span>`}</div>
<ol>
${trace.input ? `<li class="trace-input"><div class="trace-say"><h4>${t.traceStart}</h4></div><div class="trace-flow one"><div class="nodes">${node('same', '', trace.input)}</div></div></li>` : ''}
${steps.join('\n')}
</ol>
</figure>`;
}

function renderIntuition(view) {
  const { t, explanation } = view;
  const { predict, text: idea } = explanation.idea;
  return `<section id="intuition">
<h2>${t.intuition}</h2>
${predict ? renderPrediction(view, predict) : ''}
<div class="reveal" id="idea"><div>
<div class="prose">${paragraphs(idea)}</div>
${explanation.trace ? renderTrace(view, explanation.trace) : ''}
</div></div>
</section>`;
}

function renderCode(view) {
  const { t, explanation, codeBlock } = view;
  const steps = explanation.walkthrough.map((step, index) => `<article class="step">
<div class="step-say"><h3>${text(step.title)}</h3>${paragraphs(step.text)}</div>
<div class="step-code">${step.cites.map((cite, citeIndex) => codeBlock(cite, `c-${index}-${citeIndex}`)).join('\n')}</div>
</article>`);
  return `<section id="code" class="wide">
<h2>${t.code}</h2>
${steps.length > 1 ? `<p class="aside">${t.codeLead}</p>` : ''}
${steps.join('\n')}
${renderCoverage(view)}
</section>`;
}

const MAX_REMAINING_LINES = 400;

/** Counted from the diff, not reported by the model. */
function renderCoverage({ t, explanation, omitted }) {
  const { changed, covered, remaining } = explanation.coverage;
  if (remaining.length === 0) return changed > 0 ? `<p class="coverage">${t.coverageAll(changed)}</p>` : '';

  const shown = new Set(explanation.walkthrough.flatMap((step) => step.cites.flatMap((cite) => cite.lines)));
  const rows = remaining.map((file) => {
    const support = explanation.supporting.find((entry) => entry.path === file.path);
    const left = omitted.find((entry) => entry.path === file.path);
    const facts = [
      file.binary ? t.binary : file.missing > 0 ? t.notShown(file.missing) : t.noLines,
      t.status[file.status],
      left && t.omitted[left.reason]
    ].filter(Boolean).join(', ');
    const head = `<span class="place">${escapeHtml(file.path)}</span> <span class="facts">${facts}</span>${support ? `<span class="reason">${text(support.reason)}</span>` : ''}`;
    // Generated output is counted and named, but a wall of it helps nobody.
    if (file.hunks.length === 0 || (left && left.reason !== 'partial')) return `<li><div class="rest-head">${head}</div></li>`;

    let budget = MAX_REMAINING_LINES;
    const hunks = [];
    for (const hunk of file.hunks) {
      if (budget <= 0) break;
      hunks.push(`<pre tabindex="0"><code>${renderLines(hunk.lines.slice(0, budget), file.path, { isMuted: (line) => shown.has(line) })}</code></pre>`);
      budget -= hunk.lines.length;
    }
    const total = file.hunks.reduce((sum, hunk) => sum + hunk.lines.length, 0);
    return `<li><details><summary class="rest-head">${head}</summary>${hunks.join('\n')}${total > MAX_REMAINING_LINES ? `<p class="aside">${t.moreLines(total - MAX_REMAINING_LINES)}</p>` : ''}</details></li>`;
  });
  return `<div class="coverage"><p>${covered > 0 ? t.coverage(covered, changed) : t.coverageNone(changed)}</p><ul class="rest">${rows.join('\n')}</ul></div>`;
}

function renderOpen({ t, explanation, citeList }) {
  const { mismatches, risks, questions } = explanation;
  if (mismatches.length + risks.length + questions.length === 0) return '';
  return `<section id="open">
<h2>${t.open}</h2>
${mismatches.length > 0 ? `<h3>${t.mismatches}</h3>
${mismatches.map((entry) => `<dl class="versus"><div><dt>${t.mismatchClaim}</dt><dd>${text(entry.claim)}</dd></div><div><dt>${t.mismatchReality}</dt><dd>${text(entry.reality)}${citeList(entry.cites)}</dd></div></dl>`).join('\n')}` : ''}
${risks.length > 0 ? `<h3>${t.risks}</h3>
<p class="aside">${t.risksLead}</p>
<details class="risks"><summary>${t.risksOpen(risks.length)}</summary><ul>
${risks.map((entry) => `<li><p>${text(entry.what)}</p>${entry.when ? `<p class="when">${text(entry.when)}</p>` : ''}${citeList(entry.cites)}</li>`).join('\n')}
</ul></details>` : ''}
${questions.length > 0 ? `<h3>${t.ask}</h3>
<ul class="asks">
${questions.map((entry) => `<li><label><input type="checkbox" data-ask value="${escapeHtml(entry.ask)}" title="${t.askAdd}"><span class="box" aria-hidden="true"></span><span><span class="ask">${text(entry.ask)}</span>${entry.unknown ? `<span class="unknown">${text(entry.unknown)}</span>` : ''}</span></label></li>`).join('\n')}
</ul>` : ''}
</section>`;
}

function renderQuiz({ t, explanation, codeBlock }) {
  if (explanation.quiz.length === 0) return '';
  return `<section id="quiz">
<h2>${t.quiz}</h2>
<p class="aside">${t.quizLead}</p>
${explanation.quiz.map((item, index) => `<div class="question" data-question="${item.answer}" role="group" aria-labelledby="q-${index}">
<h3 id="q-${index}">${text(item.question)}</h3>
<ol class="options">
${item.options.map((option, position) => `<li><button type="button" class="option" data-why="w-${index}-${position}"><span class="mark" aria-hidden="true"></span><span>${text(option.text)}</span></button><p class="why" id="w-${index}-${position}" hidden>${text(option.why)}</p></li>`).join('\n')}
</ol>
<p class="verdict" role="status"></p>
${item.cites.length > 0 ? `<div class="quiz-source" hidden>${codeBlock(item.cites[0])}</div>` : ''}
</div>`).join('\n')}
<p class="quiz-done" role="status" hidden></p>
<noscript><ol class="answers">${explanation.quiz.map((item) => `<li>${text(item.options[item.answer].text)} ${text(item.options[item.answer].why)}</li>`).join('')}</ol></noscript>
</section>`;
}

function renderNote({ t }) {
  return `<section id="note">
<h2>${t.note}</h2>
<p class="aside" id="note-lead">${t.noteLead}</p>
<textarea id="note-text" rows="5" aria-label="${t.note}" aria-describedby="note-lead" placeholder="${t.notePlaceholder}"></textarea>
<p class="note-actions"><button type="button" class="button" data-copy>${t.noteCopy}</button><span class="copy-status" role="status"></span></p>
</section>`;
}

function renderColophon({ t, number, model, provider, usage, cost, explanation, context, corrections }) {
  const { cited, found } = explanation.grounding;
  const usd = cost && t.money(cost.usd < 0.1 ? cost.usd.toFixed(3) : cost.usd.toFixed(2));
  const made = t.colophon(escapeHtml(model), escapeHtml(provider), number(usage.prompt_tokens), number(usage.completion_tokens));
  return `<footer class="colophon">
<p class="caution">${t.caution}</p>
<p>${made}${usd ? t.colophonCost(usd, cost.estimated) : ''}. ${cited > 0 ? t.grounding(found, cited) : ''} ${corrections ? t.factCheck(corrections.length) : ''} ${context.retrievedFiles.length > 0 ? t.contextRead(context.retrievedFiles.length) : ''}</p>
<p>${t.credit} <a href="https://geoffreylitt.com/2026/07/02/understanding-is-the-new-bottleneck" target="_blank" rel="noopener noreferrer">${t.creditTitle}</a>. ${t.madeWith} <a href="https://github.com/rafaeltorresng/pr-explainer-action" target="_blank" rel="noopener noreferrer">PR Explainer</a>.</p>
</footer>`;
}

const POSES = ['laptop', 'cheer', 'think'];

function renderSpine({ t, pull }, sections) {
  return `<aside class="spine">
<div class="art" aria-hidden="true"><canvas></canvas></div>
<details class="menu" open>
<summary><span class="book">PR #${escapeHtml(pull.prNumber)}</span><span class="menu-label">${t.contents}</span></summary>
<nav class="contents" aria-label="${t.contents}"><span class="contents-bar" aria-hidden="true"></span><ol>
${sections.map(([id, label, ramp]) => `<li><a href="#${id}" data-ramp="${ramp}">${label}</a></li>`).join('\n')}
</ol></nav>
<p class="progress" data-progress role="status" hidden></p>
</details>
<div class="mascot" aria-hidden="true">${POSES.map((name, index) => `<picture data-pose="${name}"${index > 0 ? ' hidden' : ''}><source media="(prefers-reduced-motion: reduce)" srcset="${dataUri(`mascot/${name}.png`, 'image/png')}"><img src="${dataUri(`mascot/${name}.gif`, 'image/gif')}" width="72" height="72" alt=""></picture>`).join('')}</div>
<button type="button" class="theme" data-theme-toggle>${t.theme.light}</button>
</aside>`;
}

/** Strings the page's script needs. Numbers are filled in on the page. */
function clientWords(t) {
  return {
    theme: t.theme,
    themeSwitch: t.themeSwitch,
    contents: t.contents,
    close: t.close,
    predictRight: t.predictRight,
    predictWrong: t.predictWrong,
    traceCount: t.traceCount('{0}', '{1}'),
    quizRight: t.quizRight,
    quizWrong: t.quizWrong,
    quizRetry: t.quizRetry,
    quizAnswered: t.quizAnswered('{0}', '{1}'),
    quizProgress: t.quizProgress('{0}', '{1}'),
    quizDone: t.quizDone('{0}', '{1}'),
    quizPerfect: t.quizDone('{1}', '{1}'),
    noteCopied: t.noteCopied,
    noteFailed: t.noteFailed,
    noteQuestions: t.noteQuestions
  };
}

function renderReport(report) {
  const view = createView(report);
  const { t, pull } = view;
  const nonce = randomBytes(16).toString('base64');

  // [id, label, margin colours, html]. Empty sections leave the contents too.
  const sections = [
    ['overview', t.overview, 0, renderHeader(view)],
    ['background', t.background, 0, renderBackground(view)],
    ['intuition', t.intuition, 1, renderIntuition(view)],
    ['code', t.code, 2, renderCode(view)],
    ['open', t.open, 0, renderOpen(view)],
    ['quiz', t.quiz, 1, renderQuiz(view)],
    ['note', t.note, 2, renderNote(view)]
  ].filter(([, , , html]) => html);

  const policy = `default-src 'none'; style-src 'nonce-${nonce}'; script-src 'nonce-${nonce}'; img-src data:; font-src data:; base-uri 'none'; form-action 'none'`;
  const words = JSON.stringify(clientWords(t)).replace(/</g, '\\u003c');

  return `<!doctype html>
<html lang="${t.htmlLang}" data-theme="dark">
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="${policy}">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="referrer" content="no-referrer">
<meta name="theme-color" content="#0b0b0a">
<meta name="robots" content="noindex">
<meta name="generator" content="PR Explainer">
<title>PR #${escapeHtml(pull.prNumber)}: ${escapeHtml(pull.prTitle)}</title>
<style nonce="${nonce}">${fontFaces()}
${asset('report.css').replace('/*poster*/', `background-image:url(${dataUri('spine.jpg', 'image/jpeg')})`)}</style>
</head>
<body>
<a class="skip" href="#overview">${t.skipLink}</a>
${renderSpine(view, sections)}
<main>
${sections.map(([, , , html]) => html).join('\n')}
${renderColophon(view)}
</main>
<script type="application/json" id="words" nonce="${nonce}">${words}</script>
<script nonce="${nonce}">${asset('spine.js')}
(() => {
${asset('report.client.js')}
})();</script>
</body>
</html>
`;
}

// The landing page shows these same parts, from the same data.
module.exports = { POSES, clientWords, createView, renderQuiz, renderReport, renderTrace, text };
