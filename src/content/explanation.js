/**
 * Turns raw model output into the explanation the report renders.
 *
 * Two things happen here. Every text value is reduced to plain text, and every
 * citation is resolved against the parsed diff. Whatever does not resolve is
 * dropped and counted, so the page can say how much of it was checked.
 */

const { resolveCitation } = require('../diff/parse-diff');
const { toPlainText } = require('./parser');

const LIMITS = {
  lookFirst: 3, paragraphs: 4, trace: 8, walkthrough: 9, citesPerStep: 5,
  supporting: 60, mismatches: 5, risks: 4, questions: 5, quiz: 5
};

const list = (value) => (Array.isArray(value) ? value : []);
const record = (value) => (value && typeof value === 'object' && !Array.isArray(value) ? value : {});

function paragraphs(value) {
  const source = Array.isArray(value) ? value : String(value ?? '').split(/\n{2,}/);
  return source.map(toPlainText).filter(Boolean).slice(0, LIMITS.paragraphs);
}

/** A repository file read for context can be cited like a diff, as unchanged lines. */
function contextAsFile(file) {
  return {
    path: file.path,
    oldPath: file.path,
    status: 'context',
    binary: false,
    additions: 0,
    deletions: 0,
    hunks: [{
      oldStart: 1,
      newStart: 1,
      section: '',
      lines: String(file.content || '').replace(/\n$/, '').split('\n')
        .map((text, index) => ({ type: 'ctx', oldLine: null, newLine: index + 1, text }))
    }]
  };
}

function normalizeExplanation(raw, { files = [], contextFiles = [] } = {}) {
  const source = record(raw);
  const citable = [...files, ...contextFiles.map(contextAsFile)];
  const grounding = { cited: 0, found: 0 };

  function cites(value, limit = LIMITS.citesPerStep) {
    const seen = new Set();
    const resolved = [];
    for (const entry of list(value)) {
      grounding.cited += 1;
      const hit = resolveCitation(citable, entry);
      if (!hit) continue;
      grounding.found += 1;
      const key = `${hit.path}:${hit.side}:${hit.start}-${hit.end}`;
      if (seen.has(key) || resolved.length === limit) continue;
      seen.add(key);
      resolved.push({ ...hit, note: toPlainText(record(entry).note || record(entry).reason) });
    }
    return resolved;
  }

  const brief = record(source.brief);
  const idea = record(source.idea);
  const whyFrom = ['author', 'diff', 'unstated'].includes(brief.whyFrom) ? brief.whyFrom : 'diff';

  const explanation = {
    brief: {
      change: toPlainText(brief.change),
      why: toPlainText(brief.why),
      whyFrom,
      before: toPlainText(brief.before),
      after: toPlainText(brief.after),
      lookFirst: cites(brief.lookFirst, LIMITS.lookFirst)
    },
    background: paragraphs(source.background),
    idea: { predict: normalizePrediction(idea.predict, cites), text: paragraphs(idea.text) },
    trace: normalizeTrace(source.trace, cites),
    walkthrough: list(source.walkthrough).map(record)
      .map((step) => ({ title: toPlainText(step.title), text: paragraphs(step.text), cites: cites(step.cites) }))
      .filter((step) => step.title && (step.text.length > 0 || step.cites.length > 0))
      .slice(0, LIMITS.walkthrough),
    supporting: list(source.supporting).map(record)
      .map((entry) => ({ path: toPlainText(entry.path), reason: toPlainText(entry.reason) }))
      .filter((entry) => files.some((file) => file.path === entry.path))
      .slice(0, LIMITS.supporting),
    mismatches: list(source.mismatches).map(record)
      .map((entry) => ({ claim: toPlainText(entry.claim), reality: toPlainText(entry.reality), cites: cites(entry.cites) }))
      .filter((entry) => entry.claim && entry.reality)
      .slice(0, LIMITS.mismatches),
    risks: list(source.risks).map(record)
      .map((entry) => ({ what: toPlainText(entry.what), when: toPlainText(entry.when), cites: cites(entry.cites) }))
      .filter((entry) => entry.what)
      .slice(0, LIMITS.risks),
    questions: list(source.questions).map(record)
      .map((entry) => ({ unknown: toPlainText(entry.unknown), ask: toPlainText(entry.ask) }))
      .filter((entry) => entry.ask)
      .slice(0, LIMITS.questions),
    quiz: list(source.quiz).map((entry) => normalizeQuestion(entry, cites)).filter(Boolean).slice(0, LIMITS.quiz),
    grounding
  };

  explanation.coverage = measureCoverage(files, explanation.walkthrough);
  return explanation;
}

