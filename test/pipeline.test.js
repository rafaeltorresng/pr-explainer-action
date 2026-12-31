const { afterEach, beforeEach, describe, expect, spyOn, test } = require('bun:test');
const { existsSync, readFileSync } = require('node:fs');
const { join } = require('node:path');
const { factCheck, generateExplanation, requestExplanation } = require('../explain-pr');
const { parseDiff } = require('../src/diff/parse-diff');
const { FIXTURES, mockFile, patchPath, readPatch, sampleResponse, tempDir } = require('./support/sample');

const catalog = JSON.parse(readFileSync(join(FIXTURES, 'catalog.json'), 'utf8'));
const cite = (path, start, end = start) => ({ path, side: 'new', start, end });

const PR_VARIABLES = ['GITHUB_EVENT_PATH', 'PR_CONTEXT_FILE', 'GITHUB_REPOSITORY', 'PR_NUMBER', 'PUBLISH_PAGES', 'PAGES_DEPLOYMENT_URL', 'PAGES_OUTPUT_DIR'];
let saved;
let spies;
beforeEach(() => {
  saved = Object.fromEntries(PR_VARIABLES.map((name) => [name, process.env[name]]));
  PR_VARIABLES.forEach((name) => delete process.env[name]);
  spies = [spyOn(console, 'log').mockImplementation(() => {}), spyOn(console, 'warn').mockImplementation(() => {})];
});
afterEach(() => {
  spies.forEach((spy) => spy.mockRestore());
  for (const [name, value] of Object.entries(saved)) {
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
  }
});

function run(patch, response, options = {}) {
  const dir = tempDir();
  return generateExplanation({
    diffFilePath: patchPath(patch),
    outputFilePath: join(dir, 'report.html'),
    languageInput: 'en',
    apiKey: 'test',
    commitSha: null,
    repoRoot: FIXTURES,
    mockResponsePath: mockFile(dir, response),
    ...options
  });
}

describe('from diff to report', () => {
  test('writes the report and the comment', async () => {
    const result = await run('01-small-bugfix.patch', sampleResponse());
    const html = readFileSync(result.outputFilePath, 'utf8');
    expect(html).toContain('Page 1 now starts at row 0.');
    expect(result.markdownComment).toContain('Page 1 now starts at row 0.');
    expect(result.usage.total_tokens).toBe(150);
    expect(result.pagesFilePath).toBeNull();
  });

  test('reads a script the workflow runs, so a claim about it can be checked', async () => {
    const script = 'scripts/deploy-policy.sh';
    const lines = readFileSync(join(FIXTURES, script), 'utf8').split('\n');
    const patchLine = lines.findIndex((line) => line.includes('PATCH')) + 1;
    const result = await run('06-infra-workflow-script.patch', sampleResponse({
      brief: { change: 'The workflow now syncs the policy.', lookFirst: [cite(script, patchLine)] },
      idea: { text: ['The script sends one request.'] },
      trace: null,
      walkthrough: [{ title: 'The script', text: ['It sends a PATCH.'], cites: [cite(script, patchLine)] }],
      mismatches: [{ claim: 'Redeploys the worker.', reality: 'The script only changes a policy.', cites: [cite(script, patchLine)] }],
      quiz: []
    }));
    expect(result.context.snapshot.mode).toBe('workspace');
    expect(result.context.retrievedFiles.map(({ path }) => path)).toContain(script);
    expect(result.markdownComment).toContain('The script only changes a policy.');
    expect(readFileSync(result.outputFilePath, 'utf8')).toContain('PATCH');
  });

  test('prepares a Pages directory only when asked, and never guesses its URL', async () => {
    const dir = tempDir();
    process.env.PUBLISH_PAGES = 'true';
    process.env.PAGES_OUTPUT_DIR = join(dir, 'pages');
    process.env.PR_NUMBER = '42';
    const result = await run('01-small-bugfix.patch', sampleResponse());
    expect(existsSync(result.pagesFilePath)).toBe(true);
    expect(result.pagesFilePath).toContain('pr-42');
    expect(result.markdownComment).not.toContain('Read the explanation');

    process.env.PAGES_DEPLOYMENT_URL = 'https://acme.github.io/shop/pr-42/';
    expect((await run('01-small-bugfix.patch', sampleResponse())).markdownComment).toContain('](https://acme.github.io/shop/pr-42/)');
  });

  test('fails with a message that says what to do', async () => {
    await expect(run('01-small-bugfix.patch', sampleResponse(), { diffFilePath: '/nope.patch' })).rejects.toThrow(/Diff file not found/);
    await expect(run('catalog.json', sampleResponse())).rejects.toThrow(/not a git diff/);
    await expect(run('01-small-bugfix.patch', '{"brief":')).rejects.toThrow(/No usable explanation/);
  });
});

describe('checking an answer before publishing it', () => {
  const sources = { files: parseDiff(readPatch('01-small-bugfix.patch')) };
  const answer = (rawContent, finishReason = 'stop') => ({ rawContent, finishReason, nativeCost: 0.01, usage: { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 } });
  const ask = (responses) => {
    const prompts = [];
    const call = async ({ userPrompt }) => { prompts.push(userPrompt); return responses[prompts.length - 1]; };
    return { prompts, result: requestExplanation({ config: { maxOutputTokens: 100 }, systemInstruction: 's', userPrompt: 'u', sources, call }) };
  };
  const good = answer(JSON.stringify(sampleResponse()));

  test('asks once when the answer is good', async () => {
    const { prompts, result } = ask([good]);
    expect((await result).generations).toBe(1);
    expect(prompts).toEqual(['u']);
  });

  test('asks again with the reason, and adds up tokens and cost', async () => {
    const { prompts, result } = ask([answer(JSON.stringify(sampleResponse()), 'length'), good]);
    expect(await result).toMatchObject({ generations: 2, nativeCost: 0.02, usage: { total_tokens: 30 } });
    expect(prompts[1]).toContain('cut off at 100 output tokens');
  });

  test('gives up after two bad answers', async () => {
    const { prompts, result } = ask([answer('nope'), answer('{}'), good]);
    await expect(result).rejects.toThrow(/after 2 attempts.*brief\.change/);
    expect(prompts).toHaveLength(2);
  });
});

