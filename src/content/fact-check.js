/**
 * Applies the corrections a second pass makes to a draft.
 *
 * The model returns small edits instead of a new explanation, so a check is
 * cheap, and nothing it did not question can change. An edit only counts when
 * it points at something that exists and keeps its type.
 */

const LISTS_TO_PRUNE = ['background', 'walkthrough', 'mismatches', 'risks', 'questions', 'quiz', 'supporting'];
const FIELDS = ['brief', 'background', 'idea', 'trace', 'walkthrough', 'supporting', 'mismatches', 'risks', 'questions', 'quiz'];

const list = (value) => (Array.isArray(value) ? value : []);
const kind = (value) => (Array.isArray(value) ? 'array' : value === null ? 'null' : typeof value);

/** "quiz[1].options[0].why" as keys, or null when it is not a path into the draft. */
function parsePath(path) {
  const text = String(path ?? '').trim();
  if (!/^[a-z]+(?:\.[a-z]+|\[\d+\])*$/i.test(text)) return null;
  const keys = text.match(/[a-z]+|\d+/gi).map((key) => (/^\d/.test(key) ? Number(key) : key));
  return FIELDS.includes(keys[0]) ? keys : null;
}

function locate(draft, path) {
  const keys = parsePath(path);
  if (!keys) return null;
  let parent = draft;
  for (const key of keys.slice(0, -1)) {
    if (parent === null || typeof parent !== 'object' || !Object.hasOwn(parent, key)) return null;
    parent = parent[key];
  }
  const key = keys[keys.length - 1];
  if (parent === null || typeof parent !== 'object' || !Object.hasOwn(parent, key)) return null;
  return { parent, key, keys };
}

/** The guess and the quiz, with their options in a neutral order and nothing about the marked one. */
function blindQuestions(draft) {
  const predict = draft && draft.idea && draft.idea.predict;
  const items = [
    ...(predict ? [{ at: 'idea.predict', item: predict, question: [predict.situation, predict.question].filter(Boolean).join(' ') }] : []),
    ...list(draft && draft.quiz).map((item, index) => ({ at: `quiz[${index}]`, item: item || {}, question: item && item.question }))
  ];
  return items.map(({ at, item, question }, index) => {
    const options = list(item.options)
      .map((option, position) => ({ position, text: String((option && option.text) ?? option ?? '') }))
      .sort((a, b) => (a.text < b.text ? -1 : 1))
      .map((option, order) => ({ ...option, letter: String.fromCharCode(65 + order) }));
    return { id: `q${index + 1}`, at, question: String(question ?? ''), options, marked: options.find(({ position }) => position === item.answer)?.letter };
  });
}

/** Drops every question whose marked answer is not the one the code led a second reader to. */
function compareAnswers(questions, answers) {
  const given = new Map(list(answers).filter(Boolean).map((entry) => [String(entry.id), entry]));
  if (!questions.every(({ id }) => given.has(id))) throw new Error('Some questions were not answered.');
  const remove = questions.filter(({ id, marked }) => given.get(id).answer !== marked).map(({ id, at, marked }) => ({
    at, problem: `The draft marks ${marked}, a second reader chose ${given.get(id).answer ?? 'none'}: ${given.get(id).because ?? ''}`
  }));
  return { remove };
}

function applyFactCheck(draft, reviews) {
  const all = (name) => reviews.filter(Boolean).flatMap((review) => list(review[name]));
  const checked = structuredClone(draft);
  const applied = [];

  for (const { at, value, problem } of all('corrections').filter(Boolean)) {
    const target = locate(checked, at);
    if (!target || kind(value) !== kind(target.parent[target.key]) || value === '') continue;
    if (JSON.stringify(target.parent[target.key]) === JSON.stringify(value)) continue;
    target.parent[target.key] = value;
    applied.push({ at, problem: String(problem ?? '') });
  }

  // Marked first and dropped at the end, so earlier removals do not shift later paths.
  const removed = new Set();
  for (const { at, problem } of all('remove').filter(Boolean)) {
    const target = locate(checked, at);
    if (target && at === 'idea.predict') {
      target.parent.predict = null;
      applied.push({ at, problem: String(problem ?? '') });
      continue;
    }
    if (!target || target.keys.length !== 2 || !LISTS_TO_PRUNE.includes(target.keys[0])) continue;
    removed.add(target.parent[target.key]);
    applied.push({ at, problem: String(problem ?? '') });
  }
  for (const name of LISTS_TO_PRUNE) {
    if (Array.isArray(checked[name])) checked[name] = checked[name].filter((entry) => !removed.has(entry));
  }

  for (const entry of all('mismatches')) {
    if (!entry || !entry.claim || !entry.reality) continue;
    checked.mismatches = [...list(checked.mismatches), entry];
    applied.push({ at: 'mismatches', problem: String(entry.reality) });
  }

  return { checked, applied };
}

module.exports = { applyFactCheck, blindQuestions, compareAnswers };
