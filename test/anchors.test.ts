import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { buildScene } from '../src/scene.ts';
import { setAt } from '../src/edit.ts';
import { parseStatements } from '../src/parse.ts';
import { moveElements, resizeShape, align, deleteElements, reorder, reorderStep, reattach, duplicateElements, widenText, movePolyPoint } from '../editor/src/ops.ts';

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

const page = readFileSync(new URL('../examples/document/how-a-diagram-is-drawn.fdraw', import.meta.url), 'utf8');
// every element's place: a shape's box, a text's at, a line's points. An element with no name is numbered by its
// place in the file, so one taken out renumbers those after it: those are found by their text, or by their order
const places = (src: string) => {
  const sc = buildScene(src, null), seen = new Map<string, number>();
  const key = (id: string, what: string) => {
    if (!id.startsWith('_')) return id;
    const n = seen.get(what) ?? 0; seen.set(what, n + 1);
    return `${what}#${n}`;
  };
  return new Map<string, string>([
    ...sc.shapes.map((s) => [key(s.id, 'shape'), `${s.x},${s.y} ${s.w}x${s.h}`] as [string, string]),
    ...sc.texts.map((t) => [key(t.id, t.text), `${t.ax},${t.ay}`] as [string, string]),
    ...sc.conns.map((c) => [key(c.id, 'line'), c.pts.map((p) => `${p.x},${p.y}`).join(' ')] as [string, string]),
  ]);
};

test('an element placed from another\'s top is level with that top; only a bottom edge is moved to the grid', () => {
  const src = 'a: node "A" at 40,42 144x64\nb: node "B" at 240,a.top\nc: node "C" at 40,a.bottom';
  assert.equal(shape(src, 'b').y, 42);
  assert.equal(shape(src, 'c').y, 108);
  // the skill's list: a marker under the paragraph, and its text level with the marker's top
  const sc = buildScene('p: text "Intro" at 40,60 style=prose width=300\ndot: text "•" at 40,below+6 style=prose\nitem: text "First" at 56,dot.top style=prose', null);
  const dot = sc.texts.find((t) => t.id === 'dot')!, item = sc.texts.find((t) => t.id === 'item')!;
  assert.equal(item.y, dot.y);
});

test('moving the whole page moves every element by the same amount, the table rules too', () => {
  const sc = buildScene(page, null);
  const ids = [...sc.shapes, ...sc.texts, ...sc.conns].map((e) => e.id);
  const before = places(page), after = places(moveElements(page, sc, ids, 0, 4));
  for (const [id, p] of before) {
    const want = p.replace(/(-?[\d.]+),(-?[\d.]+)/g, (_, x, y) => `${x},${+y + 4}`);
    assert.equal(after.get(id), want, id);
  }
});

test('moving two elements where "below" finds another after the move lands each where it was dragged', () => {
  const src = 'a: node "A" at 40,40 144x64\nb: node "B" at 240,40 144x40\nc: node "C" at 40,below+16 144x40';
  const out = moveElements(src, buildScene(src, null), ['b', 'c'], 0, 60);
  assert.equal(shape(out, 'b').y, 100);
  assert.equal(shape(out, 'c').y, 180);
  // aligning a box with one placed from it moves each once
  const al = 'a: node "A" at 40,40 144x64\nb: node "B" at 240,a.top+100 144x40';
  const aligned = align(al, buildScene(al, null), ['a', 'b'], 'bottom');
  assert.equal(shape(aligned, 'a').y + 64, shape(aligned, 'b').y + 40);
});

test('deleting or reordering an element leaves what was placed from it where it was', () => {
  const sc = buildScene(page, null);
  const before = places(page);
  const check = (out: string, gone: string[] = []) => {
    // the icons are not loaded here, so the page's own icon errors are there before and after
    const errs = (src: string) => buildScene(src, null).issues.filter((i) => i.level === 'error' && !/no icon called/.test(i.msg)).map((i) => i.msg);
    assert.deepEqual(errs(out), errs(page));
    const after = places(out);
    for (const [id, p] of before) if (!gone.includes(id)) assert.equal(after.get(id), p, id);
  };
  check(deleteElements(page, sc, ['parts_text']), ['parts_text']);
  const band = sc.shapes.find((s) => s.id === 'drawing_svg_l2')!;
  check(reorder(page, sc, [band.id], 'back'));
  const cap = sc.texts.find((t) => t.style === 'figcaption')!;
  check(reorder(page, sc, [cap.id], 'front'));
  check(reorderStep(page, sc, [cap.id], 'forward'));
});

