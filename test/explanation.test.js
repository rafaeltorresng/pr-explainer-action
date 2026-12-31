const { describe, expect, test } = require('bun:test');
const { parseDiff } = require('../src/diff/parse-diff');
const { parseModelContent, toPlainText } = require('../src/content/parser');
const { assertExplains, normalizeExplanation } = require('../src/content/explanation');
const { applyFactCheck } = require('../src/content/fact-check');
const { shuffleAnswers } = require('../src/content/shuffle');
const { readPatch, sampleResponse } = require('./support/sample');

const files = parseDiff(readPatch('01-small-bugfix.patch'));
const normalize = (overrides) => normalizeExplanation(sampleResponse(overrides), { files });

describe('parsing the model response', () => {
  test('accepts fenced JSON and a missing opening brace', () => {
    expect(parseModelContent('```json\n{"a":1}\n```')).toEqual({ a: 1 });
    expect(parseModelContent('"a":1}')).toEqual({ a: 1 });
  });

  test('rejects truncated JSON instead of patching it', () => {
    expect(() => parseModelContent('{"brief":{"change":"half')).toThrow(/valid JSON/);
    expect(() => parseModelContent('"brief":{"change":"half')).toThrow(/valid JSON/);
  });

  test('reduces markup to text and leaves generics alone', () => {
    expect(toPlainText('<p>Use <code>a &lt; b</code><script>x()</script></p>')).toBe('Use `a < b`');
    expect(toPlainText('returns Array<string>')).toBe('returns Array<string>');
    expect(toPlainText({ not: 'text' })).toBe('');
  });

  test('keeps tags and globs that are what the text is about', () => {
    expect(toPlainText('Wraps it in `<div class="x">`, not `<a>`.')).toBe('Wraps it in `<div class="x">`, not `<a>`.');
    expect(toPlainText('<a>')).toBe('<a>');
    expect(toPlainText('Moves src/**/a.ts and test/**/b.ts')).toBe('Moves src/**/a.ts and test/**/b.ts');
    expect(toPlainText('Passes **kwargs to run(**opts)')).toBe('Passes **kwargs to run(**opts)');
    expect(toPlainText('This is **new** here')).toBe('This is new here');
  });
});

describe('citations', () => {
  test('replaces every reference with real lines from the diff', () => {
    const { walkthrough, grounding } = normalize();
    expect(walkthrough[0].cites[0].lines.map((line) => line.text)).toEqual([
      '  const safePage = Math.max(1, page);',
      '  const offset = page * limit;',
      '  const offset = (safePage - 1) * limit;',
      '  return { offset, limit };'
    ]);
    expect(grounding.found).toBe(grounding.cited);
  });

  test('drops and counts references that do not exist', () => {
    const explanation = normalize({
      walkthrough: [{ title: 'Step', text: ['Text'], cites: [{ path: 'src/ghost.ts', side: 'new', start: 1, end: 2 }] }]
    });
    expect(explanation.walkthrough[0].cites).toEqual([]);
    expect(explanation.grounding.cited - explanation.grounding.found).toBe(1);
  });

  test('can cite a file that was sent for context', () => {
    const { walkthrough } = normalizeExplanation(sampleResponse({
      walkthrough: [{ title: 'Step', text: [], cites: [{ path: 'src/caller.ts', side: 'new', start: 2, end: 2 }] }]
    }), { files, contextFiles: [{ path: 'src/caller.ts', content: 'one\ntwo\n' }] });
    expect(walkthrough[0].cites[0].lines[0].text).toBe('two');
    expect(walkthrough[0].cites[0].inDiff).toBe(false);
  });

  test('rejects an answer with nothing to teach, or mostly invented references', () => {
    expect(() => assertExplains(normalizeExplanation({}, { files }))).toThrow(/brief\.change, idea\.text, walkthrough/);
    const ghost = { path: 'ghost.ts', side: 'new', start: 1, end: 1 };
    const invented = normalize({ walkthrough: [{ title: 'Step', text: ['Text'], cites: Array(20).fill(ghost) }] });
    expect(() => assertExplains(invented)).toThrow(/code references exist/);
    expect(() => assertExplains(normalize())).not.toThrow();
  });
});

