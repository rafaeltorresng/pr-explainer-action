const { escapeHtml } = require('../src/content/parser');
const { renderLines } = require('../src/render/code');
const { POSES, createView, renderQuiz, renderTrace, text } = require('../src/render/report');
const { REPO, VIDEO } = require('./copy');
const { PROVIDERS, workflow } = require('./workflow');

// The three moments of the walkthrough that tell the change on their own.
const STORY_STEPS = 3;
const STORY_LINES = 3;
const WALL_COLUMNS = 4;

/** One string per line, with the indentation the block has as a whole. */
const lineMarkup = (lines, path) => renderLines(lines, path).split(/(?=<span class="l[ "])/);

const firstSentence = (value) => value.match(/^(?:`[^`]*`|[^`])*?[.!?](?=\s|$)/)?.[0] ?? value;

/** The whole diff as one wall of lines, and three steps of the explanation told with some of them. */
function renderStory(t, { explanation, files }) {
  const wall = files.flatMap((file) => [
    { path: file.path, heading: true },
    ...file.hunks.flatMap((hunk) => {
      const markup = lineMarkup(hunk.lines, file.path);
      return hunk.lines.map((line, index) => ({ path: file.path, line, html: markup[index] }));
    })
  ]);
  const key = (path, line) => line && `${path}:${line.type}:${line.newLine ?? line.oldLine}`;
  const positions = new Map(wall.map((entry, index) => [key(entry.path, entry.line), index]));
  const height = Math.ceil(wall.length / WALL_COLUMNS);

  const columns = Array.from({ length: WALL_COLUMNS }, (_, column) => `<div class="wall-column">${wall
    .slice(column * height, (column + 1) * height)
    .map((entry, row) => {
      const id = ` data-wall="${column * height + row}"`;
      return entry.heading
        ? `<span class="l file"${id}>${escapeHtml(entry.path)}</span>`
        : entry.html.replace('<span class="l', `<span${id} class="l`);
    }).join('')}</div>`).join('');

  // Lines cited from a file outside the diff have no place in the wall to come from.
  const told = explanation.walkthrough
    .map((step) => ({ ...step, cites: step.cites.filter((cite) => cite.lines.every((line) => positions.has(key(cite.path, line)))) }))
    // Only what changed travels. The page itself shows the lines around it.
    .map((step) => ({ ...step, cites: step.cites.map((cite) => ({ ...cite, lines: cite.lines.filter((line) => line.type !== 'ctx').slice(0, STORY_LINES) })) }))
    .map((step) => ({ ...step, cites: step.cites.filter((cite) => cite.lines.length > 0) }))
    .filter((step) => step.cites.length > 0)
    .slice(0, STORY_STEPS);
  const steps = told.map((step) => `<article class="tell">