test('dragging the end of an anchored line keeps its anchor; a copy of a sheet keeps its height', () => {
  const src = 'a: node "A" at 40,40 144x64\nr: line 40,below+10 -- 400,below+10';
  const c = buildScene(src, null).conns[0];
  assert.match(reattach(src, c, 'b', '360,130'), /40,below\+10 -- 360,below\+26/);
  const sheet = 'a: node "A" at 80,80 144x64\ns: sheet at 40,40 400xauto bottom=below+40\nz: node "Z" at 40,600 100x40';
  const { src: out, ids } = duplicateElements(sheet, buildScene(sheet, null), ['s']);
  const copy = shape(out, ids[0]);
  assert.equal(copy.h, shape(sheet, 's').h);
  assert.doesNotMatch(out.split('\n').at(-1)!, /bottom=/);
});

test('widening an anchored paragraph keeps its whole number', () => {
  const src = 'a: node "A" at 40,40 144x64\np: text "Some words here" at 40,below+12 style=prose width=200';
  const t = buildScene(src, null).texts[0];
  assert.match(widenText(src, t, 'e', { x: t.x + 304, y: t.y }), /at 40,below\+12 /);
});

test('deleting one of several identical rules leaves the others where they were', () => {
  const src = ['a: text "Row 1" at 80,80 style=h4', '80,below+10 -- 960,below+10 style=rule', 'b: text "Row 2" at 80,below+22 style=h4',
    '80,below+10 -- 960,below+10 style=rule', 'c: text "Row 3" at 80,below+22 style=h4', '80,below+10 -- 960,below+10 style=rule'].join('\n');
  const sc = buildScene(src, null);
  const out = deleteElements(src, sc, [sc.conns[1].id]);
  const after = buildScene(out, null);
  assert.equal(after.conns.length, 2);
  assert.deepEqual(after.conns.map((c) => c.pts[0].y), [sc.conns[0].pts[0].y, sc.conns[2].pts[0].y]);
  // the rules are not written again
  assert.equal(out.split('\n').filter((l) => l === '80,below+10 -- 960,below+10 style=rule').length, 2);
  // on the example page, a rule of a Reference table
  const sc2 = buildScene(page, null), lines = page.split('\n');
  const n = lines.findIndex((l, i) => i > 200 && l.startsWith('80,below+10 -- 960,below+10')) + 1;
  const r = sc2.conns.find((c) => c.line === n)!;
  const before = places(page), kept = places(deleteElements(page, sc2, [r.id]));
  for (const [id, p] of before) if (!id.startsWith('line#')) assert.equal(kept.get(id), p, id);
});

test('Send to back on a page placed from the top down changes a few lines, not the page', () => {
  const sc = buildScene(page, null);
  const out = reorder(page, sc, ['drawing_svg_l2'], 'back');
  const a = page.split('\n'), b = out.split('\n');
  assert.equal(a.length, b.length);
  const changed = a.filter((l, i) => l !== b[i]).length;
  assert.ok(changed <= 4, `${changed} lines changed`);
  assert.deepEqual(places(out), places(page));
});

test('a statement written again on fewer lines does not hand its place to the next one', () => {
  const src = 'a: node "A" at 40,40 144x64\nb: node "B" at 240,below+20 144x40\n    fill=accent\nc: node "C" at 40,below+20 144x40\nd: node "D" at 240,below+20 144x40\n';
  const sc = buildScene(src, null);
  const out = moveElements(src, sc, ['b', 'c'], 0, 8);
  assert.equal(shape(out, 'b').y, shape(src, 'b').y + 8);
  assert.equal(shape(out, 'c').y, shape(src, 'c').y + 8);
  assert.equal(shape(out, 'd').y, shape(src, 'c').y + 8 + 40 + 20);
});

test('a text that loses what it followed keeps a baseline on a half point', () => {
  const sc = buildScene(page, null);
  const dot = sc.texts.find((t) => t.id === 'parts_dot1')!;
  const item = sc.texts.find((t) => t.line === dot.line + 1)!;
  const out = deleteElements(page, sc, ['parts_dot1']);
  const moved = buildScene(out, null).texts.find((t) => t.text === item.text)!;
  assert.equal(moved.ay, item.ay);
});

