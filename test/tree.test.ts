// The tree of a folder's diagrams, from the boxes that open them (editor/src/tree.ts).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { linksOf, readLinks, rowsHere, treeOf, MAX_BYTES, MAX_FILES, MAX_ROWS, MAX_TOTAL, type Branch } from '../editor/src/tree.ts';

const box = (name: string, to: string) => `n${name.length}: node "${name}" at 0,0 opens="${to}"\n`;
const read = (files: Record<string, string>) => new Map(Object.entries(files).map(([p, t]) => [p, linksOf(p, t)]));
const lines = (tree: Branch[], pad = ''): string[] => tree.flatMap((b) => [`${pad}${b.name} (${b.path})`, ...lines(b.inside, pad + '  ')]);

test('each diagram is under the box that opens it, one that two boxes open is under both, the rest is not linked', () => {
  const { tree, loose, cut } = treeOf(read({
    'alone.fdraw': 'a: node "A" at 0,0\n', 'parts/run.fdraw': box('Fail', 'fail.fdraw'), 'parts/fail.fdraw': '',
    'top.fdraw': box('Run', './parts/run.fdraw') + box('Failures', './parts/fail.fdraw') + box('Gone one', './gone.fdraw') + box('Elsewhere here', '../out.fdraw'),
    'lost.fdraw': box('Only a missing file', './gone.fdraw'),
  }));
  assert.deepEqual(lines(tree), ['top (top.fdraw)', '  Run (parts/run.fdraw)', '    Fail (parts/fail.fdraw)', '  Failures (parts/fail.fdraw)']);
  assert.deepEqual(loose, ['alone.fdraw', 'lost.fdraw']);
  assert.equal(cut, false);
});

test('a box with no text goes by its file, and a text on two lines is one', () => {
  assert.deepEqual(linksOf('top.fdraw', 'a: node at 0,0 opens="./x.fdraw"\nb: node "Two\\nlines" at 0,0 opens="./y.fdraw"\n'), [{ to: 'x.fdraw', name: 'x' }, { to: 'y.fdraw', name: 'Two lines' }]);
});

test('diagrams that open each other end, and are still there when none is on top', () => {
  const { tree, loose } = treeOf(read({ 'a.fdraw': box('B', 'b.fdraw') + box('Itself', 'a.fdraw'), 'b.fdraw': box('A', 'a.fdraw') }));
  assert.deepEqual(lines(tree), ['a (a.fdraw)', '  B (b.fdraw)']);
  assert.deepEqual(loose, []);
  // the overview is on top of details that have a box back to it, whatever the names
  const back = treeOf(read({ 'details/a.fdraw': box('Back', '../overview.fdraw') + box('More', 'b.fdraw'), 'details/b.fdraw': '', 'overview.fdraw': box('A', './details/a.fdraw') }));
  assert.deepEqual(lines(back.tree), ['overview (overview.fdraw)', '  A (details/a.fdraw)', '    More (details/b.fdraw)']);
  // and a pair that leads to another pair comes before it
  const pairs = treeOf(read({ 'a.fdraw': box('B', 'b.fdraw'), 'b.fdraw': box('A', 'a.fdraw'), 'y.fdraw': box('Z', 'z.fdraw') + box('A', 'a.fdraw'), 'z.fdraw': box('Y', 'y.fdraw') }));
  assert.deepEqual(lines(pairs.tree), ['y (y.fdraw)', '  Z (z.fdraw)', '  A (a.fdraw)', '    B (b.fdraw)']);
});

test('files made to grow a tree without end stop at MAX_ROWS, and it says so', () => {
  const all = Array.from({ length: 14 }, (_, i) => `f${i}.fdraw`);
  const { tree, cut } = treeOf(read(Object.fromEntries(all.map((f) => [f, all.map((to) => box(to, to)).join('')]))));
  assert.equal(lines(tree).length, MAX_ROWS);
  assert.equal(cut, true);
});

test('the open diagram is marked where the way here went, also when it started below the top', () => {
  const { tree } = treeOf(read({ 'top.fdraw': box('One', 'one.fdraw') + box('Other', 'other.fdraw'), 'one.fdraw': box('X', 'x.fdraw'), 'other.fdraw': box('X', 'x.fdraw'), 'x.fdraw': '' }));
  const here = (...way: string[]) => [...rowsHere(tree, 'x.fdraw', way.length ? way.map((path) => ({ path, name: '' })) : undefined)].map((b) => b.way.map((c) => c.name).join('>'));
  assert.deepEqual(here('top.fdraw', 'other.fdraw', 'x.fdraw'), ['top>Other>X']);
  assert.deepEqual(here('one.fdraw', 'x.fdraw'), ['top>One>X']);
  assert.deepEqual(here(), ['top>One>X', 'top>Other>X']);
  assert.deepEqual(here('unlinked.fdraw', 'x.fdraw'), ['top>One>X', 'top>Other>X']);
});

test('a huge file, or a huge folder, is listed without being read', async () => {
  const text = box('In', 'in.fdraw'), was: string[] = [];
  const file = (p: string, size: number) => ({ size, text: async () => { was.push(p); return text; } }) as unknown as Blob;
  const read = (sizes: Record<string, number>) => readLinks(Object.keys(sizes), async (p) => (sizes[p]! < 0 ? null : file(p, sizes[p]!)));
  const links = await read({ 'top.fdraw': 100, 'huge.fdraw': MAX_BYTES + 1, 'gone.fdraw': -1, 'in.fdraw': 100 });
  assert.deepEqual([...links].map(([p, l]) => [p, l.length]), [['top.fdraw', 1], ['huge.fdraw', 0], ['in.fdraw', 1]]);
  assert.deepEqual(was, ['top.fdraw', 'in.fdraw']);
  was.length = 0;
  await read(Object.fromEntries(Array.from({ length: 30 }, (_, i) => [`${i}.fdraw`, MAX_BYTES])));
  assert.equal(was.length, MAX_TOTAL / MAX_BYTES);
  assert.equal((await read(Object.fromEntries(Array.from({ length: MAX_FILES + 9 }, (_, i) => [`${i}.fdraw`, 1])))).size, MAX_FILES);
});

test('hundreds of diagrams that all open each other take little work, the overview still on top', () => {
  const all = ['z-overview.fdraw', ...Array.from({ length: 400 }, (_, i) => `d/${i}.fdraw`)];
  let looked = 0; // counted, not timed: a busy computer makes any time limit fail now and then
  class Counted<K, V> extends Map<K, V> { override has(k: K) { looked++; return super.has(k); } }
  const { tree, cut } = treeOf(new Counted(all.map((p) => [p, all.map((to) => ({ to, name: to }))])));
  assert.equal(tree[0]!.path, 'z-overview.fdraw');
  assert.equal(cut, true);
  assert.ok(looked < 2e6, `${looked} lookups`); // counting what each one leads to takes over 60 million
});
