import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { buildScene } from '../src/scene.ts';
import { setAt } from '../src/edit.ts';
import { parseStatements } from '../src/parse.ts';
import { moveElements, resizeShape } from '../editor/src/ops.ts';

const shape = (src: string, id: string) => buildScene(src, null).shapes.find((s) => s.id === id)!;
const errors = (src: string) => buildScene(src, null).issues.filter((i) => i.level === 'error').map((i) => i.msg);

test('at x,below+N puts a box N points under everything written above it', () => {
  const src = 'a: node "A" at 40,40 144x64\nb: node "B" at 40,below+24';
  assert.equal(shape(src, 'b').y, 40 + 64 + 24);
  assert.equal(shape(src, 'b').x, 40);
  // a gap of nothing, and a negative one
  assert.equal(shape('a: node "A" at 40,40 144x64\nb: node "B" at 40,below', 'b').y, 104);
  assert.equal(shape('a: node "A" at 40,40 144x64\nb: node "B" at 40,below-8', 'b').y, 96);
  // a short box written after a tall one beside it: below is under the tall one, not the last line
  assert.equal(shape('tall: node "T" at 40,40 144x200\nshort: node "S" at 240,40 144x40\nc: node "C" at 40,below+24', 'c').y, 264);
});

test('an element can follow a named element\'s top or bottom, and only one written above it', () => {
  const src = 'fig: sheet at 40,40 400x200\na: node "A" at 64,fig.top+24\nb: node "B" at 264,fig.top+24\nc: node "C" at 40,fig.bottom+16';
  assert.equal(shape(src, 'a').y, 64);
  assert.equal(shape(src, 'b').y, 64);
  assert.equal(shape(src, 'c').y, 256);
  assert.match(errors('a: node "A" at 40,later.top+4\nlater: node "L" at 40,200')[0], /later is not an element written above this line/);
  assert.match(errors('a: node "A" at 40,below+4')[0], /nothing above it to follow/);
  assert.match(errors('u: node "U"\na: node "A" at 40,u.bottom+4')[0], /u has no position of its own/);
  assert.match(errors('a: node "A" at 40,below+x')[0], /after "at" write the position/);
});

test('a text placed under a paragraph starts lower when the paragraph grows, and stays on the 4pt grid', () => {
  const page = (words: string) => `intro: text "${words}" at 40,60 style=prose width=200\nnext: node "Next" at 40,below+16`;
  const short = shape(page('One short line.'), 'next').y, long = shape(page('One short line. '.repeat(12)), 'next').y;
  assert.ok(long > short + 40, `${short} then ${long}`);
  assert.equal(short % 4, 0); assert.equal(long % 4, 0);
  // a text's top sits the gap under the element above: its baseline is one type size lower
  const sc = buildScene('a: node "A" at 40,40 144x64\nt: text "Caption" at 40,below+12 style=figcaption', null);
  const t = sc.texts[0];
  assert.equal(t.ay, 104 + 12 + 10);
});

test('the editor keeps an anchored position anchored, and changes only its number', () => {
  const toks = parseStatements('b: node "B" at 40,below+24')[0].toks;
  assert.equal(setAt(toks.map((t) => ({ ...t })), 60, 140, 104).find((t) => /below/.test(t.v))?.v, '60,below+36');
  assert.equal(setAt(toks.map((t) => ({ ...t })), 40, 104, 104).find((t) => /below/.test(t.v))?.v, '40,below');
  assert.equal(setAt(toks.map((t) => ({ ...t })), 40, 96, 104).find((t) => /below/.test(t.v))?.v, '40,below-8');
  // with no base (a pasted copy, which lands elsewhere) it becomes a plain position
  assert.ok(setAt(toks.map((t) => ({ ...t })), 64, 152).some((t) => t.v === '64,152'));
});

test('dragging an anchored box changes its gap; dragging it with its anchor keeps the gap', () => {
  const src = 'fig: sheet at 40,40 400x200\na: node "A" at 64,fig.top+24';
  const sc = buildScene(src, null);
  assert.match(moveElements(src, sc, ['a'], 8, 12), /a: node "A" at 72,fig\.top\+36/);
  const both = moveElements(src, sc, ['fig', 'a'], 0, 40);
  assert.match(both, /fig: sheet at 40,80 400x200/);
  assert.match(both, /a: node "A" at 64,fig\.top\+24/);
  assert.equal(shape(both, 'a').y, 104);
});

