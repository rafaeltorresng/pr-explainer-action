const { describe, expect, test } = require('bun:test');
const { readFileSync, readdirSync } = require('node:fs');
const { join } = require('node:path');
const { parseDiff, formatFile, normalizeCitation, resolveCitation } = require('../src/diff/parse-diff');

const FIXTURES = join(__dirname, '../fixtures/synthetic');
const PAGINATION = readFileSync(join(FIXTURES, '01-small-bugfix.patch'), 'utf8');

describe('unified diff parser', () => {
  test('numbers both sides of a replacement', () => {
    const [file] = parseDiff(PAGINATION);
    expect(file.path).toBe('src/pagination.ts');
    expect([file.additions, file.deletions]).toEqual([1, 1]);
    expect(file.hunks[0].lines.map((l) => [l.type, l.oldLine, l.newLine])).toEqual([
      ['ctx', 12, 12], ['del', 13, null], ['add', null, 13], ['ctx', 14, 14]
    ]);
  });

  test('reads every fixture, and counts match the raw markers', () => {
    for (const name of readdirSync(FIXTURES).filter((f) => f.endsWith('.patch'))) {
      const text = readFileSync(join(FIXTURES, name), 'utf8');
      const added = text.split('\n').filter((l) => l.startsWith('+') && !l.startsWith('+++ ')).length;
      const total = parseDiff(text).reduce((sum, f) => sum + f.additions, 0);
      expect(total).toBe(added);
    }
  });

  test('treats lines that look like headers as content inside a hunk', () => {
    const [file, second] = parseDiff([
      'diff --git a/q.sql b/q.sql', '--- a/q.sql', '+++ b/q.sql', '@@ -1,2 +1,2 @@',
      '--- a comment', '+++ counter', ' select 1',
      'diff --git a/z b/z', '--- a/z', '+++ b/z', '@@ -1 +1 @@', '-a', '+b'
    ].join('\n'));
    expect(file.path).toBe('q.sql');
    expect(file.hunks[0].lines.map((l) => l.text)).toEqual(['-- a comment', '++ counter', 'select 1']);
    expect(second.path).toBe('z');
  });

  test('handles added, deleted, renamed, binary, quoted, and spaced paths', () => {
    const files = parseDiff([
      'diff --git a/new.js b/new.js', 'new file mode 100644', '--- /dev/null', '+++ b/new.js', '@@ -0,0 +1 @@', '+x', '\\ No newline at end of file',
      'diff --git a/gone.js b/gone.js', 'deleted file mode 100644', '--- a/gone.js', '+++ /dev/null', '@@ -1 +0,0 @@', '-x',
      'diff --git a/old.js b/moved.js', 'similarity index 100%', 'rename from old.js', 'rename to moved.js',
      'diff --git a/logo.png b/logo.png', 'Binary files a/logo.png and b/logo.png differ',
      'diff --git "a/caf\\303\\251.js" "b/caf\\303\\251.js"', '--- "a/caf\\303\\251.js"', '+++ "b/caf\\303\\251.js"', '@@ -1 +1 @@', '-a', '+b',
      'diff --git a/my file.txt b/my file.txt', 'old mode 100644', 'new mode 100755'
    ].join('\n'));
    expect(files.map((f) => [f.path, f.status, f.binary])).toEqual([
      ['new.js', 'added', false], ['gone.js', 'deleted', false], ['moved.js', 'renamed', false],
      ['logo.png', 'modified', true], ['café.js', 'modified', false], ['my file.txt', 'modified', false]
    ]);
    expect(files[0].hunks[0].lines).toHaveLength(1);
  });

  test('formats a numbered diff the model can cite from', () => {
    const text = formatFile(parseDiff(PAGINATION)[0]);
    expect(text).toContain('=== src/pagination.ts (modified, +1 -1)');
    expect(text).toContain('-13|   const offset = page * limit;');
    expect(text).toContain('+13|   const offset = (safePage - 1) * limit;');
  });
});

describe('citations', () => {
  const files = parseDiff(PAGINATION);

  test('accepts objects and strings, and orders reversed ranges', () => {
    expect(normalizeCitation('src/a.ts:12-18')).toEqual({ path: 'src/a.ts', start: 12, end: 18, side: 'new' });
    expect(normalizeCitation('src/a.ts:L7')).toEqual({ path: 'src/a.ts', start: 7, end: 7, side: 'new' });
    expect(normalizeCitation({ path: './src/a.ts', start: 9, end: 4, side: 'old' })).toEqual({ path: 'src/a.ts', start: 4, end: 9, side: 'old' });
    for (const bad of [null, 'nope', 'src/a.ts', {}, { path: 'a' }, { path: 'a', start: 0 }, { start: 3 }]) {
      expect(normalizeCitation(bad)).toBeNull();
    }
  });

  test('returns real lines and keeps a replacement whole', () => {
    const hit = resolveCitation(files, { path: 'src/pagination.ts', start: 13 });
    expect(hit.lines.map((l) => l.type)).toEqual(['del', 'add']);
    expect([hit.start, hit.end]).toEqual([13, 13]);
    expect(resolveCitation(files, { path: 'b/src/pagination.ts', start: 13 }).path).toBe('src/pagination.ts');
  });

  test('refuses files and ranges the diff does not contain', () => {
    expect(resolveCitation(files, { path: 'src/pagination.ts', start: 400 })).toBeNull();
    expect(resolveCitation(files, { path: 'src/invented.ts', start: 13 })).toBeNull();
  });

  test('clips very long citations', () => {
    const long = parseDiff(`diff --git a/x b/x\n--- a/x\n+++ b/x\n@@ -0,0 +1,90 @@\n${Array.from({ length: 90 }, (_, i) => `+l${i}`).join('\n')}`);
    const hit = resolveCitation(long, { path: 'x', start: 1, end: 90 });
    expect(hit.clipped).toBe(true);
    expect([hit.lines.length, hit.end]).toEqual([40, 40]);
  });

  test('shows the cited lines first when a replacement is too long to fit', () => {
    const block = (sign) => Array.from({ length: 60 }, (_, i) => `${sign}l${i}`).join('\n');
    const rewritten = parseDiff(`diff --git a/x b/x\n--- a/x\n+++ b/x\n@@ -1,60 +1,60 @@\n${block('-')}\n${block('+')}`);
    const hit = resolveCitation(rewritten, { path: 'x', start: 1, end: 3 });
    expect(hit.lines.map((line) => [line.type, line.newLine])).toEqual([['add', 1], ['add', 2], ['add', 3]]);
    expect(hit.clipped).toBe(true);
  });

  test('refuses a short name that several files share', () => {
    const two = parseDiff(['a', 'b'].map((dir) => `diff --git a/${dir}/index.ts b/${dir}/index.ts\n--- a/${dir}/index.ts\n+++ b/${dir}/index.ts\n@@ -1 +1 @@\n-x\n+y`).join('\n'));
    expect(resolveCitation(two, 'index.ts:1')).toBeNull();
    expect(resolveCitation(two, 'a/index.ts:1').path).toBe('a/index.ts');
  });
});
