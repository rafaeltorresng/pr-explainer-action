const { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } = require('node:fs');
const { dirname } = require('node:path');
const { normalizeLanguage } = require('../language');
const { parseDiff } = require('../diff/parse-diff');
const { selectDiff } = require('../diff/select-diff');
const { createGitHubClient } = require('./client');
const {
  resolveLifecycleContext,
  postOrUpdateComment,
  markCommentOutdated
} = require('./lifecycle');

const {
  SKIP_COMMENT_MARKER: SKIP_MARKER,
  DENIED_COMMENT_MARKER: DENIED_MARKER,
  fillReportLink,
  safeHttpsUrl
} = require('../render/markdown-comment');

function parseArgs(argv) {
  const args = { _: [] };
  for (let index = 0; index < argv.length; index += 1) {
    const value = argv[index];
    if (value.startsWith('--')) {
      const key = value.slice(2);
      const next = argv[index + 1];
      if (next && !next.startsWith('--')) {
        args[key] = next;
        index += 1;
      } else {
        args[key] = true;
      }
    } else {
      args._.push(value);
    }
  }
  return args;
}

function readJsonFile(path) {
  if (!path || !existsSync(path)) return {};
  try {
    return JSON.parse(readFileSync(path, 'utf8'));
  } catch (error) {
    console.warn(`Could not parse JSON file ${path}: ${error.message}`);
    return {};
  }
}

function writeJsonFile(path, value) {
  if (!path) return;
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, `${JSON.stringify(value, null, 2)}\n`, 'utf8');
}

function writeGithubOutputs(path, values) {
  if (!path) return;
  const lines = Object.entries(values).map(([key, value]) => {
    const safe = value === null || value === undefined ? '' : String(value);
    return `${key}=${safe.replace(/\r?\n/g, ' ')}`;
  });
  appendFileSync(path, `${lines.join('\n')}\n`);
}

function buildContextFile(result, env = process.env) {
  const headSha = result.headSha || env.PR_HEAD_SHA || (result.mode === 'generate' ? env.GITHUB_SHA : '') || '';
  return {
    mode: result.mode,
    reason: result.reason || '',
    prNumber: String(result.prNumber || env.PR_NUMBER || '0'),
    prTitle: String(result.prTitle || env.PR_TITLE || 'Code Changes'),
    prBody: String(result.prBody || env.PR_BODY || '').slice(0, 8000),
    commitSha: headSha,
    headSha,
    baseRef: String(result.baseRef || env.INPUT_BASE_REF || env.GITHUB_BASE_REF || 'main'),
    baseSha: String(result.baseSha || ''),
    repoOwner: String(result.repoOwner || ''),
    repoName: String(result.repoName || ''),
    requestedBy: String(result.requestedBy || '')
  };
}

const NOTICES = {
  en: {
    empty: 'This pull request has nothing to explain: no code changes, or only files that are not sent to the model, such as lockfiles.',
    large: (lines, limit) => `This pull request changes ${lines} lines, more than the limit of ${limit}, so it was not explained. Raise \`max_lines\` to change that.`,
    denied: 'Only people with write access can run `/explain`, because it spends the repository\'s AI credits.'
  },
  'pt-BR': {
    empty: 'Este pull request não tem o que explicar: não muda código, ou só muda arquivos que não vão para o modelo, como lockfiles.',
    large: (lines, limit) => `Este pull request altera ${lines} linhas, acima do limite de ${limit}, então não foi explicado. Aumente \`max_lines\` para mudar isso.`,
    denied: 'Só quem tem permissão de escrita pode usar `/explain`, porque o comando gasta os créditos de IA do repositório.'
  }
};

function buildSkipBody({ language = 'en', linesChanged = '0', maxLines = '15000', diffEmpty = false }) {
  const notices = NOTICES[language] || NOTICES.en;
  return `${SKIP_MARKER}\n${diffEmpty ? notices.empty : notices.large(linesChanged, maxLines)}`;
}

function buildDeniedBody({ language = 'en' }) {
  return `${DENIED_MARKER}\n${(NOTICES[language] || NOTICES.en).denied}`;
}

