import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { imagesComment, imageUrl, MARKER } from '../tools/diagram-images.ts';

const base = { repo: 'acme/app', sha: 'a'.repeat(40) };
const head = { repo: 'acme/app', sha: 'b'.repeat(40) };
const A = `https://fastdraw.dev/gh/acme/app/${base.sha}/`;
const B = `https://fastdraw.dev/gh/acme/app/${head.sha}/`;

test('no comment when no diagram changed', () => {
  assert.equal(imagesComment([{ filename: 'src/a.ts', status: 'modified' }], base, head), '');
  assert.equal(imagesComment([], base, head), '');
});

test('a changed diagram is drawn at the base and head commits, each image opening the editor', () => {
  const c = imagesComment([{ filename: 'docs/arch.fdraw', status: 'modified' }, { filename: 'README.md', status: 'modified' }], base, head);
  assert.ok(c.startsWith(MARKER + '\n'));
  assert.match(c, /at aaaaaaa \(before\) and bbbbbbb \(after\)/);
  assert.match(c, /#### `docs\/arch\.fdraw`/);
  assert.ok(c.includes(`<a href="${A}docs/arch.fdraw?edit">`));
  assert.ok(c.includes(`srcset="${A}docs/arch.fdraw?theme=dark"`));
  assert.ok(c.includes(`src="${B}docs/arch.fdraw"`));
  assert.doesNotMatch(c, /README/);
  // one table row per diagram, so the two images sit side by side
  assert.equal(c.split('\n').filter((l) => l.startsWith('| <a')).length, 1);
});

test('a new file has no before, a deleted one no after, a renamed one both names', () => {
  const c = imagesComment([
    { filename: 'new.fdraw', status: 'added' },
    { filename: 'old.fdraw', status: 'removed' },
    { filename: 'b.fdraw', status: 'renamed', previous_filename: 'a.fdraw' },
    { filename: 'notes.md', status: 'renamed', previous_filename: 'was.fdraw' },
  ], base, head);
  assert.match(c, /\| \*new file\* \| <a href="[^"]+\/new\.fdraw\?edit">/);
  assert.match(c, new RegExp(`<a href="${A}old\\.fdraw\\?edit">.*\\| \\*deleted\\* \\|`));
  assert.match(c, /#### `a\.fdraw` → `b\.fdraw`/);
  assert.ok(c.includes(`src="${A}a.fdraw"`) && c.includes(`src="${B}b.fdraw"`));
  // a diagram renamed to something else is shown as gone
  assert.match(c, /#### `was\.fdraw`\n\n\| Before \| After \|\n\|---\|---\|\n\| <a[^\n]*\| \*deleted\* \|/);
});

test('a fork pull request draws the after images from the fork', () => {
  const c = imagesComment([{ filename: 'x.fdraw', status: 'modified' }], base, { repo: 'someone/app', sha: head.sha });
  assert.ok(c.includes(`src="${A}x.fdraw"`) && c.includes(`src="https://fastdraw.dev/gh/someone/app/${head.sha}/x.fdraw"`));
});

test('odd file names stay inside their table cell and code span', () => {
  assert.equal(imageUrl(head, 'my docs/a#b?.fdraw'), `${B}my%20docs/a%23b%3F.fdraw`);
  const c = imagesComment([{ filename: 'x|y`z"<.fdraw', status: 'modified' }], base, head);
  assert.match(c, /#### `` x\|y`z"<\.fdraw ``/);
  assert.ok(c.includes('alt="x&#124;y`z&quot;&lt;.fdraw before"'));
  const row = c.split('\n').find((l) => l.startsWith('| <a'))!;
  assert.equal(row.split('|').length, 4, row);
});

test('past twenty diagrams, the rest are counted', () => {
  const files = Array.from({ length: 23 }, (_, i) => ({ filename: `d${i}.fdraw`, status: 'modified' }));
  const c = imagesComment(files, base, head);
  assert.equal(c.split('\n').filter((l) => l.startsWith('#### ')).length, 20);
  assert.match(c, /3 more diagrams are not shown\./);
});

test('the command reads the files list and the commits from the environment', () => {
  const dir = mkdtempSync(join(tmpdir(), 'fd-images-'));
  const list = join(dir, 'files.ndjson');
  writeFileSync(list, JSON.stringify({ filename: 'x.fdraw', status: 'modified' }) + '\n');
  const out = execFileSync(process.execPath, [new URL('../tools/diagram-images.ts', import.meta.url).pathname, list], {
    env: { ...process.env, BASE_REPO: base.repo, BASE_SHA: base.sha, HEAD_REPO: head.repo, HEAD_SHA: head.sha },
    encoding: 'utf8',
  });
  assert.equal(out, imagesComment([{ filename: 'x.fdraw', status: 'modified' }], base, head));
});
