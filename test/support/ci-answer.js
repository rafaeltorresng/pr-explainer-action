/**
 * Writes a model answer for the CI run of the composite action. It cites the
 * one file CI is sure to have in the diff, and tries to inject markup.
 *
 *   bun test/support/ci-answer.js <folder>
 */
const { mockFile, sampleResponse } = require('./sample');

const answer = JSON.stringify(sampleResponse(), (key, value) => (
  value && typeof value === 'object' && value.path && value.start
    ? { ...value, path: '.ci-validation.txt', side: 'new', start: 1, end: 1 }
    : value
));
const hostile = JSON.parse(answer);
hostile.brief.change = 'Shows <img src=x onerror=alert(1)> as text.';
mockFile(process.argv[2] || '.', hostile);