// a statement over two lines, written again on one by an edit, and texts without a name under it
const twoLines = 'intro: text "Intro" at 80,80 style=prose width=300\nbox: node "Box" at 80,below+20 144x64\n    fill=accent\ntext "Heading" at 80,below+20 style=h3\ntext "Para" at 80,below+12 style=prose width=300\n';
const textY = (src: string, words: string) => buildScene(src, null).texts.find((t) => t.text === words)!.ay;

test('after a statement is written on fewer lines, the texts without a name under it keep their own places', () => {
  const sc = buildScene(twoLines, null);
  const del = deleteElements(twoLines, sc, ['intro']);
  assert.equal(textY(del, 'Heading'), textY(twoLines, 'Heading'));
  assert.equal(textY(del, 'Para'), textY(twoLines, 'Para'));
  const heading = sc.texts.find((t) => t.text === 'Heading')!;
  const drag = moveElements(twoLines, sc, ['box', heading.id], 0, 8);
  assert.equal(textY(drag, 'Heading'), textY(twoLines, 'Heading') + 8);
  assert.equal(textY(drag, 'Para'), textY(twoLines, 'Para') + 8); // it follows the heading, as before
  // align, where the first move writes a statement on fewer lines before the second
  const al = 'a: node "A" at 240,40 144x64\n    fill=accent\nb: node "B" at 40,120 144x64\nc: node "C" at 120,220 144x64\nd: node "D" at 400,320 144x64\n';
  const aligned = align(al, buildScene(al, null), ['a', 'c'], 'hcenter');
  assert.equal(shape(aligned, 'a').x + 72, shape(aligned, 'c').x + 72);
  assert.equal(shape(aligned, 'd').x, 400);
});

test('one step forward or back on a page placed from the top down moves only past what it overlaps', () => {
  const sc = buildScene(page, null);
  const sheet = sc.shapes.find((s) => s.style === 'sheet')!;
  assert.equal(reorderStep(page, sc, [sheet.id], 'backward'), page);
  assert.equal(reorderStep(page, sc, [sheet.id], 'forward'), page);
});

test('dragging a box leaves the anchored free end of a line that was not carried', () => {
  const src = 'intro: text "Intro" at 80,80 style=prose width=300\nbox: node "Box" at 480,below+20 144x64\n80,intro.bottom+12 -> box.left@36';
  const out = moveElements(src, buildScene(src, null), ['box'], 40, 24);
  assert.match(out, /^80,intro\.bottom\+12 -> box\.left@/m);
});

test('dragging a corner of an anchored polygon keeps its anchor', () => {
  const src = 'a: node "A" at 40,40 144x64\ntri: polygon at 40,below+20 points=0,0;80,0;40,60';
  const s = buildScene(src, null).shapes.find((x) => x.id === 'tri')!;
  assert.match(movePolyPoint(src, s, 1, { x: s.poly![1].x + 20, y: s.poly![1].y }), /at 40,below\+20 /);
});