describe('second pass over the draft', () => {
  const sources = { files: parseDiff(readPatch('01-small-bugfix.patch')) };
  const draft = sampleResponse();
  const usage = { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 };
  const isBlind = ({ userPrompt }) => userPrompt.includes('<questions>');
  // The second reader sees sorted options: "20" is B of 0, 20, 40, and "0" is B of -10, 0, 10.
  const agree = JSON.stringify({ answers: [{ id: 'q1', answer: 'B' }, { id: 'q2', answer: 'B' }] });
  const check = (rawContent, finishReason = 'stop', answers = agree) => {
    const requests = [];
    const call = async (request) => {
      requests.push(request);
      return { rawContent: isBlind(request) ? answers : rawContent, finishReason, nativeCost: 0.01, usage };
    };
    const result = { draft, explanation: { walkthrough: draft.walkthrough }, usage, nativeCost: 0.02 };
    return factCheck({ config: { maxOutputTokens: 32768 }, userPrompt: '<diff>x</diff>\n\nWrite it.', sources, result, call }).then((value) => ({ value, requests }));
  };

  test('applies the corrections and counts every request', async () => {
    const { value, requests } = await check(JSON.stringify({ corrections: [{ at: 'brief.change', value: 'Page 1 starts at offset 0.', problem: 'p' }] }));
    expect(value.explanation.brief.change).toBe('Page 1 starts at offset 0.');
    expect(value.corrections).toHaveLength(1);
    expect(value.usage.total_tokens).toBe(75);
    expect(value.nativeCost).toBeCloseTo(0.06);
    expect(requests).toHaveLength(4);
    expect(requests[0].maxOutputTokens).toBe(16384);
    expect(requests[0].userPrompt).toContain('<diff>x</diff>');
    expect(requests[0].userPrompt).toContain('<draft>');
    expect(requests[0].userPrompt).not.toContain('Write it.');
  });

  test('drops a question when a reader who cannot see the marked answer picks another', async () => {
    const answers = JSON.stringify({ answers: [{ id: 'q1', answer: 'B' }, { id: 'q2', answer: null, because: 'Two fit.' }] });
    const { value, requests } = await check('{}', 'stop', answers);
    expect(value.explanation.quiz).toEqual([]);
    expect(value.explanation.idea.predict).not.toBeNull();
    expect(value.corrections.map(({ at }) => at)).toEqual(['quiz[0]']);
    const { userPrompt } = requests.find(isBlind);
    expect(userPrompt).toContain('q1. Page is 2 and limit is 20. What is the new offset?\n  A) 0\n  B) 20\n  C) 40');
    expect(userPrompt).not.toContain('One page comes before it.');
    expect(userPrompt).not.toContain('<draft>');

    const wrongGuess = await check('{}', 'stop', agree.replace('"B"', '"A"'));
    expect(wrongGuess.value.explanation.idea.predict).toBeNull();
    expect(wrongGuess.value.explanation.quiz).toHaveLength(1);
  });

  test('asks again when one part is cut off', async () => {
    let calls = 0;
    const call = async (request) => { calls += 1; return { rawContent: isBlind(request) ? agree : '{}', finishReason: calls === 1 ? 'length' : 'stop', nativeCost: null, usage }; };
    const value = await factCheck({ config: { maxOutputTokens: 9000 }, userPrompt: 'u', sources, result: { draft, explanation: {}, usage, nativeCost: null }, call });
    expect(calls).toBe(5);
    expect(value.corrections).toEqual([]);
  });

  test('uses the parts that finished, without claiming that all of it was checked', async () => {
    const good = JSON.stringify({ corrections: [{ at: 'trace.title', value: 'Page 2', problem: 'p' }] });
    const result = { draft, explanation: {}, usage, nativeCost: null };
    const call = async ({ userPrompt }) => ({ rawContent: userPrompt.includes('draft: trace.') ? good : 'nope', finishReason: 'stop', nativeCost: null, usage });
    const value = await factCheck({ config: { maxOutputTokens: 32768 }, userPrompt: 'u', sources, result, call });
    expect(value.explanation.trace.title).toBe('Page 2');
    expect(value.explanation.quiz).toHaveLength(1);
    expect(value.corrections).toBeUndefined();
  });

  test('keeps the draft when the check fails, is cut off, or would break the explanation', async () => {
    const empty = JSON.stringify({ remove: draft.walkthrough.map((_, i) => ({ at: `walkthrough[${i}]` })) });
    for (const args of [['nope', 'stop', 'nope'], ['{}', 'length'], [empty]]) {
      const { value } = await check(...args);
      expect(value.explanation.walkthrough).toHaveLength(draft.walkthrough.length);
      expect(value.draft).toEqual(draft);
      expect(value.corrections).toBeUndefined();
      expect(value.usage.total_tokens).toBeGreaterThan(15);
    }
  });
});

describe('fixtures', () => {
  test('cover ten kinds of change, and every patch parses', () => {
    expect(new Set(catalog.map(({ category }) => category)).size).toBe(10);
    for (const { patchFile } of catalog) {
      const files = parseDiff(readPatch(patchFile));
      expect(files.length).toBeGreaterThan(0);
      expect(files.every((file) => file.additions + file.deletions > 0)).toBe(true);
    }
  });
});
