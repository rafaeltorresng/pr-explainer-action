/**
 * Builds the landing page into site/dist.
 *
 *   bun site/build.js
 *
 * The report it links to is not a mock-up. The saved model answer in site/demo
 * goes through the same parser, checks and renderer the Action uses.
 */

const { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } = require('node:fs');
const { join } = require('node:path');

const { generateExplanation } = require('../explain-pr');
const { parseDiff } = require('../src/diff/parse-diff');
const { clientWords } = require('../src/render/report');
const { strings } = require('../src/render/strings');
const { copy } = require('./copy');
const runs = require('./demo/runs.json');
const corrections = require('./demo/corrections.json');
const { applyFactCheck } = require('../src/content/fact-check');
const { renderPage } = require('./page');

const SITE = process.env.SITE_URL || 'https://rafaeltorres.dev/pr-explainer-action/';
const HERE = __dirname;
const ASSETS = join(HERE, '../src/render/assets');
const DIST = join(HERE, 'dist');
const DIFF = join(HERE, 'demo/pr-5.patch');

const FONTS = [
  ['EB Garamond', 'normal', '400 800', 'eb-garamond'],
  ['EB Garamond', 'italic', '400 800', 'eb-garamond-italic'],
  ['Geist', 'normal', '100 900', 'geist'],
  ['Geist Mono', 'normal', '100 900', 'geist-mono']
];

const read = (...path) => readFileSync(join(...path), 'utf8');

function writeAssets() {
  rmSync(DIST, { recursive: true, force: true });
  mkdirSync(DIST, { recursive: true });
  cpSync(join(HERE, 'public'), DIST, { recursive: true });
  for (const name of ['fonts', 'mascot', 'spine.jpg']) cpSync(join(ASSETS, name), join(DIST, name), { recursive: true });

  const faces = FONTS.map(([family, style, weight, file]) => (
    `@font-face{font-family:"${family}";font-style:${style};font-weight:${weight};font-display:swap;src:url(fonts/${file}.woff2) format("woff2")}`
  )).join('\n');
  const reportCss = read(ASSETS, 'report.css').replace('/*poster*/', 'background-image:url(spine.jpg)');
  writeFileSync(join(DIST, 'site.css'), `${faces}\n${reportCss}\n${read(HERE, 'site.css')}`);
  writeFileSync(join(DIST, 'site.js'), `${read(ASSETS, 'spine.js')}\n(() => {\n${read(ASSETS, 'report.client.js')}\n${read(HERE, 'site.client.js')}\n})();\n`);
}

/** The saved answer with the corrections made by hand, as a file the Action can read. */
function correctedAnswer(language) {
  const saved = JSON.parse(readFileSync(join(HERE, `demo/pr-5.${language}.json`), 'utf8'));
  const [{ message }] = saved.choices;
  const { checked, applied } = applyFactCheck(JSON.parse(message.content), [{ corrections: corrections[language] }]);
  if (applied.length !== corrections[language].length) throw new Error(`A correction for ${language} no longer matches the saved answer.`);
  message.content = JSON.stringify(checked);
  const path = join(DIST, `.answer.${language}.json`);
  writeFileSync(path, JSON.stringify(saved));
  return path;
}

async function buildLanguage(language, folder) {
  const t = copy[language];
  const reportFolder = join(DIST, 'report', folder);
  mkdirSync(reportFolder, { recursive: true });
  mkdirSync(join(DIST, folder), { recursive: true });

  const run = runs.demo[language];
  const answer = correctedAnswer(language);
  const reportPath = join(reportFolder, 'index.html');
  const report = await generateExplanation({
    diffFilePath: DIFF,
    outputFilePath: reportPath,
    languageInput: language,
    aiProvider: 'featherless',
    repoRoot: join(HERE, '..'),
    mockResponsePath: answer
  });
  rmSync(answer);
  const page = readFileSync(reportPath, 'utf8');
  writeFileSync(reportPath, page.replace('<footer class="colophon">\n', () => `<footer class="colophon">\n<p>${t.corrected(corrections[language].length)}</p>\n`));

  const { money } = strings[language];
  const root = folder ? '../' : './';
  const html = renderPage({
    t,
    language,
    report: { ...report, files: parseDiff(read(DIFF)) },
    facts: {
      seconds: run.seconds,
      corrected: corrections[language].length,
      cost: money(report.cost.usd.toFixed(3)),
      runs: runs.testRuns.length,
      low: money(Math.min(...runs.testRuns).toFixed(3)),
      high: money(Math.max(...runs.testRuns).toFixed(3)),
      words: clientWords(strings[language])
    },
    urls: { root, site: SITE, canonical: `${SITE}${folder}`, other: folder ? '../' : './pt/' }
  });
  writeFileSync(join(DIST, folder, 'index.html'), html);
}

async function build() {
  // The page is about pull request #5, whatever event is running this build.
  delete process.env.GITHUB_EVENT_PATH;
  process.env.PR_CONTEXT_FILE = join(HERE, 'demo/pull-request.json');
  writeAssets();
  await buildLanguage('en', '');
  await buildLanguage('pt-BR', 'pt/');
  console.log(`Site written to ${DIST}`);
}

build().catch((error) => {
  console.error(error);
  process.exit(1);
});