function normalizePrediction(value, cites) {
  const item = record(value);
  const options = list(item.options).map(toPlainText).filter(Boolean);
  const answer = Number(item.answer);
  if (!toPlainText(item.question) || options.length < 2 || options.length > 4) return null;
  if (options.length !== list(item.options).length || !Number.isInteger(answer) || !options[answer]) return null;
  return {
    situation: toPlainText(item.situation),
    question: toPlainText(item.question),
    options,
    answer,
    because: toPlainText(item.because),
    cites: cites(item.cites, 1)
  };
}

function normalizeTrace(value, cites) {
  const item = record(value);
  const steps = list(item.steps).map(record)
    .map((step) => ({
      label: toPlainText(step.label),
      before: toPlainText(step.before),
      after: toPlainText(step.after),
      note: toPlainText(step.note),
      cites: cites(step.cites, 1)
    }))
    .filter((step) => step.label && (step.before || step.after))
    .slice(0, LIMITS.trace);
  if (steps.length < 2) return null;

  // Where the paths part is computed, not claimed.
  const isNew = steps.every((step) => !step.before);
  const comparable = (text) => text.replace(/[`\s]/g, '').toLowerCase();
  const divergesAt = isNew ? -1 : steps.findIndex((step) => comparable(step.before) !== comparable(step.after));
  return { title: toPlainText(item.title), input: toPlainText(item.input), steps, isNew, divergesAt };
}

/** The page already marks an answer right or wrong; "Correct:" would say it twice. */
function withoutVerdict(text) {
  const rest = text.replace(/^(?:correct|right|wrong|incorrect|corret[ao]|cert[ao]|errad[ao]|incorret[ao])\s*[:.,–—-]\s*/i, '');
  return rest.charAt(0).toUpperCase() + rest.slice(1);
}

function normalizeQuestion(value, cites) {
  const item = record(value);
  const options = list(item.options).map(record).map((option) => ({ text: toPlainText(option.text), why: withoutVerdict(toPlainText(option.why)) }));
  const answer = Number(item.answer);
  const question = toPlainText(item.question);
  if (!question || options.length < 3 || options.length > 4 || options.some((option) => !option.text)) return null;
  if (!Number.isInteger(answer) || !options[answer]) return null;
  return { question, options, answer, cites: cites(item.cites, 1) };
}

/** Counts which changed lines the walkthrough actually put on the page. */
function measureCoverage(files, walkthrough) {
  const id = (path, line) => `${path}\0${line.type}\0${line.newLine ?? line.oldLine}`;
  const shown = new Set();
  walkthrough.forEach((step) => step.cites.forEach((cite) => cite.lines.forEach((line) => {
    if (line.type !== 'ctx') shown.add(id(cite.path, line));
  })));

  let changed = 0;
  let covered = 0;
  const remaining = [];
  for (const file of files) {
    let missing = 0;
    const hunks = [];
    for (const hunk of file.hunks) {
      const open = hunk.lines.filter((line) => line.type !== 'ctx' && !shown.has(id(file.path, line))).length;
      if (open > 0) hunks.push(hunk);
      missing += open;
    }
    const total = file.additions + file.deletions;
    changed += total;
    covered += total - missing;
    if (missing > 0 || total === 0) remaining.push({ path: file.path, oldPath: file.oldPath, status: file.status, binary: file.binary, missing, total, hunks });
  }
  return { changed, covered, remaining };
}

/** The least a page needs in order to explain anything. */
function assertExplains(explanation) {
  const missing = [];
  if (!explanation.brief.change) missing.push('brief.change');
  if (explanation.idea.text.length === 0) missing.push('idea.text');
  if (explanation.walkthrough.length === 0) missing.push('walkthrough');
  if (missing.length > 0) throw new Error(`The model response is missing: ${missing.join(', ')}.`);

  const { cited, found } = explanation.grounding;
  if (cited > 0 && found / cited < 0.5) {
    throw new Error(`Only ${found} of ${cited} code references exist in the diff.`);
  }
}

module.exports = { LIMITS, normalizeExplanation, assertExplains };
