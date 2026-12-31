/**
 * Writes a model answer for the CI run of the composite action. It cites a
 * line of the diff the Action will read, and tries to inject markup.
 *
 *   bun test/support/ci-answer.js <folder>
 */
const { execFileSync } = require('node:child_process');
const { appendFileSync, readFileSync } = require('node:fs');
const { parseDiff } = require('../../src/diff/parse-diff');
const { selectDiff } = require('../../src/diff/select-diff');
const { mockFile, sampleResponse } = require('./sample');

const { GITHUB_EVENT_PATH, GITHUB_OUTPUT } = process.env;
const pull = GITHUB_EVENT_PATH ? JSON.parse(readFileSync(GITHUB_EVENT_PATH, 'utf8')).pull_request : null;
const range = `origin/${pull ? pull.base.ref : 'main'}...${pull ? pull.head.sha : 'HEAD'}`;
const files = parseDiff(execFileSync('git', ['diff', range], { encoding: 'utf8', maxBuffer: 1 << 28 }));

const omitted = new Set(selectDiff(files).omitted.map(({ path }) => path));
const added = (file) => file.hunks.flatMap((hunk) => hunk.lines).find((line) => line.type === 'add');
const file = files.find((candidate) => !omitted.has(candidate.path) && added(candidate));
if (!file) throw new Error(`No added line to cite in ${range}.`);
const line = added(file).newLine;

const answer = JSON.stringify(sampleResponse(), (key, value) => (
  value && typeof value === 'object' && value.path && value.start
    ? { ...value, path: file.path, side: 'new', start: line, end: line }
    : value
));
const hostile = JSON.parse(answer);
hostile.brief.change = 'Shows <img src=x onerror=alert(1)> as text.';
mockFile(process.argv[2] || '.', hostile);
console.log(`Citing ${file.path}:${line} from ${range}.`);
if (GITHUB_OUTPUT) appendFileSync(GITHUB_OUTPUT, `cited=${file.path}\n`);
