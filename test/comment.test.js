const { describe, expect, test } = require('bun:test');
const { parseDiff } = require('../src/diff/parse-diff');
const { normalizeExplanation } = require('../src/content/explanation');
const {
  COMMENT_MARKER, fillReportLink, generateMarkdownComment, generateOutdatedComment, safeCodeSpan, safeHttpsUrl, sanitizeInlineText, sanitizeProse
} = require('../src/render/markdown-comment');
const { pull, readPatch, sampleResponse } = require('./support/sample');

const files = parseDiff(readPatch('01-small-bugfix.patch'));
const comment = (raw, options = {}) => generateMarkdownComment({ explanation: normalizeExplanation(sampleResponse(raw), { files }), pull, ...options });

describe('pull request comment', () => {
  test('says what changed, where to look, and links the report', () => {
    const body = comment({}, { reportUrl: 'https://example.com/report' });
    expect(body.startsWith(COMMENT_MARKER)).toBe(true);
    expect(body).toContain('Page 1 now starts at row 0.');
    expect(body).toContain('**Before:** Page 1 with limit 20 started at offset 20.');
    expect(body).toMatch(/- \[`src\/pagination\.ts:13`\]\(https:\/\/github\.com\/acme\/shop\/pull\/101\/files#diff-\w+R13\) The formula\./);
    expect(body).toContain('**[Read the explanation and answer 1 question](https://example.com/report)**');
    expect(body).toContain('`abcdef1`');
    expect(body.split('\n').length).toBeLessThan(15);
  });

  test('waits for the upload to know the link, and drops the line without one', () => {
    const body = comment({}, { language: 'pt-BR' });
    const url = 'https://github.com/acme/shop/actions/runs/1/artifacts/2';
    expect(fillReportLink(body, { url, language: 'pt-BR' })).toContain(`**[Ler a explicação e responder 1 pergunta](${url})**`);
    const without = fillReportLink(body, { url: 'http://insecure.example', language: 'pt-BR' });
    expect(without).not.toContain('Ler a explicação');
    expect(without).not.toContain('report-link');
  });

  test('puts a disagreement with the description in front of the reader', () => {
    expect(comment({ mismatches: [{ claim: 'Clears the cache.', reality: 'No cache code changes.', cites: [] }] }))
      .toContain('**The description and the code disagree:** No cache code changes.');
  });

  test('model text cannot become Markdown, a mention, a link, or an issue reference', () => {
    const { brief } = sampleResponse();
    const body = comment({ brief: { ...brief, change: '# Hi\n@maintainer fixes #12 [click](https://evil.example) <x-tag> **b** | `code @kept`' } });
    expect(body).not.toContain('\n# Hi');
    expect(body).toContain('\\# Hi @&#8203;maintainer fixes #&#8203;12 \\[click\\](https&#58;//evil.example) \\<x-tag\\> b \\| `code @kept`');
    expect(sanitizeInlineText('1. item')).toBe('1\\. item');
    expect(sanitizeInlineText('x'.repeat(50), 10)).toHaveLength(10);
    expect(sanitizeProse('a `b` c')).toBe('a `b` c');
    expect(safeCodeSpan('a`b\nc')).toBe('a b c');
    expect(safeHttpsUrl('https://a.example/x) [y](javascript:z')).toBeNull();
  });

  test('a file name cannot pose as one of our markers', () => {
    expect(safeCodeSpan('docs/<!-- pr-explainer-skip -->.md')).not.toContain('<!--');
    const body = comment({ brief: { ...sampleResponse().brief, change: 'See `<!-- pr-explainer-report-link:9 -->` here.' } });
    const filled = fillReportLink(body, { url: 'https://example.com/report', language: 'en' });
    expect(filled).toContain('answer 1 question](https://example.com/report)');
  });

  test('GH-12 is not a reference either', () => {
    expect(sanitizeInlineText('see GH-12 and gh-pages')).toBe('see GH&#8203;-12 and gh-pages');
  });

  test('marks an older explanation once, however many commits follow', () => {
    const once = generateOutdatedComment(comment(), '112233445566');
    const twice = generateOutdatedComment(once, '998877665544');
    expect(once).toContain('The latest commit is `1122334`');
    expect(twice).toContain('`9988776`');
    expect(twice).not.toContain('1122334');
    expect(twice.match(/\[!NOTE\]/g)).toHaveLength(1);
    expect(twice).toContain('Page 1 now starts at row 0.');
  });
});