<div class="tell-say"><h3>${text(step.title)}</h3><p>${text(firstSentence(step.text[0]))}</p></div>
<div class="tell-code">${step.cites.slice(0, 2).map((cite) => `<pre tabindex="0"><code>${lineMarkup(cite.lines, cite.path)
    .map((html, index) => html.replace('<span class="l', `<span data-from="${positions.get(key(cite.path, cite.lines[index]))}" class="l`)).join('')}</code></pre>`).join('')}</div>
</article>`).join('\n');

  return `<div class="story" data-story>
<div class="story-stage">
<p class="story-line" data-line="diff">${t.storyDiff(wall.filter((entry) => entry.line).length)}</p>
<div class="wall" aria-hidden="true">${columns}</div>
<p class="story-line" data-line="told">${t.storyTold}</p>
<div class="told">${steps}</div>
</div>
</div>`;
}

function renderInstall(t, language) {
  const options = PROVIDERS.map(([id, name, secret]) => `<option value="${id}" data-secret="${secret}">${name}</option>`).join('');
  const copyButton = `<button type="button" class="button copy" data-copy-text>${t.copy}</button>`;
  return `<section id="install">
<h2>${t.nav.install}</h2>
<p class="aside">${t.installLead}</p>
<p class="field"><label for="provider">${t.provider}</label><select id="provider">${options}</select></p>
<ol class="steps">
<li><p>${t.stepSecret}</p><div class="snippet"><pre tabindex="0"><code>gh secret set <span data-secret>OPENROUTER_API_KEY</span></code></pre>${copyButton}</div></li>
<li><p>${t.stepWorkflow}</p><div class="snippet"><pre tabindex="0"><code>${escapeHtml(workflow({ language }))
    .replace(/(# The .*)/, '<span class="c">$1</span>')
    .replace('ai_provider: openrouter', 'ai_provider: <span data-provider>openrouter</span>')
    .replace('secrets.OPENROUTER_API_KEY', 'secrets.<span data-secret>OPENROUTER_API_KEY</span>')}</code></pre>${copyButton}</div></li>
</ol>
<p class="after">${t.afterInstall}</p>
<p class="offscreen" role="status" data-copy-status></p>
</section>`;
}

function renderPage({ t, report, facts, urls, language }) {
  const view = createView(report);
  const { explanation } = report;
  const ramps = { overview: 0, page: 1, idea: 2, value: 0, quiz: 1, install: 2, know: 0 };
  const reportUrl = `${urls.root}report/${language === 'en' ? '' : 'pt/'}`;

  return `<!doctype html>
<html lang="${t.htmlLang}" data-theme="dark">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${t.title}</title>
<meta name="description" content="${t.description}">
<meta name="theme-color" content="#0b0b0a">
<link rel="canonical" href="${urls.canonical}">
<link rel="alternate" hreflang="en" href="${urls.site}">
<link rel="alternate" hreflang="pt-BR" href="${urls.site}pt/">
<link rel="alternate" hreflang="x-default" href="${urls.site}">
<meta property="og:type" content="website">
<meta property="og:title" content="${t.headline}">
<meta property="og:description" content="${t.description}">
<meta property="og:url" content="${urls.canonical}">
<meta property="og:image" content="${urls.site}og-${language}.png">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta name="twitter:card" content="summary_large_image">
<link rel="icon" type="image/png" href="${urls.root}favicon.png">
<link rel="preload" href="${urls.root}fonts/eb-garamond.woff2" as="font" type="font/woff2" crossorigin>
<link rel="stylesheet" href="${urls.root}site.css">
</head>
<body>
<a class="skip" href="#overview">${t.skipLink}</a>
<aside class="spine">
<div class="art" aria-hidden="true"><canvas></canvas></div>
<details class="menu" open>
<summary><span class="book">PR Explainer</span><span class="menu-label">${view.t.contents}</span></summary>
<nav class="contents" aria-label="${view.t.contents}"><span class="contents-bar" aria-hidden="true"></span><ol>
${Object.entries(t.nav).map(([id, label]) => `<li><a href="#${id}" data-ramp="${ramps[id]}">${label}</a></li>`).join('\n')}
</ol></nav>
</details>
<div class="mascot" aria-hidden="true">${POSES.map((name, index) => `<picture data-pose="${name}"${index > 0 ? ' hidden' : ''}><source media="(prefers-reduced-motion: reduce)" srcset="${urls.root}mascot/${name}.png"><img src="${urls.root}mascot/${name}.gif" width="72" height="72" alt=""></picture>`).join('')}</div>
<button type="button" class="theme" data-theme-toggle>${view.t.theme.light}</button>
</aside>

<main>
<header class="hero" id="overview">
<p class="language"><a href="${urls.other}" lang="${language === 'en' ? 'pt-BR' : 'en'}" hreflang="${language === 'en' ? 'pt-BR' : 'en'}">${t.otherLanguage}</a></p>
<h1>${t.headline}</h1>
<p class="standfirst">${t.lead}</p>
<p class="actions"><a class="button solid" href="#install">${t.ctaInstall}</a><a class="button" href="${reportUrl}">${t.ctaRead}</a></p>
<p class="aside">${t.terms}</p>
</header>

<div class="sheet">
<section id="page">
<h2>${t.nav.page}</h2>
<p class="aside">${t.pageLead(facts)}</p>
<a class="shot" href="${reportUrl}" aria-hidden="true" tabindex="-1">${['dark', 'light'].map((theme) => `<picture class="${theme}"><source media="(max-width: 560px)" srcset="${urls.root}page-${language}-${theme}-small.webp" width="780" height="1240"><img src="${urls.root}page-${language}-${theme}.webp" width="2360" height="1500" alt="" loading="lazy" decoding="async"></picture>`).join('')}</a>
<p class="under"><a href="${reportUrl}">${t.pageOpen}</a><br><span>${t.pageFile}</span></p>
</section>

<section id="idea">
<h2>${t.nav.idea}</h2>
<figure class="quote"><blockquote>${t.quote}</blockquote><figcaption>${t.quoteBy}</figcaption></figure>
<p class="credit">${t.credit}</p>
${renderStory(t, report)}
</section>

<section id="value">
<h2>${t.nav.value}</h2>
<p class="lead">${t.valueLead}</p>
${renderTrace(view, explanation.trace)}
</section>

${renderQuiz(createView({ ...report, explanation: { ...explanation, quiz: explanation.quiz.slice(0, 1) } }))
    .replace(/<h2>[\s\S]*?<\/p>/, `<h2>${t.nav.quiz}</h2>\n<p class="lead">${t.quizLead(explanation.quiz.length)}</p>`)
    .replace(/<p class="quiz-done"[\s\S]*?<\/p>/, `<p class="under"><a href="${reportUrl}#quiz">${t.quizMore}</a></p>`)}

${renderInstall(t, language)}

<section id="know">
<h2>${t.nav.know}</h2>
<dl class="know">${t.know(facts).map(([term, body]) => `<div><dt>${term}</dt><dd>${body}</dd></div>`).join('\n')}</dl>
</section>

<footer class="colophon">
<p class="links"><a href="${REPO}">${t.footer.source}</a> <a href="${VIDEO}">${t.footer.video}</a> <a href="https://rafaeltorres.dev">${t.footer.author}</a></p>
<p>${t.footer.independent}</p>
</footer>
</div>
</main>
<script type="application/json" id="words">${JSON.stringify({ ...facts.words, copy: t.copy, copied: t.copied, copyFailed: t.copyFailed }).replace(/</g, '\\u003c')}</script>
<script src="${urls.root}site.js" defer></script>
</body>
</html>
`;
}

module.exports = { renderPage };
