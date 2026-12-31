/**
 * Entry point: turns a pull request diff into a self-contained HTML explanation
 * and a short PR comment.
 *
 *   bun explain-pr.js [diff-file] [output.html]
 */

const { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } = require('node:fs');
const { dirname, join } = require('node:path');
const { spawnSync } = require('node:child_process');

const { DEFAULT_LANGUAGE, resolveConfig, resolveCost } = require('./src/config');
const { normalizeLanguage } = require('./src/language');
const { retrieveSelectiveContext } = require('./src/context/retrieve-context');
const { parseDiff } = require('./src/diff/parse-diff');
const { selectDiff } = require('./src/diff/select-diff');
const { parseModelContent } = require('./src/content/parser');
const { assertExplains, normalizeExplanation } = require('./src/content/explanation');
const { applyFactCheck, blindQuestions, compareAnswers } = require('./src/content/fact-check');
const { BLIND_ANSWERS, FACT_CHECK, buildBlindPrompt, buildFactCheckPrompt, buildUserPrompt, getPrompt } = require('./src/content/prompt');
const { shuffleAnswers } = require('./src/content/shuffle');
const { readPullRequest } = require('./src/github/event');
const { preparePagesFile } = require('./src/github/pages');
const { callProvider } = require('./src/providers/transport');
const { renderReport } = require('./src/render/report');
const { generateMarkdownComment } = require('./src/render/markdown-comment');

const MAX_GENERATIONS = 2;

/** File names and model text can hold line breaks, and a log line can be a workflow command. */
const oneLine = (value) => String(value).replace(/[\u0000-\u001F\u007F]+/g, ' ');

