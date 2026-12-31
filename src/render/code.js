/** Draws real diff lines: signs, line numbers, and what changed inside a line. */

const { createHash } = require('node:crypto');
const { escapeHtml } = require('../content/parser');

const HASH_COMMENTS = /\.(?:py|rb|sh|bash|zsh|ya?ml|toml|tf|r|pl|ex|exs|nix|conf|cfg|dockerfile|mk)$|(?:^|\/)(?:Dockerfile|Makefile)$/i;
const DASH_COMMENTS = /\.(?:sql|lua|hs|elm)$/i;
const NO_COMMENTS = /\.(?:md|mdx|txt|json|html?|xml|svg|csv|patch|diff)$/i;

/** Mutes comments and tints strings. Two tones are enough to read a hunk. */
function tokenPattern(path) {
  if (NO_COMMENTS.test(path)) return null;
  const comment = HASH_COMMENTS.test(path) ? '(?:^|\\s)#.*$' : DASH_COMMENTS.test(path) ? '--.*$' : '(?:^|\\s)\\/\\/.*$|\\/\\*.*?(?:\\*\\/|$)|^\\s*\\*(?:\\s.*|\\/)?$';
  return new RegExp(`(${comment})|("(?:[^"\\\\]|\\\\.)*"|'(?:[^'\\\\]|\\\\.)*'|\`(?:[^\`\\\\]|\\\\.)*\`)`, 'g');
}

const MAX_TOKENIZED_CHARS = 2000;

function tokenize(text, path) {
  const pattern = tokenPattern(path);
  // A very long line is minified or hostile. Either way colour adds nothing.
  if (!pattern || text.length > MAX_TOKENIZED_CHARS) return [{ kind: '', text }];
  const tokens = [];
  let last = 0;
  for (const match of text.matchAll(pattern)) {
    if (match.index > last) tokens.push({ kind: '', text: text.slice(last, match.index) });
    tokens.push({ kind: match[1] !== undefined ? 'c' : 'q', text: match[0] });
    last = match.index + match[0].length;
  }
  if (last < text.length) tokens.push({ kind: '', text: text.slice(last) });
  return tokens;
}

/** The changed middle of a replaced line, or null when the lines share too little. */
function changedRange(before, after) {
  const words = (text) => text.match(/\w+|\s+|[^\w\s]/g) || [];
  const a = words(before);
  const b = words(after);
  let head = 0;
  while (head < a.length && head < b.length && a[head] === b[head]) head += 1;
  let tail = 0;
  while (tail < a.length - head && tail < b.length - head && a[a.length - 1 - tail] === b[b.length - 1 - tail]) tail += 1;

  const size = (list) => list.join('').length;
  const start = size(a.slice(0, head));
  const end = size(a.slice(a.length - tail));
  const shared = before.slice(0, start).trim().length + (tail ? before.slice(-end).trim().length : 0);
  if (shared < Math.min(before.trim().length, after.trim().length) * 0.35) return null;
  return { before: [start, before.length - end], after: [start, after.length - end] };
}

function findIntraline(lines) {
  const ranges = new Map();
  for (let index = 0; index < lines.length; index += 1) {
    if (lines[index].type !== 'del') continue;
    let dels = index;
    while (lines[dels] && lines[dels].type === 'del') dels += 1;
    let adds = dels;
    while (lines[adds] && lines[adds].type === 'add') adds += 1;
    // Only equal-sized blocks pair up line by line without guessing.
    if (dels - index === adds - dels) {
      for (let offset = 0; offset < dels - index; offset += 1) {
        const range = changedRange(lines[index + offset].text, lines[dels + offset].text);
        if (!range) continue;
        ranges.set(lines[index + offset], range.before);
        ranges.set(lines[dels + offset], range.after);
      }
    }
    index = adds - 1;
  }
  return ranges;
}

function renderText(line, path, range) {
  let position = 0;
  const out = [];
  for (const token of tokenize(line.text, path)) {
    const cuts = [0, token.text.length];
    if (range) for (const edge of range) if (edge > position && edge < position + token.text.length) cuts.push(edge - position);
    cuts.sort((a, b) => a - b);
    for (let index = 0; index + 1 < cuts.length; index += 1) {
      const text = token.text.slice(cuts[index], cuts[index + 1]);
      if (!text) continue;
      const at = position + cuts[index];
      let html = escapeHtml(text);
      if (token.kind) html = `<span class="${token.kind}">${html}</span>`;
      if (range && at >= range[0] && at < range[1]) html = `<mark>${html}</mark>`;
      out.push(html);
    }
    position += token.text.length;
  }
  return out.join('').replace(/<\/mark><mark>/g, '') || ' ';
}

const SIGN = { add: '+', del: '−', ctx: ' ' };

function renderLines(lines, path, { isMuted = () => false } = {}) {
  const ranges = findIntraline(lines);
  // Shared indentation is dropped so narrow columns do not start half empty.
  const indents = lines.filter((line) => line.text.trim()).map((line) => line.text.match(/^ */)[0].length);
  const indent = indents.length > 0 ? Math.min(...indents) : 0;
  const width = String(Math.max(...lines.map((line) => line.newLine ?? line.oldLine))).length;

  return lines.map((original) => {
    const line = { ...original, text: original.text.slice(indent).replace(/\t/g, '  ') };
    const hasTabs = original.text.includes('\t');
    const found = hasTabs ? null : ranges.get(original);
    const range = found && [Math.max(0, found[0] - indent), found[1] - indent];
    const number = String(line.type === 'del' ? line.oldLine : line.newLine).padStart(width);
    return `<span class="l ${line.type}${isMuted(original) ? ' seen' : ''}"><span class="n" aria-hidden="true">${number}</span><span class="s">${SIGN[line.type]}</span><span class="t">${renderText(line, path, range)}</span></span>`;
  }).join('');
}

/** Points at the line on GitHub: inside the pull request when it is part of the diff. */
function lineUrl(pull, cite) {
  const { serverUrl, repoOwner, repoName, prNumber, commitSha } = pull;
  if (!repoOwner || !repoName) return null;
  const base = `${serverUrl}/${encodeURIComponent(repoOwner)}/${encodeURIComponent(repoName)}`;
  if (cite.inDiff && Number(prNumber) > 0) {
    const side = cite.side === 'old' ? 'L' : 'R';
    const range = cite.end > cite.start ? `${side}${cite.start}-${side}${cite.end}` : `${side}${cite.start}`;
    return `${base}/pull/${Number(prNumber)}/files#diff-${createHash('sha256').update(cite.path).digest('hex')}${range}`;
  }
  if (!/^[0-9a-f]{7,64}$/i.test(commitSha || '')) return null;
  const path = cite.path.split('/').map(encodeURIComponent).join('/');
  return `${base}/blob/${commitSha}/${path}#L${cite.start}${cite.end > cite.start ? `-L${cite.end}` : ''}`;
}

function rangeLabel({ start, end }) {
  return end > start ? `${start}–${end}` : String(start);
}

module.exports = { lineUrl, rangeLabel, renderLines };
