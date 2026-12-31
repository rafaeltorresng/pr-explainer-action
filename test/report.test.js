const { describe, expect, test } = require('bun:test');
const { parseDiff } = require('../src/diff/parse-diff');
const { normalizeExplanation } = require('../src/content/explanation');
const { renderReport } = require('../src/render/report');
const { strings } = require('../src/render/strings');
const { pull, readPatch, sampleResponse } = require('./support/sample');

const files = parseDiff(readPatch('01-small-bugfix.patch'));

function render({ raw = sampleResponse(), diffFiles = files, ...overrides } = {}) {
  const html = renderReport({
    language: 'en',
    pull,
    explanation: normalizeExplanation(raw, { files: diffFiles }),
    files: diffFiles,
    omitted: [],
    context: { retrievedFiles: [], skippedFiles: [] },
    provider: 'OpenRouter',
    model: 'some/model',
    usage: { prompt_tokens: 1200, completion_tokens: 340 },
    cost: { usd: 0.0123, estimated: false },
    ...overrides
  });
  // Everything a reader sees, without inlined fonts, styles and scripts.
  return { html, body: html.slice(html.indexOf('<main>'), html.indexOf('</main>')) };
}

describe('report', () => {
  test('is one file that makes no requests', () => {
    const { html } = render();
    expect(html).toMatch(/Content-Security-Policy" content="default-src 'none'; style-src 'nonce-/);
    expect(html).not.toMatch(/<(?:link|iframe)\b|<script[^>]+src=|@import|url\((?!data:)/);
    expect([...html.matchAll(/<(?:img|source)[^>]+(?:src|srcset)="(.{5})/g)].every(([, start]) => start === 'data:')).toBe(true);
    // Inline style attributes and handlers would be blocked by the policy.
    expect(html).not.toMatch(/<[a-z][^>]*\s(?:style|onclick)=/);
    expect(html).not.toContain('/*poster*/');
  });

  test('uses a new nonce every time', () => {
    const nonce = ({ html }) => html.match(/nonce-([^']+)'/)[1];
    expect(nonce(render())).not.toBe(nonce(render()));
  });

  test('puts the guess before the idea and real code beside the words', () => {
    const { body } = render();
    expect(body.indexOf('data-predict')).toBeLessThan(body.indexOf('Subtract one before multiplying.'));
    expect(body).toContain('href="#c-0-0"');
    expect(body).toContain('id="c-0-0"');
    expect(body).toContain('Math.max');
    expect(body).toContain('<span class="type">fix(pagination):</span>');
  });

  test('links lines to the pull request, and only when it knows which one', () => {
    expect(render().body).toMatch(/https:\/\/github\.com\/acme\/shop\/pull\/101\/files#diff-[0-9a-f]{64}R12-R14/);
    const local = render({ pull: { ...pull, repoOwner: '', repoName: '', prNumber: '0', commitSha: 'HEAD' } }).body;
    expect(local).not.toContain('/pull/');
    expect(local).toContain('src/pagination.ts');
  });

  test('says whether a second pass checked the text', () => {
    expect(render().body).not.toContain('A second pass');
    expect(render({ corrections: [] }).body).toContain('changed nothing');
    expect(render({ corrections: [{ at: 'brief.change' }] }).body).toContain('corrected or removed 1 item.');
  });

  test('does not hand the quiz explanations to a screen reader before the answer', () => {
    expect(render().body).not.toContain('aria-describedby="w-');
  });

  test('renders a hostile line quickly', () => {
    const diffFiles = structuredClone(files);
    diffFiles[0].hunks[0].lines[2].text = `"${'\\"'.repeat(60000)}`;
    const start = performance.now();
    render({ diffFiles });
    expect(performance.now() - start).toBeLessThan(1000);
  });

  test('shows what the walkthrough left out', () => {
    const { body } = render();
    expect(body).toContain('test/pagination.test.ts');
    expect(body).toContain('Pins the new offsets.');
    expect(body).not.toContain('not/in/diff.ts');
  });

  test('leaves out empty sections and their entries in the contents', () => {
    const { html } = render({ raw: sampleResponse({ background: [], trace: null, mismatches: [], risks: [], questions: [], quiz: [] }) });
    for (const id of ['background', 'open', 'quiz']) {
      expect(html).not.toContain(`<section id="${id}"`);
      expect(html).not.toContain(`href="#${id}"`);
    }
    expect(html).toContain('href="#code"');
  });

  test('escapes hostile text everywhere, including the title and the code', () => {
    const attack = '<x-evil onclick="steal()">"\' $& $1 </script>';
    const deep = (value) => {
      if (typeof value === 'string') return ['new', 'old', 'author'].includes(value) || value.includes('.ts') ? value : `${value} ${attack}`;
      if (Array.isArray(value)) return value.map(deep);
      return value && typeof value === 'object' ? Object.fromEntries(Object.entries(value).map(([key, entry]) => [key, deep(entry)])) : value;
    };
    const diffFiles = parseDiff(readPatch('01-small-bugfix.patch').replace('return { offset, limit };', `return "${attack}";`));
    const { html } = render({ raw: deep(sampleResponse()), diffFiles, pull: { ...pull, prTitle: attack, prNumber: '101"><x-evil>' }, model: attack });
    expect(html).not.toContain('<x-evil');
    expect(html).toContain('&lt;x-evil');
    expect(html).toContain('$&amp; $1');
    expect(html.match(/<\/script>/g)).toHaveLength(2);
  });

  test('writes the page in Portuguese', () => {
    const { html, body } = render({ language: 'pt-BR' });
    expect(html).toContain('<html lang="pt-BR"');
    expect(body).toContain('Intuição');
    expect(body).toContain('US$ 0,01');
    expect(body).not.toContain('Intuition');
  });

  test('both languages have the same strings', () => {
    const shape = (value) => (value && typeof value === 'object' ? Object.fromEntries(Object.entries(value).map(([key, entry]) => [key, shape(entry)])) : typeof value);
    expect(shape(strings['pt-BR'])).toEqual(shape(strings.en));
  });
});