describe('correcting a draft', () => {
  const draft = sampleResponse();
  const change = (at, value) => ({ corrections: [{ at, value, problem: 'p' }] });

  test('replaces only what is named, and leaves the draft as it was', () => {
    const { checked, applied } = applyFactCheck(draft, [change('quiz[0].options[1].why', 'Better.'), null]);
    expect(checked.quiz[0].options[1].why).toBe('Better.');
    expect(checked.brief).toEqual(draft.brief);
    expect(draft.quiz[0].options[1].why).toBe('The clamp runs first.');
    expect(applied).toHaveLength(1);
  });

  test('ignores paths that do not exist, other types, and anything outside the explanation', () => {
    for (const [at, value] of [
      ['quiz[9].question', 'x'], ['brief.nope', 'x'], ['brief.change', { a: 1 }], ['quiz[0].answer', '1'],
      ['__proto__.polluted', 'x'], ['brief.constructor.name', 'x'], ['brief.change', ''], ['', 'x'], [null, 'x']
    ]) expect(applyFactCheck(draft, [change(at, value)]).applied).toEqual([]);
    expect({}.polluted).toBeUndefined();
    expect(applyFactCheck(draft, [null, {}]).checked).toEqual(draft);
  });

  test('removes list items by their original position and adds mismatches', () => {
    const two = sampleResponse({ quiz: [{ question: 'a' }, { question: 'b' }, { question: 'c' }] });
    const mismatch = { claim: 'Says x', reality: 'Does y', cites: [] };
    const { checked, applied } = applyFactCheck(two, [{ remove: [{ at: 'quiz[0]' }] }, { remove: [{ at: 'quiz[1]' }, { at: 'brief' }], mismatches: [mismatch, {}] }]);
    expect(checked.quiz).toEqual([{ question: 'c' }]);
    expect(checked.mismatches).toEqual([mismatch]);
    expect(applied).toHaveLength(3);
  });
});

describe('what is computed rather than claimed', () => {
  test('finds where the old and new traces part, ignoring formatting', () => {
    expect(normalize().trace.divergesAt).toBe(1);
    const same = sampleResponse().trace;
    same.steps[1].before = same.steps[1].after;
    expect(normalize({ trace: same }).trace.divergesAt).toBe(-1);
  });

  test('marks a trace of new code, and drops a trace of one step', () => {
    const { trace } = sampleResponse();
    const fresh = { ...trace, steps: trace.steps.map((step) => ({ ...step, before: '' })) };
    expect(normalize({ trace: fresh }).trace.isNew).toBe(true);
    expect(normalize({ trace: { ...trace, steps: trace.steps.slice(0, 1) } }).trace).toBeNull();
  });

  test('counts the changed lines the walkthrough leaves out', () => {
    const { coverage, supporting } = normalize();
    expect(coverage).toMatchObject({ changed: 6, covered: 2 });
    expect(coverage.remaining.map(({ path, missing }) => [path, missing])).toEqual([['test/pagination.test.ts', 4]]);
    expect(supporting.map(({ path }) => path)).toEqual(['test/pagination.test.ts']);
  });
});

describe('questions', () => {
  const item = sampleResponse().quiz[0];

  test('drops malformed ones', () => {
    const { quiz } = normalize({ quiz: [
      { ...item, answer: 9 }, { ...item, options: item.options.slice(0, 2) }, { ...item, question: '' }, null, item
    ] });
    expect(quiz).toHaveLength(1);
    expect(normalize({ quiz: 'none' }).quiz).toEqual([]);
    expect(normalize({ idea: { text: ['x'], predict: { question: 'Q', options: ['a'], answer: 0 } } }).idea.predict).toBeNull();
  });

  test('does not say "Correct" where the page already shows it', () => {
    expect(normalize().quiz[0].options[0].why).toBe('The clamp turns 0 into 1.');
  });

  test('moves right answers around, keeps each explanation with its option, and is stable', () => {
    const quiz = Array.from({ length: 4 }, () => ({
      ...item, options: [...item.options, { text: '5', why: 'No such page.' }]
    }));
    const explanation = normalize({ quiz });
    const shuffled = shuffleAnswers(explanation, 'acme/shop#101:abc');
    expect(shuffled.quiz.map(({ answer }) => answer).sort()).toEqual([0, 1, 2, 3]);
    for (const question of shuffled.quiz) {
      expect(question.options[question.answer]).toEqual({ text: '0', why: 'The clamp turns 0 into 1.' });
      expect(question.options).toHaveLength(4);
    }
    expect(shuffled.idea.predict.options[shuffled.idea.predict.answer]).toBe('20');
    expect(shuffleAnswers(explanation, 'acme/shop#101:abc')).toEqual(shuffled);
  });
});