function readDiff(path) {
  if (path) {
    if (!existsSync(path)) throw new Error(`Diff file not found: ${path}`);
    return readFileSync(path, 'utf8');
  }
  for (const range of ['origin/main...HEAD', 'HEAD~1']) {
    const { status, stdout } = spawnSync('git', ['diff', range], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
    if (status === 0 && stdout.trim()) return stdout;
  }
  throw new Error('No diff file was given and the local branch has no changes to explain.');
}

function createMeter() {
  const total = { usage: { prompt_tokens: 0, completion_tokens: 0, total_tokens: 0 }, nativeCost: null };
  return {
    total,
    add({ usage, nativeCost }) {
      for (const key of Object.keys(total.usage)) total.usage[key] += Number(usage[key]) || 0;
      if (nativeCost !== null) total.nativeCost = (total.nativeCost || 0) + nativeCost;
    }
  };
}

function explain(draft, sources) {
  const explanation = normalizeExplanation(draft, sources);
  assertExplains(explanation);
  return explanation;
}

/**
 * Asks for an explanation and checks it before accepting it. A response that is
 * cut off, is not JSON, or cites code that does not exist gets one more try,
 * and the model is told what was wrong. Nothing partial is ever published.
 */
async function requestExplanation({ config, systemInstruction, userPrompt, sources, call = callProvider }) {
  const meter = createMeter();
  let problem = null;

  for (let generation = 1; generation <= MAX_GENERATIONS; generation += 1) {
    const response = await call({
      ...config,
      systemInstruction,
      userPrompt: problem ? `${userPrompt}\n\nYour previous answer was rejected: ${problem} Answer again, complete and valid.` : userPrompt
    });

    meter.add(response);

    try {
      if (response.finishReason === 'length') {
        throw new Error(`The answer was cut off at ${config.maxOutputTokens} output tokens. Be more concise.`);
      }
      const draft = parseModelContent(response.rawContent);
      return { draft, explanation: explain(draft, sources), rawContent: response.rawContent, ...meter.total, generations: generation };
    } catch (error) {
      problem = error.message;
      console.warn(`Generation ${generation}/${MAX_GENERATIONS} rejected: ${problem}`);
    }
  }

  throw new Error(`No usable explanation after ${MAX_GENERATIONS} attempts. ${problem} If the answer was cut off, raise max_output_tokens.`);
}

/** Parts of the draft that are checked side by side: one that fails does not lose the others. */
const FACT_CHECKS = [
  ['brief', 'background', 'idea.text', 'mismatches', 'risks'],
  ['walkthrough'],
  ['trace']
];
// A model that needs more than this for one part is going in circles. It is
// asked once more, since the next attempt usually finishes.
const FACT_CHECK_TOKENS = 16384;
const FACT_CHECK_ATTEMPTS = 2;

/**
 * A second pass over the draft. The text is compared with the diff. The
 * questions are answered again by a reader who does not see which answers are
 * marked, and the ones that come out different are dropped. If the pass fails,
 * the draft is still complete and still checked by code, so it is used, and
 * the page does not say that it was checked.
 */
async function factCheck({ config, userPrompt, sources, result, call = callProvider }) {
  const meter = createMeter();
  meter.add(result);
  try {
    const ask = async (name, prompt, content, read) => {
      const request = {
        ...config,
        maxOutputTokens: Math.min(config.maxOutputTokens, FACT_CHECK_TOKENS),
        systemInstruction: getPrompt(prompt),
        userPrompt: content
      };
      let problem;
      for (let attempt = 1; attempt <= FACT_CHECK_ATTEMPTS; attempt += 1) {
        try {
          const response = await call(request);
          meter.add(response);
          if (response.finishReason === 'length') throw new Error('The answer was cut off.');
          return read(parseModelContent(response.rawContent));
        } catch (error) {
          problem = error.message;
        }
      }
      console.warn(`The check of ${name} did not finish. ${problem}`);
      return null;
    };

    const { draft } = result;
    const questions = blindQuestions(draft);
    const reviews = await Promise.all([
      ...FACT_CHECKS.filter((fields) => fields[0] !== 'trace' || draft.trace).map((fields) => (
        ask(fields.join(', '), FACT_CHECK, buildFactCheckPrompt({ userPrompt, draft, fields }), (review) => review)
      )),
      ...(questions.length > 0
        ? [ask('the questions', BLIND_ANSWERS, buildBlindPrompt({ userPrompt, questions }), ({ answers }) => compareAnswers(questions, answers))]
        : [])
    ]);
    const { checked, applied } = applyFactCheck(draft, reviews);
    applied.forEach(({ at, problem }) => console.log(oneLine(`Changed ${at}: ${problem}`)));
    // The page may only say it was checked when all of it was.
    const corrections = reviews.every(Boolean) ? applied : undefined;
    return { ...result, ...meter.total, draft: checked, explanation: explain(checked, sources), corrections };
  } catch (error) {
    console.warn(`The corrections would leave the explanation incomplete, so the draft is used as it is. ${error.message}`);
    return { ...result, ...meter.total };
  }
}

function mockProvider(path) {
  const { choices, usage = {} } = JSON.parse(readFileSync(path, 'utf8'));
  return async () => ({
    rawContent: choices[0].message.content,
    usage,
    nativeCost: typeof usage.cost === 'number' ? usage.cost : null,
    finishReason: choices[0].finish_reason || 'stop'
  });
}

async function generateExplanation({
  diffFilePath,
  outputFilePath,
  markdownOutputFilePath,
  languageInput,
  repoRoot = process.cwd(),
  mockResponsePath,
  commitSha: commitShaOverride,
  apiKey,
  modelName,
  apiBaseUrl,
  aiProvider,
  ...limits
}) {
  const language = normalizeLanguage(languageInput);
  const config = resolveConfig(process.env, { aiProvider, apiKey, model: modelName, apiBaseUrl, ...limits });
  if (!config.apiKey && !mockResponsePath) {
    throw new Error(`No API key for ${config.providerMeta.name}. Set ai_api_key${config.provider === 'openrouter' ? ' or openrouter_api_key' : ''}.`);
  }

  const pull = readPullRequest();
  if (commitShaOverride !== undefined) pull.commitSha = commitShaOverride;

  const diffText = readDiff(diffFilePath);
  const files = parseDiff(diffText);
  if (files.length === 0) throw new Error('The diff is empty or is not a git diff.');

  const context = retrieveSelectiveContext({
    diffText,
    files,
    repoRoot,
    // Read the exact commit under review, never a workspace that may have moved.
    commitSha: pull.commitSha && pull.commitSha !== 'HEAD' ? pull.commitSha : null,
    enableContext: config.enableContext,
    maxContextFiles: config.maxContextFiles,
    maxContextBytes: config.maxContextBytes
  });
  context.retrievedFiles.forEach((file) => console.log(oneLine(`Context: ${file.path} (${file.sizeBytes} B, ${file.reason})`)));
  context.skippedFiles.forEach((file) => console.log(oneLine(`Context skipped: ${file.path} (${file.reason})`)));

  const { text: diff, omitted } = selectDiff(files);
  omitted.forEach((file) => console.log(oneLine(`Diff left out: ${file.path} (${file.reason})`)));

  if (!diff) throw new Error('The diff has only lockfiles, generated files or possible secrets, so there is nothing to explain.');
  // Fail on a path that cannot be written before paying for an answer.
  [outputFilePath, markdownOutputFilePath].filter(Boolean).forEach((path) => mkdirSync(dirname(path), { recursive: true }));

  console.log(`Asking ${config.providerMeta.name} (${config.model}) in ${language}...`);
  const request = {
    config,
    userPrompt: buildUserPrompt({ ...pull, diff, omitted, contextFiles: context.retrievedFiles }),
    sources: { files, contextFiles: context.retrievedFiles },
    call: mockResponsePath ? mockProvider(mockResponsePath) : callProvider
  };
  let result = await requestExplanation({ ...request, systemInstruction: getPrompt(language) });
  if (config.factCheck && !mockResponsePath) {
    console.log('Checking the draft against the diff...');
    result = await factCheck({ ...request, result });
  }

  const explanation = shuffleAnswers(result.explanation, `${pull.repoOwner}/${pull.repoName}#${pull.prNumber}:${pull.commitSha}`);
  const { cited, found } = explanation.grounding;
  const cost = resolveCost({ ...config, usage: result.usage, nativeCost: result.nativeCost });
  console.log(`Tokens: ${result.usage.prompt_tokens} in, ${result.usage.completion_tokens} out. Code references found in the diff: ${found}/${cited}.`);
  if (cost) console.log(`Cost: $${cost.usd.toFixed(6)}${cost.estimated ? ' (estimated from list price)' : ''}`);

  const report = {
    language,
    pull,
    explanation,
    files,
    omitted,
    context,
    provider: config.providerMeta.name,
    model: config.model,
    usage: result.usage,
    cost,
    corrections: result.corrections
  };
  writeFileSync(outputFilePath, renderReport(report), 'utf8');

  let pagesFilePath = null;
  if (config.publishPages) {
    // Prepares files only. Deploying them is a separate, explicit step.
    pagesFilePath = preparePagesFile({
      generatedHtmlPath: outputFilePath,
      pagesDistDir: config.pagesOutputDir,
      prNumber: pull.prNumber
    });
    console.log(`Pages directory prepared: ${pagesFilePath}`);
  }

  const markdownComment = generateMarkdownComment({ ...report, reportUrl: config.pagesDeploymentUrl });
  if (markdownOutputFilePath) writeFileSync(markdownOutputFilePath, markdownComment, 'utf8');
  console.log(`Explanation written to ${outputFilePath}`);

  return {
    language,
    pull,
    explanation,
    outputFilePath,
    markdownComment,
    draft: result.draft,
    corrections: result.corrections,
    usage: result.usage,
    cost,
    provider: config.provider,
    model: config.model,
    context,
    omitted,
    pagesFilePath
  };
}

async function main() {
  const { env } = process;
  const [diffFilePath, outputPath] = process.argv.slice(2);
  const { prNumber } = readPullRequest();
  const markdownOutputFilePath = env.MARKDOWN_OUTPUT_FILE || join(process.cwd(), `pr-explanation-${prNumber}.md`);

  const result = await generateExplanation({
    diffFilePath,
    outputFilePath: outputPath || join(process.cwd(), `pr-explanation-${prNumber}.html`),
    markdownOutputFilePath,
    languageInput: env.EXPLAINER_LANGUAGE || env.INPUT_LANGUAGE || DEFAULT_LANGUAGE,
    mockResponsePath: env.AI_MOCK_RESPONSE_PATH || env.OPENROUTER_MOCK_RESPONSE_PATH
  });

  if (env.GITHUB_OUTPUT) {
    const { cited, found } = result.explanation.grounding;
    const outputs = {
      commit_sha: result.pull.commitSha,
      provider_used: result.provider,
      model_used: result.model,
      tokens_used: result.usage.total_tokens || 0,
      cost_usd: result.cost && !result.cost.estimated ? result.cost.usd.toFixed(6) : '',
      context_files_count: result.context.retrievedFiles.length,
      citations_found: `${found}/${cited}`,
      markdown_output_file: markdownOutputFilePath,
      pages_output_file: result.pagesFilePath || ''
    };
    appendFileSync(env.GITHUB_OUTPUT, Object.entries(outputs).map(([key, value]) => `${key}=${value}\n`).join(''));
  }
}

if (require.main === module) {
  main().catch((error) => {
    console.error(`Error: ${error.message}`);
    process.exit(1);
  });
}

module.exports = { factCheck, generateExplanation, requestExplanation };