test('a line between free points can follow an element\'s top or bottom too', () => {
  const sc = buildScene('fig: sheet at 40,100 400x200\n84,fig.bottom-24 -> 84,fig.top+24', null);
  assert.deepEqual(sc.conns[0].pts[0], { x: 84, y: 276 });
  assert.deepEqual(sc.conns[0].pts.at(-1), { x: 84, y: 124 });
  assert.match(sc.issues.map((i) => i.msg).join('\n') || 'none', /none/);
  assert.match(errors('84,nope.top+4 -> 84,40')[0], /nope in 84,nope\.top\+4 is not an element with a position/);
});

test('a line point can follow everything written above its line, and the editor keeps its anchor', () => {
  const src = 'a: node "A" at 40,40 144x64\nb: node "B" at 240,40 144x120\n40,below+10 -- 400,below+10 style=rule\nc: node "C" at 40,below+24';
  const sc = buildScene(src, null);
  assert.deepEqual(sc.conns[0].pts[0], { x: 40, y: 170 });
  // the line is not an element: what follows it is placed under the boxes
  assert.equal(sc.shapes.find((s) => s.id === 'c')!.y, 184);
  assert.match(moveElements(src, sc, [sc.conns[0].id], 0, 8), /40,below\+18 -- 400,below\+18/);
  assert.match(errors('40,below -- 80,below')[0], /nothing is written above this line/);
});

test('bottom= runs a sheet down to an element above it, and the sheet grows with its section', () => {
  const page = (words: string) => `s1: text "01" at 80,80 style=eyebrow\np1: text "${words}" at 80,below+12 style=prose width=300\nsheet: sheet at 40,s1.top-40 880xauto bottom=below+40\nnext: node "Next" at 80,below+64`;
  const short = buildScene(page('A line.'), null), long = buildScene(page('A line. '.repeat(40)), null);
  const sh = (sc: ReturnType<typeof buildScene>, id: string) => sc.shapes.find((s) => s.id === id)!;
  const p1 = short.texts.find((t) => t.id === 'p1')!;
  assert.equal(sh(short, 'sheet').y + sh(short, 'sheet').h, Math.ceil((p1.y + p1.h) / 4) * 4 + 40);
  assert.ok(sh(long, 'sheet').h > sh(short, 'sheet').h + 60);
  // what follows the sheet starts under it
  assert.equal(sh(long, 'next').y, sh(long, 'sheet').y + sh(long, 'sheet').h + 64);
  assert.deepEqual(short.issues.filter((i) => i.level !== 'hint'), []);
  assert.match(errors('a: sheet at 40,40 880xauto bottom=nope.bottom+4')[0], /nope is not an element written above/);
  assert.match(errors('a: node "A" at 40,40\nb: sheet at 40,200 880xauto bottom=a.bottom')[0], /not under the shape's top/);
});

test('the editor keeps a sheet following its last element when it is moved or resized', () => {
  const src = 'p: text "Words" at 80,80 style=prose width=200\nsheet: sheet at 40,40 880xauto bottom=below+40';
  const sc = buildScene(src, null);
  const sheet = sc.shapes.find((s) => s.id === 'sheet')!;
  // moved alone, it keeps its height: the number grows by the move
  assert.match(moveElements(src, sc, ['sheet'], 0, 20), /sheet: sheet at 40,60 880xauto bottom=below\+60/);
  // moved with what it follows, nothing about its bottom changes
  assert.match(moveElements(src, sc, ['sheet', 'p'], 0, 20), /bottom=below\+40/);
  // resized 16 taller: 16 more under the last element
  assert.match(resizeShape(src, sheet, { x: 40, y: 40, w: 880, h: sheet.h + 16 }), /sheet: sheet at 40,40 880xauto bottom=below\+56/);
});

test('the example page colours with the look\'s names only, so its dark version follows the dark theme', () => {
  const page = readFileSync(new URL('../examples/document/how-a-diagram-is-drawn.fdraw', import.meta.url), 'utf8');
  assert.deepEqual(page.match(/#[0-9a-f]{3,8}\b/gi) ?? [], []);
});
