const { existsSync, readFileSync } = require('node:fs');

const MAX_BODY_CHARS = 8000;

function readJson(path) {
  if (!path || !existsSync(path)) return {};
  try {
    return JSON.parse(readFileSync(path, 'utf8'));
  } catch (error) {
    console.warn(`Could not read ${path}: ${error.message}`);
    return {};
  }
}

/**
 * Collects what is known about the pull request. The event payload wins, then
 * the context file written by the lifecycle step (comment events carry no head
 * SHA, so that file is what makes /explain work), then plain variables.
 */
function readPullRequest(env = process.env) {
  const event = readJson(env.GITHUB_EVENT_PATH);
  const saved = readJson(env.PR_CONTEXT_FILE);
  const pull = event.pull_request || {};
  const repository = event.repository || {};
  const [envOwner = '', envRepo = ''] = String(env.GITHUB_REPOSITORY || '').split('/');

  const body = event.pull_request ? pull.body : (saved.prBody ?? env.PR_BODY);
  return {
    prTitle: String(pull.title || saved.prTitle || env.PR_TITLE || 'Code changes'),
    prNumber: String(pull.number || saved.prNumber || env.PR_NUMBER || '0'),
    prBody: String(body || '').trim().slice(0, MAX_BODY_CHARS),
    commitSha: String((pull.head && pull.head.sha) || saved.commitSha || env.PR_HEAD_SHA || env.GITHUB_SHA || 'HEAD'),
    repoOwner: String((repository.owner && (repository.owner.login || repository.owner.name)) || saved.repoOwner || envOwner),
    repoName: String(repository.name || saved.repoName || envRepo),
    serverUrl: String(env.GITHUB_SERVER_URL || 'https://github.com').replace(/\/+$/, '')
  };
}

module.exports = { MAX_BODY_CHARS, readPullRequest };
