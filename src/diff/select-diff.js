/**
 * Decides what part of the diff is worth sending to the model.
 *
 * Lockfiles and generated output are named but not sent, and nothing is cut
 * silently: every file left out comes back with the reason, and the report
 * lists it.
 */

const { formatFile } = require('./parse-diff');

const MAX_DIFF_CHARS = 160000;

const GENERATED = [
  /(?:^|\/)(?:package-lock\.json|npm-shrinkwrap\.json|yarn\.lock|pnpm-lock\.yaml|bun\.lockb?|composer\.lock|Gemfile\.lock|Cargo\.lock|poetry\.lock|uv\.lock|Pipfile\.lock|go\.sum|flake\.lock|Podfile\.lock|mix\.lock|pubspec\.lock)$/,
  /\.min\.(?:js|css)$/,
  /\.(?:map|snap)$/,
  /(?:^|\/)(?:dist|vendor|node_modules|__generated__)\//,
  /\.(?:generated|pb|g)\.[a-z]+$/
];

// Narrower than the context rule on purpose: "design-tokens.css" is not a secret.
const SECRET = [
  /(?:^|\/)\.env(?!\.(?:example|sample|template|dist)$)(?:\.[^/]+)?$/i,
  /\.(?:pem|key|pfx|p12|jks|keystore)$/i,
  /(?:^|\/)id_(?:rsa|dsa|ecdsa|ed25519)$/i,
  /(?:^|\/)(?:\.netrc|\.npmrc|\.htpasswd|\.pypirc|kubeconfig)$/i,
  /(?:^|\/)(?:credentials|secrets?)(?:\.(?:json|ya?ml|toml|ini|txt))?$/i,
  /(?:^|\/)service[-_]?account[^/]*\.json$/i,
  /\.tfvars(?:\.json)?$/i
];

// When a diff does not fit, these give up their space first.
const SECONDARY = [
  /(?:^|\/)(?:tests?|__tests__|spec|fixtures|docs|examples)\//i,
  /[._-](?:test|spec)\.[^/]+$/i,
  /\.(?:md|mdx|txt|json|csv|patch|svg|html?)$/i
];
const isSecondary = (file) => file.status === 'deleted' || matches(SECONDARY, file.path);

const matches = (patterns, path) => patterns.some((pattern) => pattern.test(path));
const isGeneratedPath = (path) => matches(GENERATED, path);

function selectDiff(files, { maxChars = MAX_DIFF_CHARS } = {}) {
  const omitted = [];
  const parts = new Map();
  let used = 0;

  for (const file of [...files].sort((a, b) => isSecondary(a) - isSecondary(b))) {
    const secret = matches(SECRET, file.path) || matches(SECRET, file.oldPath || '');
    const reason = secret ? 'secret' : isGeneratedPath(file.path) ? 'generated' : null;
    if (reason) {
      omitted.push({ path: file.path, reason });
      continue;
    }

    const text = formatFile(file);
    if (used + text.length <= maxChars) {
      parts.set(file, text);
      used += text.length;
      continue;
    }

    // Keep whole hunks while they fit, so no replacement is cut in half.
    const hunks = [];
    for (const hunk of file.hunks) {
      const size = hunk.lines.reduce((sum, line) => sum + line.text.length + 9, 0);
      if (used + size > maxChars) break;
      hunks.push(hunk);
      used += size;
    }
    if (hunks.length > 0) parts.set(file, formatFile({ ...file, hunks }));
    omitted.push({ path: file.path, reason: hunks.length > 0 ? 'partial' : 'size' });
  }

  // The order of the diff is kept, whatever was chosen.
  return { text: files.filter((file) => parts.has(file)).map((file) => parts.get(file)).join('\n\n'), omitted };
}

module.exports = { isGeneratedPath, selectDiff };
