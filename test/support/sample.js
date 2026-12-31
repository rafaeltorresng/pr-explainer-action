const { readFileSync, writeFileSync, mkdtempSync } = require('node:fs');
const { join } = require('node:path');
const { tmpdir } = require('node:os');

const FIXTURES = join(__dirname, '../../fixtures/synthetic');
const patchPath = (name) => join(FIXTURES, name);
const readPatch = (name) => readFileSync(patchPath(name), 'utf8');
const tempDir = () => mkdtempSync(join(tmpdir(), 'pr-explainer-'));

const pull = {
  prTitle: 'fix(pagination): start page 1 at offset 0',
  prNumber: '101',
  prBody: 'Page 1 skipped the first rows.',
  commitSha: 'abcdef1234567890abcdef1234567890abcdef12',
  repoOwner: 'acme',
  repoName: 'shop',
  serverUrl: 'https://github.com'
};

const option = (text, why) => ({ text, why });

/** A complete, correct answer for fixtures/synthetic/01-small-bugfix.patch. */
function sampleResponse(overrides = {}) {
  return {
    brief: {
      change: 'Page 1 now starts at row 0.',
      why: 'The first page skipped rows.',
      whyFrom: 'author',
      before: 'Page 1 with limit 20 started at offset 20.',
      after: 'Page 1 with limit 20 starts at offset 0.',
      lookFirst: [{ path: 'src/pagination.ts', side: 'new', start: 13, end: 13, reason: 'The formula.' }]
    },
    background: ['A page number becomes an `offset`.'],
    idea: {
      predict: {
        situation: 'Page is 2 and limit is 20.',
        question: 'What is the new offset?',
        options: ['20', '40', '0'],
        answer: 0,
        because: 'One page comes before it.',
        cites: [{ path: 'src/pagination.ts', side: 'new', start: 13, end: 13 }]
      },
      text: ['Subtract one before multiplying.']
    },
    trace: {
      title: 'Page 2, limit 20',
      input: 'page = 2, limit = 20',
      steps: [
        { label: 'Clamp', before: 'safePage = 2', after: '`safePage = 2`', note: '', cites: [{ path: 'src/pagination.ts', side: 'new', start: 12, end: 12 }] },
        { label: 'Multiply', before: 'offset = 40', after: 'offset = 20', note: '', cites: [{ path: 'src/pagination.ts', side: 'new', start: 13, end: 13 }] }
      ]
    },
    walkthrough: [{
      title: 'The formula',
      text: ['`safePage` is finally used.'],
      cites: [{ path: 'src/pagination.ts', side: 'new', start: 12, end: 14, note: 'Clamp, then multiply.' }]
    }],
    supporting: [{ path: 'test/pagination.test.ts', reason: 'Pins the new offsets.' }, { path: 'not/in/diff.ts', reason: 'Invented.' }],
    mismatches: [],
    risks: [{ what: 'A caller that already subtracted one now goes back a page.', when: 'It passes page - 1.', cites: [] }],
    questions: [{ unknown: 'Other callers are not shown.', ask: 'Does any caller pass a zero-based page?' }],
    quiz: [{
      question: 'What offset does page 0 give with limit 10?',
      options: [option('0', 'Correct: the clamp turns 0 into 1.'), option('-10', 'The clamp runs first.'), option('10', 'That was page 1 before.')],
      answer: 0,
      cites: [{ path: 'src/pagination.ts', side: 'new', start: 12, end: 13 }]
    }],
    ...overrides
  };
}

function mockFile(dir, content, { finishReason = 'stop', usage } = {}) {
  const path = join(dir, 'mock.json');
  writeFileSync(path, JSON.stringify({
    choices: [{ message: { content: typeof content === 'string' ? content : JSON.stringify(content) }, finish_reason: finishReason }],
    usage: usage || { prompt_tokens: 100, completion_tokens: 50, total_tokens: 150 }
  }));
  return path;
}

module.exports = { FIXTURES, mockFile, patchPath, pull, readPatch, sampleResponse, tempDir };