test('a section sheet takes the look\'s card colour, so a dark look of a team\'s own gives it its own', async () => {
  const { DEFAULT_LOOK } = await import('../src/defaultLook.ts');
  const { parseLook } = await import('../src/look.ts');
  const { renderSvg } = await import('../src/render.ts');
  const dark = parseLook(DEFAULT_LOOK.replace(/^color card .*$/m, 'color card #20242c'));
  const src = 'a: text "A" at 80,80 style=prose width=300\ns: sheet at 40,a.top-40 960xauto bottom=below+40';
  assert.match(renderSvg(buildScene(src, dark)), /#20242c/i);
});

test('an anchored number keeps half a point when a drag lands on one', () => {
  const src = 'a: node "A" at 80,40 144x64\nb: node "B" at 80,a.bottom+20.5 120x40';
  assert.match(moveElements(src, buildScene(src, null), ['b'], 0, 8), /at 80,a\.bottom\+28\.5 /);
});

test('below counts the caption under an icon; id.bottom is the icon\'s own box', async () => {
  const { captionFootprint } = await import('../src/scene.ts');
  const src = 'user: icon "Customer" at 80,40 icon=user sub="browser"\nfig: text "Fig. 1" at 80,below+20 style=caption\nlvl: text "x" at 240,user.bottom+4 style=caption';
  const sc = buildScene(src, null);
  const user = sc.shapes.find((s) => s.id === 'user')!, cap = captionFootprint(user)!;
  const fig = sc.texts.find((t) => t.id === 'fig')!, lvl = sc.texts.find((t) => t.id === 'lvl')!;
  assert.ok(cap.y + cap.h > user.y + user.h);
  assert.equal(fig.y, Math.ceil((cap.y + cap.h) / 4 - 1e-9) * 4 + 20);
  assert.equal(lvl.y, Math.ceil((user.y + user.h) / 4 - 1e-9) * 4 + 4);
});

test('bottom= on what takes its height from its contents is an error, and the editor does not keep it', () => {
  const card = 'a: node "A" at 40,40 160x60\ncard: node "Card" at 300,40 200xauto bottom=a.bottom+40\n  | "row"';
  assert.ok(errors(card).some((m) => /bottom=a\.bottom\+40 does nothing on card/.test(m)));
  assert.equal(shape(card, 'card').hBase, undefined);
  const table = 'a: node "A" at 40,40 160x60\ntbl: table "T" at 300,40 bottom=below+40\n  | "a" | "b"';
  assert.ok(errors(table).some((m) => /does nothing on tbl/.test(m)));
  const sheet = 'a: node "A" at 40,40 160x60\ns: sheet at 20,20 400xauto bottom=below+20';
  assert.deepEqual(errors(sheet), []);
});

test('below counts a turned shape by what it covers', () => {
  const src = 'a: node "A" at 80,40 200x40 rotate=90\nt: text "x" at 80,below+12 style=prose';
  const t = buildScene(src, null).texts.find((x) => x.id === 't')!;
  assert.equal(t.y, 160 + 12); // turned about its middle (180,60), the box runs from y=-40 to 160
});

test('clearing a text written over two lines, from the draft being typed, keeps what follows in its place', async () => {
  const { editText } = await import('../editor/src/ops.ts');
  const src = 't: text "Title" at 40,52 style=h1\np: text "Old paragraph"\n  at 80,below+12 style=prose width=680\nq: text "Next" at 80,below+12 style=prose width=680\n80,below+10 -- 960,below+10 style=rule\n';
  const sc = buildScene(src, null), p = sc.texts.find((x) => x.id === 'p')!;
  const draft = editText(src, { kind: 'text', el: p }, '');
  const out = deleteElements(src, buildScene(draft, null), ['p']);
  const q = (s: string) => buildScene(s, null).texts.find((x) => x.id === 'q')!;
  assert.equal(q(out).x, q(src).x);
  assert.equal(q(out).y, q(src).y);
});

test('check warns about a text over the labels a chart draws outside its plot box', async () => {
  const { check } = await import('../src/check.ts');
  const chart = 'c: chart "Runs" at 80,80 600x200 x=Mon,Tue,Wed xtitle="Day"\n  | bars "Runs" 3 5 4\n';
  const near = chart + 'text "Fig. 2 Runs per day" at 80,below+20 style=caption width=600';
  const clear = chart + 'text "Fig. 2 Runs per day" at 80,below+48 style=caption width=600';
  const msgs = (s: string) => check(buildScene(s, null)).map((i) => i.msg).filter((m) => /labels chart c/.test(m));
  assert.equal(msgs(near).length, 1);
  assert.deepEqual(msgs(clear), []);
});

test('a sheet (layer=page) is drawn under a zone inside it, though it is written after it', async () => {
  const { renderSvg } = await import('../src/render.ts');
  const src = 'p: text "01" at 80,80 style=eyebrow\nvpc: zone "VPC" at 80,below+28 480x200 fill=#222222\nsheet at 40,p.top-40 960xauto bottom=below+40 fill=#111111';
  const svg = renderSvg(buildScene(src, null));
  assert.ok(svg.indexOf('#111111') >= 0 && svg.indexOf('#111111') < svg.indexOf('#222222'));
});

test('check sees a chart\'s y title above its box when the chart has no title', async () => {
  const { check } = await import('../src/check.ts');
  const src = 'runs_text: text "Runs per day last week." at 80,40 style=prose width=680\nruns_chart: chart at 80,below+12 600x200 x=Mon,Tue,Wed ytitle="Runs"\n  | bars 3 5 4\n';
  assert.ok(check(buildScene(src, null)).some((i) => /runs_text overlaps the labels chart runs_chart/.test(i.msg)));
});

test('settling does not stop while later misses wait: an element nobody touched keeps its place', () => {
  const src = 'p: text "Intro" at 80,40 style=prose width=680\ntall: rect at 600,below+20 300x300\na: text "A" at 80.5,below-200 style=prose width=200\nc: rect at 80,below+20 800x40\n';
  const out = deleteElements(src, buildScene(src, null), ['tall']);
  assert.equal(shape(out, 'c').y, shape(src, 'c').y);
});

test('dragging a corner of a polygon with bottom= writes its height and drops bottom=', () => {
  const src = 'p: text "x" at 80,40 style=prose\nv: polygon at 80,below+20 200x100 points=0,0;200,0;100,100 bottom=below+140';
  const s = shape(src, 'v');
  const out = movePolyPoint(src, s, 2, { x: s.poly![2].x, y: s.poly![2].y - 40 });
  assert.doesNotMatch(out, /bottom=/);
  assert.equal(Math.round(shape(out, 'v').h), Math.round(s.h - 40));
});

test('resizing a box with rows and bottom= keeps a height, and Fit rows drops bottom=', async () => {
  const { setCardAuto } = await import('../editor/src/ops.ts');
  const src = 'a: node "A" at 80,40 280xauto\n  | "one"\n  | "two"\n  | "three"\nb: node "B" at 400,a.top 280x48 bottom=a.bottom\n  | "one row"\n';
  const b = shape(src, 'b');
  const out = resizeShape(src, b, { x: b.x, y: b.y, w: b.w + 40, h: b.h });
  assert.deepEqual(errors(out), []);
  assert.equal(shape(out, 'b').h, b.h);
  const fit = setCardAuto(src, b, true);
  assert.deepEqual(errors(fit), []);
  assert.doesNotMatch(fit, /bottom=/);
});

test('bring to front on a zone inside a section does not move it past the section\'s sheet', () => {
  const src = 'p: text "01" at 80,80 style=eyebrow\nvpc: zone "VPC" at 80,below+28 480x200\nsheet at 40,p.top-40 960xauto bottom=below+40\n';
  const sc = buildScene(src, null);
  assert.equal(reorder(src, sc, ['vpc'], 'front'), src);
  assert.equal(reorderStep(src, sc, ['vpc'], 'forward'), src);
});

test('on a page, a text on a filled box is judged against the box, not the section\'s sheet written after it', async () => {
  const { check } = await import('../src/check.ts');
  const { legible } = await import('../src/render.ts');
  const page = 'p: text "01" at 80,80 style=eyebrow\nchip: rect at 80,below+28 120x32 fill=accent stroke=none\nv: text "v2 API" at 96,chip.top+8 color=paper\ns: sheet at 40,p.top-40 960xauto bottom=below+40';
  assert.deepEqual(check(buildScene(page, null)).filter((i) => /same colou?r/.test(i.msg)).map((i) => i.msg), []);
  // and ink text on a dark box gets the same swap inside a section as outside one
  const dark = (sheet: string) => legible(buildScene('p: text "01" at 80,80 style=eyebrow\nbox: rect at 80,below+28 200x60 fill=ink\nt: text "on dark" at 96,box.top+20\n' + sheet, null)).texts.find((x) => x.id === 't')!.p.color;
  assert.equal(dark('s: sheet at 40,p.top-40 960xauto bottom=below+40'), dark(''));
});

test('clearing a two-line text that a line ends on, from the draft being typed, deletes that line and nothing else', async () => {
  const { editText } = await import('../editor/src/ops.ts');
  const src = 't: text "Title" at 40,52 style=h1\np: text "Note"\n  at 80,below+12 style=prose width=680\nq: node "Q" at 80,below+20\nq -> p\n';
  const p = buildScene(src, null).texts.find((x) => x.id === 'p')!;
  const draft = editText(src, { kind: 'text', el: p }, '');
  const out = deleteElements(src, buildScene(draft, null), ['p']);
  assert.match(out, /^q: node "Q"/m);
  assert.doesNotMatch(out, /q -> p/);
  assert.doesNotMatch(out, /"Note"/);
});
