/**
 * Unified diff parser and citation resolver.
 *
 * The report never shows code the model typed. The model points at a path and a
 * line range; this module looks that range up in the real patch and returns the
 * real lines, or says that the range does not exist.
 */

const MAX_CITED_LINES = 40;

function unquoteGitPath(raw) {
  const value = String(raw || '').replace(/\t.*$/, '').trim();
  if (!value.startsWith('"') || !value.endsWith('"')) return value;

  // Git quotes non-ASCII paths as C strings with octal byte escapes.
  const bytes = [];
  const body = value.slice(1, -1);
  const simple = { n: 10, t: 9, r: 13, '"': 34, '\\': 92 };
  for (let i = 0; i < body.length; i += 1) {
    if (body[i] !== '\\') {
      bytes.push(...Buffer.from(body[i], 'utf8'));
      continue;
    }
    const octal = body.slice(i + 1, i + 4);
    if (/^[0-7]{3}$/.test(octal)) {
      bytes.push(Number.parseInt(octal, 8));
      i += 3;
    } else {
      bytes.push(simple[body[i + 1]] ?? body.charCodeAt(i + 1));
      i += 1;
    }
  }
  return Buffer.from(bytes).toString('utf8');
}

function stripPrefix(path) {
  return path.replace(/^[ab]\//, '');
}

function pathsFromGitHeader(line) {
  const rest = line.slice('diff --git '.length);
  const quoted = rest.match(/^("(?:[^"\\]|\\.)*"|\S+) ("(?:[^"\\]|\\.)*"|\S+)$/);
  if (quoted) {
    return [stripPrefix(unquoteGitPath(quoted[1])), stripPrefix(unquoteGitPath(quoted[2]))];
  }
  // Paths with spaces are ambiguous here, but both halves are equal unless renamed.
  const half = (rest.length - 1) / 2;
  const left = rest.slice(0, half);
  const right = rest.slice(half + 1);
  return stripPrefix(left) === stripPrefix(right) ? [stripPrefix(left), stripPrefix(right)] : [rest, rest];
}

function parseDiff(diffText) {
  const files = [];
  let file = null;
  let hunk = null;
  let oldLine = 0;
  let newLine = 0;

  const lines = String(diffText || '').split('\n');
  if (lines[lines.length - 1] === '') lines.pop();

  for (const rawLine of lines) {
    const line = rawLine.endsWith('\r') ? rawLine.slice(0, -1) : rawLine;

    // Content lines always carry a one-character prefix, so these two markers
    // at column zero are unambiguous even inside a hunk.
    if (line.startsWith('diff --git ')) {
      const [oldPath, path] = pathsFromGitHeader(line);
      file = { path, oldPath, status: 'modified', binary: false, additions: 0, deletions: 0, hunks: [] };
      files.push(file);
      hunk = null;
      continue;
    }
    if (!file) continue;

    const header = line.match(/^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@ ?(.*)$/);
    if (header) {
      oldLine = Number(header[1]);
      newLine = Number(header[2]);
      hunk = { oldStart: oldLine, newStart: newLine, section: header[3].trim(), lines: [] };
      file.hunks.push(hunk);
      continue;
    }

    if (!hunk) {
      if (line.startsWith('new file mode')) file.status = 'added';
      else if (line.startsWith('deleted file mode')) file.status = 'deleted';
      else if (line.startsWith('rename from ')) {
        file.status = 'renamed';
        file.oldPath = unquoteGitPath(line.slice(12));
      } else if (line.startsWith('rename to ')) file.path = unquoteGitPath(line.slice(10));
      else if (line.startsWith('Binary files ') || line.startsWith('GIT binary patch')) file.binary = true;
      else if (line.startsWith('--- ')) {
        const value = unquoteGitPath(line.slice(4));
        if (value === '/dev/null') file.status = 'added';
        else file.oldPath = stripPrefix(value);
      } else if (line.startsWith('+++ ')) {
        const value = unquoteGitPath(line.slice(4));
        if (value === '/dev/null') file.status = 'deleted';
        else file.path = stripPrefix(value);
      }
      continue;
    }

    const marker = line[0];
    const text = line.slice(1);
    if (marker === '+') {
      hunk.lines.push({ type: 'add', oldLine: null, newLine, text });
      newLine += 1;
      file.additions += 1;
    } else if (marker === '-') {
      hunk.lines.push({ type: 'del', oldLine, newLine: null, text });
      oldLine += 1;
      file.deletions += 1;
    } else if (marker === ' ' || line === '') {
      hunk.lines.push({ type: 'ctx', oldLine, newLine, text });
      oldLine += 1;
      newLine += 1;
    }
    // "\ No newline at end of file" carries no line of its own.
  }

  return files;
}

/**
 * Renders one file with explicit line numbers. Models are unreliable at deriving
 * line numbers from hunk headers and reliable at copying ones they can see.
 */
function formatFile(file) {
  const renamed = file.status === 'renamed' ? `, from ${file.oldPath}` : '';
  const out = [`=== ${file.path} (${file.status}${renamed}, +${file.additions} -${file.deletions})`];
  if (file.binary) out.push('(binary file)');
  for (const hunk of file.hunks) {
    out.push(`@@ ${hunk.section}`.trimEnd());
    for (const line of hunk.lines) {
      const marker = line.type === 'add' ? '+' : line.type === 'del' ? '-' : ' ';
      out.push(`${marker}${line.type === 'del' ? line.oldLine : line.newLine}| ${line.text}`);
    }
  }
  return out.join('\n');
}

function toLineNumber(value) {
  const parsed = Number.parseInt(String(value ?? '').replace(/^L/i, ''), 10);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : null;
}

/** Accepts { path, start, end, side } or "path:12-18". */
function normalizeCitation(value) {
  if (typeof value === 'string') {
    const match = value.trim().match(/^(.+?):(-?)L?(\d+)(?:\s*[-–]\s*L?(\d+))?$/i);
    if (!match) return null;
    return normalizeCitation({
      path: match[1], start: match[3], end: match[4], side: match[2] ? 'old' : 'new'
    });
  }
  if (!value || typeof value !== 'object' || typeof value.path !== 'string') return null;

  const path = value.path.trim().replace(/^\.\//, '');
  const start = toLineNumber(value.start);
  if (!path || start === null) return null;
  const end = toLineNumber(value.end) ?? start;

  return {
    path,
    start: Math.min(start, end),
    end: Math.max(start, end),
    side: value.side === 'old' ? 'old' : 'new'
  };
}

/** Best matches first. A path can appear twice: in the diff and as a full context file. */
function findFiles(files, path) {
  const exact = files.filter((file) => file.path === path || file.oldPath === path);
  if (exact.length > 0) return exact;
  // "index.ts" alone is only an answer when a single file ends that way.
  const endings = files.filter((file) => file.path.endsWith(`/${path}`));
  return new Set(endings.map((file) => file.path)).size === 1 ? endings : [];
}

/**
 * Looks a citation up in the parsed diff. Returns the real lines, including the
 * removed lines a replacement sits on, or null when nothing in the diff matches.
 */
function resolveCitation(files, rawCitation) {
  const citation = normalizeCitation(rawCitation);
  if (!citation) return null;
  // A leading a/ or b/ can be a real directory, so it is dropped only as a fallback.
  const exact = findFiles(files, citation.path);
  const hits = (exact.length > 0 ? exact : findFiles(files, stripPrefix(citation.path)))
    .map((file) => resolveInFile(file, citation))
    .filter(Boolean);
  // A hunk may hold part of the range while the full file holds all of it.
  return hits.find((hit) => hit.start <= citation.start && hit.end >= citation.end) || hits[0] || null;
}

function resolveInFile(file, citation) {
  const key = citation.side === 'old' ? 'oldLine' : 'newLine';
  for (const hunk of file.hunks) {
    const hits = [];
    hunk.lines.forEach((line, index) => {
      if (line[key] !== null && line[key] >= citation.start && line[key] <= citation.end) hits.push(index);
    });
    if (hits.length === 0) continue;

    let from = hits[0];
    let to = Math.min(hits[hits.length - 1], from + MAX_CITED_LINES - 1);
    let clipped = to < hits[hits.length - 1];

    // Keep a replacement whole: "- old" without "+ new" (or the reverse) misleads.
    // When the other half does not fit, the cited lines come first.
    const pulls = (line) => line && line.type !== 'ctx' && line[key] === null;
    const reach = (index, step) => {
      let edge = index;
      if (hunk.lines[index].type !== 'ctx') while (pulls(hunk.lines[edge + step])) edge += step;
      return edge;
    };
    const first = reach(from, -1);
    if (to + 1 - first <= MAX_CITED_LINES) from = first;
    else clipped = true;
    const last = reach(to, 1);
    if (last + 1 - from <= MAX_CITED_LINES) to = last;
    else clipped = true;

    const lines = hunk.lines.slice(from, to + 1);
    const numbered = lines.map((line) => line[key]).filter((number) => number !== null);
    return {
      path: file.path,
      side: citation.side,
      inDiff: file.status !== 'context',
      start: numbered[0],
      end: numbered[numbered.length - 1],
      section: hunk.section,
      lines,
      clipped
    };
  }
  return null;
}

module.exports = {
  parseDiff,
  formatFile,
  normalizeCitation,
  resolveCitation
};