async function runAction(command, args, env = process.env) {
  if (command === 'explainable') {
    return selectDiff(parseDiff(readFileSync(args['diff-file'], 'utf8'))).text !== '';
  }

  const event = readJsonFile(env.GITHUB_EVENT_PATH);
  const language = normalizeLanguage(env.INPUT_LANGUAGE || env.EXPLAINER_LANGUAGE);
  const token = env.GITHUB_TOKEN || env.INPUT_GITHUB_TOKEN || '';

  if (command === 'resolve') {
    const modeOverride = env.INPUT_MODE || 'auto';
    let client = null;
    if (token) {
      client = createGitHubClient({ token, apiUrl: env.GITHUB_API_URL });
    }

    const result = await resolveLifecycleContext({
      eventName: env.GITHUB_EVENT_NAME,
      event,
      client,
      env,
      modeOverride
    });

    const context = buildContextFile(result, env);
    const contextFile = args['context-file'] || env.PR_CONTEXT_FILE || '';
    writeJsonFile(contextFile, context);

    writeGithubOutputs(args.output || env.GITHUB_OUTPUT, {
      mode: result.mode,
      reason: result.reason || '',
      pr_number: context.prNumber,
      pr_title: context.prTitle,
      head_sha: context.headSha,
      base_ref: context.baseRef,
      commit_sha: context.commitSha,
      context_file: contextFile
    });

    console.log(`Lifecycle mode: ${result.mode}${result.reason ? ` (${result.reason})` : ''}`);
    return result;
  }

  const context = readJsonFile(args['context-file'] || env.PR_CONTEXT_FILE);
  const owner = context.repoOwner || String(env.GITHUB_REPOSITORY || '').split('/')[0];
  const repo = context.repoName || String(env.GITHUB_REPOSITORY || '').split('/')[1];
  const issueNumber = Number(context.prNumber || env.PR_NUMBER || 0);

  if (!token) {
    throw new Error('GITHUB_TOKEN is required for lifecycle comment operations.');
  }
  if (!owner || !repo || !Number.isInteger(issueNumber) || issueNumber <= 0) {
    throw new Error('A valid PR context is required for lifecycle comment operations.');
  }

  const client = createGitHubClient({ token, apiUrl: env.GITHUB_API_URL });

  if (command === 'comment') {
    const bodyPath = args['body-file'] || env.MARKDOWN_OUTPUT_FILE;
    if (!bodyPath || !existsSync(bodyPath)) {
      throw new Error(`Markdown comment file not found: ${bodyPath}`);
    }
    const runUrl = env.GITHUB_RUN_ID && `${env.GITHUB_SERVER_URL || 'https://github.com'}/${owner}/${repo}/actions/runs/${env.GITHUB_RUN_ID}`;
    const body = fillReportLink(readFileSync(bodyPath, 'utf8'), { url: [env.PAGES_DEPLOYMENT_URL, env.ARTIFACT_URL, runUrl].find(safeHttpsUrl), language }).trim();
    if (!body) throw new Error('Markdown comment file is empty.');
    const result = await postOrUpdateComment(client, {
      owner,
      repo,
      issueNumber,
      body
    });
    console.log(`PR comment ${result.action}: ${result.commentId}`);
    return result;
  }

  if (command === 'outdated') {
    const marked = await markCommentOutdated(client, {
      owner,
      repo,
      issueNumber,
      newHeadSha: context.headSha || env.GITHUB_SHA || '',
      language
    });
    return { marked };
  }

  if (command === 'skip') {
    const body = buildSkipBody({
      language,
      linesChanged: env.LINES_CHANGED || '0',
      maxLines: env.MAX_LINES || '15000',
      diffEmpty: env.DIFF_EMPTY === 'true'
    });
    return postOrUpdateComment(client, {
      owner,
      repo,
      issueNumber,
      body,
      marker: SKIP_MARKER
    });
  }

  if (command === 'denied') {
    return postOrUpdateComment(client, {
      owner,
      repo,
      issueNumber,
      body: buildDeniedBody({ language }),
      marker: DENIED_MARKER
    });
  }

  throw new Error(`Unknown action command: ${command}`);
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const command = args._[0];

  try {
    if (!command) {
      throw new Error('Usage: action.js <resolve|explainable|comment|outdated|skip|denied> [options]');
    }
    const result = await runAction(command, args, process.env);
    if (command === 'explainable') console.log(result);
  } catch (error) {
    console.error(error instanceof Error ? `Error: ${error.message}` : error);
    process.exitCode = 1;
  }
}

if (require.main === module) {
  main();
}

module.exports = {
  SKIP_MARKER,
  DENIED_MARKER,
  parseArgs,
  readJsonFile,
  writeJsonFile,
  writeGithubOutputs,
  buildContextFile,
  buildSkipBody,
  buildDeniedBody,
  runAction
};
