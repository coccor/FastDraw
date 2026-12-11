// Editor operations: each takes the current source text and scene and returns new source text.
import { parseStatements } from '../../src/parse.ts';
import type { Tok } from '../../src/parse.ts';
import type { Scene, Shape, TextEl, Conn, End, Box, Pt } from '../../src/scene.ts';
import { turnOf, turnPt, buildScene } from '../../src/scene.ts';
import { patchSource, appendStatements, setAt, setSize, withAnchorNumber, setText, setProp, setKind, setEnd, fmtStmt, freshId, moveStatement, moveStatementsPast, setRows as editRows } from '../../src/edit.ts';
import type { Patch, RowSpec } from '../../src/edit.ts';

export type El = { kind: 'shape'; el: Shape } | { kind: 'text'; el: TextEl } | { kind: 'conn'; el: Conn };

export function find(sc: Scene, id: string): El | undefined {
  const s = sc.shapes.find((x) => x.id === id); if (s) return { kind: 'shape', el: s };
  const t = sc.texts.find((x) => x.id === id); if (t) return { kind: 'text', el: t };
  const c = sc.conns.find((x) => x.id === id); if (c) return { kind: 'conn', el: c };
}

export function boxOf(e: El): Box {
  if (e.kind !== 'conn') return e.el;
  const xs = e.el.pts.map((p) => p.x), ys = e.el.pts.map((p) => p.y);
  const x = Math.min(...xs), y = Math.min(...ys);
  return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y };
}

// An element as an upright box and a turn (rotate=, degrees clockwise) about that box's middle: how the editor draws
// its outline and handles. A turned text turns about its "at" point, which is the same as its upright box moved to
// where that turn takes the box's middle, then turned about the middle.
export function frameOf(e: El): { b: Box; t: number } {
  if (e.kind === 'shape') return { b: e.el, t: turnOf(e.el.p) };
  if (e.kind === 'text' && e.el.frame) {
    const f = e.el.frame, t = turnOf(e.el.p), m = turnPt({ x: f.x + f.w / 2, y: f.y + f.h / 2 }, { x: e.el.ax, y: e.el.ay }, t);
    return { b: { x: m.x - f.w / 2, y: m.y - f.h / 2, w: f.w, h: f.h }, t };
  }
  return { b: boxOf(e), t: 0 };
}
// A canvas point as a turned shape sees it: turned back about the shape's middle, so its upright box holds it.
export function toLocal(s: Box & { p: Shape['p'] }, p: Pt): Pt {
  const t = turnOf(s.p);
  return t ? turnPt(p, { x: s.x + s.w / 2, y: s.y + s.h / 2 }, -t) : p;
}
// The SVG transform that turns an upright box by t degrees about its middle.
export const turnAttr = (b: Box, t: number) => (t ? `rotate(${t} ${b.x + b.w / 2} ${b.y + b.h / 2})` : undefined);

// Turn shapes and free texts to `deg` degrees clockwise (rotate=; 0 drops it). Each turns about its own middle: a
// text's "at" point moves so the text stays where it is. Lines are left alone.
export function rotateElements(src: string, sc: Scene, ids: string[], deg: number): string {
  let d = Math.round(deg * 10) / 10 % 360;
  if (d > 180) d -= 360; else if (d <= -180) d += 360;
  const patches = new Map<number, Patch>();
  for (const id of ids) {
    const e = find(sc, id);
    if (!e || e.kind === 'conn') continue;
    const own = sc.look.styles.get(e.el.style)?.props.rotate, v = d === 0 && !own ? null : String(d);
    if (e.kind === 'shape') { patches.set(e.el.line, (t) => setProp(t, 'rotate', v)); continue; }
    const { b, t: t0 } = frameOf(e), mid = { x: b.x + b.w / 2, y: b.y + b.h / 2 };
    const at = turnPt({ x: e.el.ax, y: e.el.ay }, mid, d - t0);
    patches.set(e.el.line, (t) => setProp(setAt(t, Math.round(at.x), Math.round(at.y), e.el.yBase), 'rotate', v));
  }
  return patchSource(src, patches);
}

export function unionBox(boxes: Box[]): Box {
  const x = Math.min(...boxes.map((b) => b.x)), y = Math.min(...boxes.map((b) => b.y));
  return { x, y, w: Math.max(...boxes.map((b) => b.x + b.w)) - x, h: Math.max(...boxes.map((b) => b.y + b.h)) - y };
}

export function stmtToks(src: string, line: number): Tok[] | undefined {
  return parseStatements(src).find((s) => s.line === line)?.toks;
}

// The text a person typed for this element, exactly as written in the file.
export function rawText(src: string, e: El): string {
  const toks = stmtToks(src, e.el.line) ?? [];
  const rows = toks.findIndex((t) => t.t === 'word' && (t.v === '|' || t.v === '|='));
  return toks.find((t, i) => t.t === 'str' && (rows < 0 || i < rows))?.v ?? '';
}

const fmtEnd = (e: End, v: number) => `${e.id}${e.row ? '.' + e.row : ''}${e.side ? '.' + e.side : ''}@${Math.round(v)}`;
const shiftPts = (v: string, dx: number, dy: number) =>
  v.split(';').map((p) => { const [x, y] = p.split(',').map(Number); return `${Math.round(x + dx)},${Math.round(y + dy)}`; }).join(';');

// Shapes that ride along with a moved shape: narrow things (activation bars) sitting on a line
// that hangs from it.
function riders(sc: Scene, moved: Set<string>): string[] {
  const out: string[] = [];
  for (const c of sc.conns) {
    const owner = c.a.kind === 'shape' && c.b.kind === 'rel' ? c.a.id : c.b.kind === 'shape' && c.a.kind === 'rel' ? c.b.id : undefined;
    if (!owner || !moved.has(owner)) continue;
    const [p, q] = [c.pts[0], c.pts[c.pts.length - 1]];
    for (const s of sc.shapes) {
      if (moved.has(s.id) || Math.min(s.w, s.h) > 12) continue;
      const mx = s.x + s.w / 2, my = s.y + s.h / 2;
      const onV = p.x === q.x && Math.abs(mx - p.x) <= 2 && my >= Math.min(p.y, q.y) && my <= Math.max(p.y, q.y);
      const onH = p.y === q.y && Math.abs(my - p.y) <= 2 && mx >= Math.min(p.x, q.x) && mx <= Math.max(p.x, q.x);
      if (onV || onH) out.push(s.id);
    }
  }
  return out;
}

const bottomProp = (t: Tok[]) => t.find((k) => k.t === 'prop' && k.k === 'bottom')?.v;

// A free point written at x,y: an anchored one (84,fig.top+24, 84,below+10) keeps its anchor and changes its number.
// shift: how far its anchor moved with it, so a line carried along with its anchor keeps its gap
function pointText(e: End, x: number, y: number, shift = 0): string {
  if (!e.yAnchor?.ref) return `${Math.round(x)},${Math.round(y)}`;
  const ref = e.yAnchor.below ? 'below' : `${e.yAnchor.id}.${e.yAnchor.edge}`;
  return `${r2(x)},${withAnchorNumber(ref, y - (e.pt.y - e.yAnchor.n + shift))}`;
}

// Where an element is: a shape's box, a text's at and box, and a line's anchored points.
type Place = { x: number; y: number; w: number; h: number; a?: Pt; b?: Pt };
const placeOf = (e: El): Place => e.kind === 'shape' ? { x: e.el.x, y: e.el.y, w: e.el.w, h: e.el.h }
  : e.kind === 'text' ? { x: e.el.ax, y: e.el.ay, w: e.el.w, h: e.el.h }
  : { x: 0, y: 0, w: 0, h: 0, ...(e.el.a.yAnchor ? { a: e.el.a.pt } : {}), ...(e.el.b.yAnchor ? { b: e.el.b.pt } : {}) };
const elsOf = (sc: Scene): El[] => [...sc.shapes.map((el) => ({ kind: 'shape' as const, el })), ...sc.texts.map((el) => ({ kind: 'text' as const, el })),
  ...sc.conns.map((el) => ({ kind: 'conn' as const, el }))];
// a source with a position placed from what is above (at 80,below+24, bottom=below+40, a point 84,fig.top+8), which an
// edit may need to settle; a line's end on a side (a.bottom -> b.top) is not one
const anchored = (src: string) => /,(?:below|[A-Za-z_][\w-]*\.(?:top|bottom))\b|\bbottom=/.test(src);
// within half a point: a text's baseline can fall on one (prose is 12.5pt), and written down it is that close
const near = (a: number, b: number) => Math.abs(a - b) < 0.01;
const r2 = (v: number) => String(Math.round(v * 100) / 100);
// at x,y written as plain numbers, to two decimals, so a text whose baseline is on a half point lands on it
function plainAt(t: Tok[], x: number, y: number): Tok[] {
  const out = setAt(t, x, y), i = out.findIndex((k) => k.t === 'word' && k.v === 'at');
  if (i >= 0 && out[i + 1]) out[i + 1] = { t: 'word', v: `${r2(x)},${r2(y)}` };
  return out;
}

// Each statement's place among the statements, by its first line. Writing a statement again can change how many
// lines it takes, and with them the lines (and so the ids) of the elements without a name after it; its place does
// not change.
const placesOf = (src: string) => new Map(parseStatements(src).sort((a, b) => a.line - b.line).map((st, i) => [st.line, i]));

// After an edit, a position placed from what is above can land somewhere else: what it followed was deleted, moved
// past it in the file, or moved with it while "below" now finds another element. `want` says where elements must be,
// by their statement's place (see placesOf; no statement is added or taken out here). One that missed gets
// its number written again against what it follows now, or plain numbers when it follows nothing, but only once what
// it follows is in place: those after it that only followed it land by themselves when the scene is built again. It
// stops when a pass changes nothing; after 60 passes what still misses is written as plain numbers, which land.
type Dep = { below: boolean; ref?: string };
function depsOf(toks: Tok[], e: El): Dep[] {
  if (e.kind === 'conn') return [e.el.a, e.el.b].flatMap((p) => (p.yAnchor?.ref ? [{ below: p.yAnchor.below, ref: p.yAnchor.ref }] : []));
  const out: Dep[] = [];
  if (e.el.yBase !== undefined) out.push({ below: toks.some((k) => k.t === 'word' && /^-?[\d.]+,below\b/.test(k.v)), ref: e.el.yRef });
  if (e.kind === 'shape' && e.el.hBase !== undefined) out.push({ below: /^below\b/.test(bottomProp(toks) ?? ''), ref: e.el.hRef });
  return out;
}
function settle(src: string, sc: Scene, want: Map<number, Place>): string {
  if (!want.size) return src;
  let stuck = false;
  for (let pass = 0; pass < 64; pass++) {
    const now = buildScene(src, null, '', sc.look), plain = pass >= 60 || stuck, at = placesOf(src);
    const toksAt = new Map(parseStatements(src).map((st) => [st.line, st.toks]));
    const lineOf = new Map<string, number>([...now.shapes, ...now.texts].map((e) => [e.id, e.line]));
    const patches = new Map<number, Patch>();
    let firstMiss = Infinity;
    for (const e of elsOf(now).sort((a, b) => a.el.line - b.el.line)) {
      const w = want.get(at.get(e.el.line) ?? -1);
      if (!w) continue;
      const toks = toksAt.get(e.el.line) ?? [];
      // what it follows is in place: nothing above it missed (for below), or the element it follows is above the first miss
      const ready = () => plain || depsOf(toks, e).every((d) => d.below ? firstMiss === Infinity : (lineOf.get(d.ref ?? '') ?? Infinity) < firstMiss);
      if (e.kind === 'conn') {
        const edits: ((t: Tok[]) => Tok[])[] = [];
        for (const which of ['a', 'b'] as const) {
          const end = e.el[which], p = w[which];
          if (!p || !end.yAnchor || (near(end.pt.x, p.x) && near(end.pt.y, p.y))) continue;
          edits.push((t) => setEnd(t, which, plain || !end.yAnchor?.ref ? `${r2(p.x)},${r2(p.y)}` : pointText(end, p.x, p.y)));
        }
        if (edits.length && ready()) patches.set(e.el.line, (t) => edits.reduce((acc, f) => f(acc), t));
        continue;
      }
      const pos = e.kind === 'shape' ? { x: e.el.x, y: e.el.y } : { x: e.el.ax, y: e.el.ay };
      const s = e.kind === 'shape' ? e.el : undefined;
      const moved = !near(pos.x, w.x) || !near(pos.y, w.y);
      const grown = !!s && bottomProp(toks) !== undefined && !near(s.h, w.h);
      if (!moved && !grown) continue;
      const go = ready();
      firstMiss = Math.min(firstMiss, e.el.line);
      if (!go) continue;
      patches.set(e.el.line, (t) => {
        let out = !moved ? t : plain || e.el.yBase === undefined ? plainAt(t, w.x, w.y) : setAt(t, w.x, w.y, e.el.yBase);
        const b = bottomProp(out);
        if (s && b !== undefined) {
          out = s.hBase !== undefined && !plain ? setProp(out, 'bottom', withAnchorNumber(b, w.y + w.h - s.hBase))
            : setSize(setProp(out, 'bottom', null), w.w, w.h);
        }
        return out;
      });
    }
    if (!patches.size) return src;
    const next = patchSource(src, patches);
    // nothing changed while later misses waited for this one: write those as plain numbers, which land
    if (next === src) { if (plain || firstMiss === Infinity) return src; stuck = true; continue; }
    src = next;
  }
  return src;
}

// For an edit that takes statements out or moves them whole: each statement of `before` that is still there, and its
// line in `after`. The statements before and after the change match as they stand; in between, the longest run that
// keeps its order, then the rest by their text in order. Two statements with the same text (a table's rules) are told
// apart by where they are, not by their text.
function statementLines(before: string, after: string): Map<number, number> {
  const chunks = (src: string) => {
    const lines = src.split('\n');
    return parseStatements(src).sort((x, y) => x.line - y.line).map((st) => ({ line: st.line, text: lines.slice(st.line - 1, st.end).join('\n') }));
  };
  const a = chunks(before), b = chunks(after), out = new Map<number, number>();
  let p = 0, q = 0;
  while (p < a.length && p < b.length && a[p].text === b[p].text) { out.set(a[p].line, b[p].line); p++; }
  while (q < a.length - p && q < b.length - p && a[a.length - 1 - q].text === b[b.length - 1 - q].text) { out.set(a[a.length - 1 - q].line, b[b.length - 1 - q].line); q++; }
  // past a few million cells (an edit over thousands of statements) the run is left out, and the text matches alone
  const A = a.slice(p, a.length - q), B = b.slice(p, b.length - q);
  const n = A.length * B.length > 4e6 ? 0 : A.length, m = n ? B.length : 0;
  const run = new Uint32Array((n + 1) * (m + 1)), at = (i: number, j: number) => i * (m + 1) + j;
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) {
    run[at(i, j)] = A[i].text === B[j].text ? run[at(i + 1, j + 1)] + 1 : Math.max(run[at(i + 1, j)], run[at(i, j + 1)]);
  }
  const usedA = new Set<number>(), usedB = new Set<number>();
  for (let i = 0, j = 0; i < n && j < m;) {
    if (A[i].text === B[j].text) { out.set(A[i].line, B[j].line); usedA.add(i); usedB.add(j); i++; j++; }
    else if (run[at(i + 1, j)] >= run[at(i, j + 1)]) i++;
    else j++;
  }
  for (let j = 0; j < B.length; j++) {
    if (usedB.has(j)) continue;
    const i = A.findIndex((x, k) => !usedA.has(k) && x.text === B[j].text);
    if (i >= 0) { out.set(A[i].line, B[j].line); usedA.add(i); }
  }
  return out;
}
// Everything keeps its place, for an edit that takes statements out or moves them. The places are read from a scene of
// `before` itself: the caller's can be a draft's (text being typed), whose statements sit on other lines.
function keepAll(before: string, sc: Scene, after: string): string {
  if (!anchored(after)) return after;
  const lines = statementLines(before, after), at = placesOf(after), was = buildScene(before, null, '', sc.look);
  const want = new Map<number, Place>();
  for (const e of elsOf(was)) {
    const i = at.get(lines.get(e.el.line) ?? -1);
    if (i !== undefined) want.set(i, placeOf(e));
  }
  return settle(after, sc, want);
}

export function moveElements(src: string, sc: Scene, ids: string[], dx: number, dy: number): string {
  if (!dx && !dy) return src;
  const moved = new Set(ids);
  for (const r of riders(sc, moved)) moved.add(r);
  const patches = new Map<number, Patch>();
  // an anchored element whose anchor moves too keeps its number: the base it counts from moves with the anchor
  const base = (e: { yBase?: number; yRef?: string }) => e.yBase === undefined ? undefined : e.yBase + (e.yRef && moved.has(e.yRef) ? dy : 0);
  for (const s of sc.shapes) if (moved.has(s.id)) patches.set(s.line, (t) => {
    // a legend with no size spans the canvas less its offset on both sides, so moving it sideways
    // would change its width: write down the width it has now, and it keeps it wherever it goes
    const freeze = s.shape === 'legend' && dx !== 0 && !t.some((k) => k.t === 'word' && /^\d+(\.\d+)?x(\d+(\.\d+)?|auto)$/.test(k.v));
    let at = setAt(t, s.x + dx, s.y + dy, base(s));
    // bottom= (a sheet down to an element): moved without what it follows, it keeps its height
    const b = s.hBase !== undefined && !(s.hRef && moved.has(s.hRef)) ? bottomProp(t) : undefined;
    if (b !== undefined) at = setProp(at, 'bottom', withAnchorNumber(b, s.y + dy + s.h - s.hBase!));
    return freeze ? setSize(at, s.w, s.h) : at;
  });
  for (const t of sc.texts) if (moved.has(t.id)) patches.set(t.line, (k) => setAt(k, t.ax + dx, t.ay + dy, base(t)));
  const connById = new Map(sc.conns.map((c) => [c.id, c]));
  const owner = (e: End): string | undefined => {
    if (e.kind === 'shape') return e.id;
    if (e.kind === 'conn') { const l = connById.get(e.id!); return l ? owner(l.a.kind === 'rel' ? l.b : l.a) : undefined; }
  };
  const carriedIds = new Set<string>();
  for (const c of sc.conns) {
    const ends = [c.a, c.b].filter((e) => e.kind !== 'rel');
    const carried = moved.has(c.id) || (ends.length > 0 && ends.every((e) => { const o = owner(e); return o !== undefined && moved.has(o); }));
    const edits: ((t: Tok[]) => Tok[])[] = [];
    (['a', 'b'] as const).forEach((w) => {
      const e = c[w];
      if (e.kind === 'shape' && moved.has(e.id!) && e.v !== undefined && e.v > 1) {
        const d = e.side === 'left' || e.side === 'right' ? dy : dx;
        if (d) edits.push((t) => setEnd(t, w, fmtEnd(e, e.v! + d)));
      } else if (carried && e.kind === 'point') edits.push((t) => setEnd(t, w, pointText(e, e.pt.x + dx, e.pt.y + dy, e.yAnchor?.ref && moved.has(e.yAnchor.ref) ? dy : 0)));
      else if (carried && e.kind === 'conn' && e.v !== undefined && e.v > 1) {
        const l = connById.get(e.id!);
        if (l) { const vert = l.pts[0].x === l.pts[l.pts.length - 1].x; const d = vert ? dy : dx; if (d) edits.push((t) => setEnd(t, w, `${e.id}@${Math.round(e.v! + d)}`)); }
      }
    });
    if (carried) carriedIds.add(c.id);
    if (carried && c.p.via) edits.push((t) => setProp(t, 'via', shiftPts(c.p.via, dx, dy)));
    if (carried && c.p.lpos) edits.push((t) => setProp(t, 'lpos', shiftPts(c.p.lpos, dx, dy)));
    // one end moved and the other did not: a hand-set route or label spot no longer fits, so let
    // the router work it out again
    if (!carried && (c.p.via || c.p.lpos) && ends.some((e) => { const o = owner(e); return o !== undefined && moved.has(o); })) {
      edits.push((t) => setProp(setProp(t, 'via', null), 'lpos', null));
    }
    if (edits.length) patches.set(c.line, (t) => edits.reduce((acc, f) => f(acc), t));
  }
  const out = patchSource(src, patches);
  // every moved element, and every line carried with them, lands d further on, whatever "below" finds after the move
  if (!anchored(out)) return out;
  const want = new Map<number, Place>(), sh = (q?: Pt) => q && { x: q.x + dx, y: q.y + dy }, at = placesOf(src);
  for (const e of elsOf(sc)) {
    if (!moved.has(e.el.id) && !carriedIds.has(e.el.id)) continue;
    const p = placeOf(e);
    want.set(at.get(e.el.line)!, { ...p, x: p.x + dx, y: p.y + dy, a: sh(p.a), b: sh(p.b) });
  }
  return settle(out, sc, want);
}

// A card that fits its rows (Wxauto) keeps doing so when only its width changes; giving it a height pins it.
export function resizeShape(src: string, s: Shape, b: Box): string {
  const h = s.autoH && Math.round(b.h) === Math.round(s.h) ? 'auto' : Math.max(4, b.h);
  return patchSource(src, new Map([[s.line, (t) => {
    const out = setAt(t, b.x, b.y, s.yBase), bp = s.hBase !== undefined ? bottomProp(t) : undefined;
    // a shape whose bottom follows an element (bottom=) keeps following it: the new height changes its number. Its
    // size is written Wxauto, except on a box with rows, where Wxauto would fit the rows instead (and bottom= errs)
    if (bp !== undefined) return setProp(setSize(out, Math.max(4, b.w), s.rows?.length ? Math.max(4, b.h) : 'auto'), 'bottom', withAnchorNumber(bp, b.y + Math.max(4, b.h) - s.hBase!));
    return setSize(out, Math.max(4, b.w), h);
  }]]));
}

// A card's height: fitted to its rows (Wxauto, and a bottom= edge goes), or fixed at the height it has now.
export function setCardAuto(src: string, s: Shape, auto: boolean): string {
  return patchSource(src, new Map([[s.line, (t) => auto ? setProp(setSize(t, s.w, 'auto'), 'bottom', null) : setSize(t, s.w, s.h)]]));
}

export function editText(src: string, e: El, text: string): string {
  return patchSource(src, new Map([[e.el.line, (t) => setText(t, text)]]));
}

export function setProps(src: string, sc: Scene, ids: string[], k: string, v: string | null): string {
  return setManyProps(src, sc, ids, { [k]: v });
}

// Several props in one edit (one undo step), e.g. an icon and its style.
export function setManyProps(src: string, sc: Scene, ids: string[], kv: Record<string, string | null>): string {
  const patches = new Map<number, Patch>();
  const apply: Patch = (t) => Object.entries(kv).reduce((acc, [k, v]) => setProp(acc, k, v), t);
  for (const id of ids) { const e = find(sc, id); if (e) patches.set(e.el.line, apply); }
  return patchSource(src, patches);
}

// Switch elements to another style of the same kind, dropping a style= overlay if present.
export function setStyle(src: string, sc: Scene, ids: string[], name: string): string {
  const patches = new Map<number, Patch>();
  for (const id of ids) {
    const e = find(sc, id); if (!e) continue;
    if (e.kind === 'conn') patches.set(e.el.line, (t) => setProp(t, 'style', name));
    else if (e.kind === 'text') patches.set(e.el.line, (t) => setProp(t, 'style', name === 'text' ? null : name));
    else patches.set(e.el.line, (t) => setProp(setKind(t, name), 'style', null));
  }
  return patchSource(src, patches);
}

export function deleteElements(src: string, sc: Scene, ids: string[]): string {
  // lines and ids come from a scene of src itself: the caller's can be a draft's (text being typed), where a statement
  // written over two lines sits on one, and the ids of elements without a name after it differ
  const gone = new Set(ids), own = buildScene(src, null, '', sc.look);
  // connectors attached to a deleted element go with it, and so do connectors attached to those
  let grew = true;
  while (grew) {
    grew = false;
    for (const c of own.conns) {
      if (gone.has(c.id)) continue;
      if ([c.a, c.b].some((e) => (e.kind === 'shape' || e.kind === 'conn') && gone.has(e.id!))) { gone.add(c.id); grew = true; }
    }
  }
  const patches = new Map<number, Patch>();
  for (const id of gone) { const e = find(own, id); if (e) patches.set(e.el.line, () => null); }
  // what was placed from a deleted element keeps its place
  return keepAll(src, sc, patchSource(src, patches));
}

export function duplicateElements(src: string, sc: Scene, ids: string[], dx = 24, dy = 24): { src: string; ids: string[] } {
  const stmts: string[] = [], newIds: string[] = [];
  let cur = src;
  const rename = new Map<string, string>();
  const els = ids.map((id) => find(sc, id)).filter((e): e is El => !!e);
  for (const e of els.filter((x) => x.kind !== 'conn')) {
    const toks = stmtToks(src, e.el.line)!.map((t) => ({ ...t }));
    const id = freshId(cur, e.el.id.startsWith('_') ? e.el.style.replace(/-/g, '_') : e.el.id);
    rename.set(e.el.id, id);
    if (toks[0].v.endsWith(':')) toks[0] = { t: 'word', v: id + ':' }; else toks.unshift({ t: 'word', v: id + ':' });
    const pos = e.kind === 'shape' ? { x: e.el.x, y: e.el.y } : { x: e.el.ax, y: e.el.ay };
    // at the end of the file, bottom= would follow the whole page: a copy keeps the height it has
    const own = e.kind === 'shape' && toks.some((k) => k.t === 'prop' && k.k === 'bottom') ? setSize(setProp(toks, 'bottom', null), e.el.w, e.el.h) : toks;
    const line = fmtStmt(setAt(own, pos.x + dx, pos.y + dy));
    stmts.push(line); newIds.push(id); cur = appendStatements(cur, [line]);
  }
  for (const e of els.filter((x) => x.kind === 'conn')) {
    const c = e.el as Conn;
    if (![c.a, c.b].every((end) => end.kind === 'point' || end.kind === 'rel' || rename.has(end.id!))) continue;
    const toks = stmtToks(src, c.line)!.map((t) => ({ ...t }));
    const id = freshId(cur, c.id.startsWith('_') ? 'c' : c.id);
    if (toks[0].v.endsWith(':')) toks[0] = { t: 'word', v: id + ':' }; else toks.unshift({ t: 'word', v: id + ':' });
    (['a', 'b'] as const).forEach((w) => {
      const end = c[w];
      // a copy goes at the end of the file at plain numbers, as its boxes do (see setAt above)
      if (end.kind === 'point') setEnd(toks, w, `${Math.round(end.pt.x + dx)},${Math.round(end.pt.y + dy)}`);
      else if (end.kind !== 'rel') setEnd(toks, w, end.raw.replace(end.id!, rename.get(end.id!)!));
    });
    const line = fmtStmt(toks);
    newIds.push(id); cur = appendStatements(cur, [line]);
  }
  return { src: cur, ids: newIds };
}

// Replace the rows of a table. Arrows that ended on a row that is gone now end on the table itself.
export function setRows(src: string, sc: Scene, s: Shape, rows: RowSpec[]): string {
  const keep = new Set(rows.map((r) => r.id).filter(Boolean));
  const patches = new Map<number, Patch>([[s.line, (t) => editRows(t, rows)]]);
  for (const c of sc.conns) {
    const lost = (['a', 'b'] as const).filter((w) => c[w].id === s.id && c[w].row && !keep.has(c[w].row));
    if (lost.length) patches.set(c.line, (t) => lost.reduce((acc, w) => setEnd(acc, w, s.id), t));
  }
  return patchSource(src, patches);
}

export function addShape(src: string, style: string, b: Box, sized: boolean, table = false, chart = false, icon?: { name: string; style: 'outline' | 'solid' | 'duotone' }): { src: string; id: string } {
  const id = freshId(src, style.replace(/-/g, '_'));
  if (chart) {
    const w = sized ? Math.round(b.w) : 320, h = sized ? Math.round(b.h) : 180;
    return { src: appendStatements(src, [`${id}: ${style} "Title" at ${Math.round(b.x)},${Math.round(b.y)} ${w}x${h} x="A,B,C,D"\n  | bars "Series" 30 50 40 70`]), id };
  }
  if (table) {
    const head = `${id}: ${style} "Name" at ${Math.round(b.x)},${Math.round(b.y)}${sized ? ` ${Math.round(b.w)}x${Math.round(b.h)}` : ''}`;
    return { src: appendStatements(src, [head + '\n  | r1 "first" "value"\n  | r2 "second" "value"']), id };
  }
  const line = `${id}: ${style} at ${Math.round(b.x)},${Math.round(b.y)}${sized ? ` ${Math.round(b.w)}x${Math.round(b.h)}` : ''}${style === 'icon' ? ` icon=${icon?.name ?? 'server'}${icon && icon.style !== 'outline' ? ` icon.style=${icon.style}` : ''}` : ''}`;
  return { src: appendStatements(src, [line]), id };
}

// ---- drawing by hand ------------------------------------------------------
const dist = (a: Pt, b: Pt) => Math.hypot(a.x - b.x, a.y - b.y);
function segDist(p: Pt, a: Pt, b: Pt): number {
  const dx = b.x - a.x, dy = b.y - a.y, l2 = dx * dx + dy * dy;
  const t = l2 ? Math.min(1, Math.max(0, ((p.x - a.x) * dx + (p.y - a.y) * dy) / l2)) : 0;
  return Math.hypot(p.x - a.x - t * dx, p.y - a.y - t * dy);
}

// The pointer's path with the hand's tremor taken out: evenly spaced points along it, each moved to the
// weighted middle of its neighbours. Sharp turns are kept as corners (a tick stays a tick), and the two ends
// stay where the pen went down and came up. k is the zoom, so the result is the same on screen at any zoom.
export function smoothStroke(path: Pt[], k = 1): Pt[] {
  if (path.length < 3) return path;
  const step = 1.5 / k;
  const even: Pt[] = [path[0]];
  let need = step;
  for (let i = 1; i < path.length; i++) {
    let a = path[i - 1];
    const b = path[i];
    let d = dist(a, b);
    while (d >= need) {
      const t = need / d;
      a = { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
      even.push(a);
      d -= need; need = step;
    }
    need -= d;
  }
  const end = path[path.length - 1];
  if (dist(even[even.length - 1], end) > step / 4) even.push(end); else even[even.length - 1] = end;
  // each point averaged with its neighbours, never reaching past a pinned point (an end or a corner)
  const blur = (pts: Pt[], sigma: number, pins: number[]) => {
    const r = Math.ceil((3 * sigma) / step);
    const w = Array.from({ length: r + 1 }, (_, j) => Math.exp(-((j * step) ** 2) / (2 * sigma * sigma)));
    const room = pts.map(() => r);
    for (const c of pins) for (let j = Math.max(0, c - r); j <= Math.min(pts.length - 1, c + r); j++) room[j] = Math.min(room[j], Math.abs(j - c));
    return pts.map((p, i) => {
      let x = p.x, y = p.y, sum = 1;
      for (let j = 1; j <= room[i]; j++) { x += (pts[i - j].x + pts[i + j].x) * w[j]; y += (pts[i - j].y + pts[i + j].y) * w[j]; sum += 2 * w[j]; }
      return { x: x / sum, y: y / sum };
    });
  };
  const ends = [0, even.length - 1];
  // a corner: where a lightly smoothed copy turns sharply within a few pixels, at the sharpest point of the turn
  const light = blur(even, 2 / k, ends), d = 5, turn = light.map(() => 0);
  for (let i = d; i < light.length - d; i++) {
    const ax = light[i].x - light[i - d].x, ay = light[i].y - light[i - d].y, bx = light[i + d].x - light[i].x, by = light[i + d].y - light[i].y;
    turn[i] = Math.abs(Math.atan2(ax * by - ay * bx, ax * bx + ay * by));
  }
  const corners = turn.map((t, i) => i).filter((i) => turn[i] > 1.2 && turn.slice(Math.max(0, i - d), i + d + 1).every((t, j) => t < turn[i] || j + Math.max(0, i - d) === i || (t === turn[i] && j + Math.max(0, i - d) > i)));
  return blur(even, 6 / k, [...ends, ...corners]);
}

// Which points to keep so that straight lines between them stay within eps of the path.
function keepers(pts: Pt[], eps: number): number[] {
  const keep = new Uint8Array(pts.length);
  keep[0] = keep[pts.length - 1] = 1;
  const stack: [number, number][] = [[0, pts.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop()!;
    let far = -1, max = eps;
    for (let i = a + 1; i < b; i++) { const d = segDist(pts[i], pts[a], pts[b]); if (d > max) { max = d; far = i; } }
    if (far >= 0) { keep[far] = 1; stack.push([a, far], [far, b]); }
  }
  return [...keep.keys()].filter((i) => keep[i]);
}

// The few points whose smooth line (drawn the way an open smooth polygon is drawn) stays within tol of the
// whole path. Starts from the fewest that could do and adds one wherever the drawn curve strays.
function fitCurve(D: Pt[], tol: number): Pt[] {
  let idx = keepers(D, tol * 2);
  for (let round = 0; round < 12; round++) {
    const P = idx.map((i) => D[i]), at = (i: number) => P[Math.min(Math.max(i, 0), P.length - 1)];
    const add: number[] = [];
    for (let s = 0; s < idx.length - 1; s++) {
      const lo = idx[s], hi = idx[s + 1];
      if (hi - lo < 2) continue;
      const p0 = at(s - 1), p1 = at(s), p2 = at(s + 1), p3 = at(s + 2);
      const c1 = { x: p1.x + (p2.x - p0.x) / 6, y: p1.y + (p2.y - p0.y) / 6 }, c2 = { x: p2.x - (p3.x - p1.x) / 6, y: p2.y - (p3.y - p1.y) / 6 };
      let worst = 0;
      for (let n = 1; n < 8 && worst <= tol; n++) {
        const t = n / 8, u = 1 - t;
        const q = { x: u * u * u * p1.x + 3 * u * u * t * c1.x + 3 * u * t * t * c2.x + t * t * t * p2.x, y: u * u * u * p1.y + 3 * u * u * t * c1.y + 3 * u * t * t * c2.y + t * t * t * p2.y };
        let near = Infinity;
        for (let i = lo; i < hi && near > tol; i++) near = Math.min(near, segDist(q, D[i], D[i + 1]));
        worst = Math.max(worst, near);
      }
      if (worst > tol) add.push((lo + hi) >> 1);
    }
    if (!add.length) break;
    idx = [...idx, ...add].sort((a, b) => a - b);
  }
  return idx.map((i) => D[i]);
}

// A stroke drawn by hand: the pointer's path, smoothed, then kept as the few points a smooth open line needs
// to follow it, so the file stays short. Returns null for a press that did not travel.
export function addFreehand(src: string, path: Pt[], k = 1): { src: string; id: string } | null {
  const xs = path.map((q) => q.x), ys = path.map((q) => q.y);
  if (path.length < 2 || (Math.max(...xs) - Math.min(...xs) < 3 && Math.max(...ys) - Math.min(...ys) < 3)) return null;
  const pts = fitCurve(smoothStroke(path, k), 0.5 / k);
  const x0 = Math.floor(Math.min(...pts.map((q) => q.x))), y0 = Math.floor(Math.min(...pts.map((q) => q.y)));
  const r1 = (v: number) => String(Math.round(v * 10) / 10);
  const id = freshId(src, 'stroke');
  const line = `${id}: freehand at ${x0},${y0} points=${pts.map((q) => `${r1(q.x - x0)},${r1(q.y - y0)}`).join(';')}`;
  return { src: appendStatements(src, [line]), id };
}

// width: a text box the text wraps in, when the text tool was dragged across rather than clicked
export function addText(src: string, x: number, y: number, style?: string, width?: number): { src: string; id: string } {
  const id = freshId(src, 'note');
  const line = `${id}: text "Text" at ${Math.round(x)},${Math.round(y)}${width ? ` width=${Math.round(width)}` : ''}${style && style !== 'text' ? ` style=${style}` : ''}`;
  return { src: appendStatements(src, [line]), id };
}

export function addConn(src: string, a: string, b: string, op: string, style?: string): { src: string; id: string } {
  const id = freshId(src, op === '--' ? 'line' : 'arrow');
  const line = `${id}: ${a} ${op} ${b}${style ? ` style=${style}` : ''}`;
  return { src: appendStatements(src, [line]), id };
}

export function reattach(src: string, c: Conn, which: 'a' | 'b', raw: string): string {
  // dropped on a free spot, an end placed from what is above keeps its anchor and changes its number
  const m = /^(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)$/.exec(raw), e = c[which];
  if (m && e.kind === 'point' && e.yAnchor) raw = pointText(e, +m[1], +m[2]);
  return patchSource(src, new Map([[c.line, (t) => setProp(setProp(setEnd(t, which, raw), 'via', null), 'lpos', null)]]));
}

export function reorder(src: string, sc: Scene, ids: string[], where: 'front' | 'back'): string {
  // on a page placed from the top down the file's order is also its layout: there, front and back move a statement
  // only past the farthest element of its stack that it overlaps, which changes what is seen as much as the end or
  // the top of the file would, and leaves what "below" finds for the rest of the page as it was
  if (anchored(src)) {
    const moves = stepMoves(sc, ids, where === 'front' ? 'forward' : 'backward', 'farthest');
    return moves.length ? keepAll(src, sc, moveStatementsPast(src, moves)) : src;
  }
  let cur = src;
  // re-find lines after every move, since moving a statement shifts the others
  for (const id of ids) {
    const st = parseStatements(cur).find((s) => s.toks[0]?.v === id + ':');
    const e = find(sc, id);
    const line = st?.line ?? (id.startsWith('_') ? e?.el.line : undefined);
    if (line !== undefined) cur = moveStatement(cur, line, where);
    if (!st) break; // anonymous element: its line-based identity is gone after one move
  }
  // moving a statement changes what is above what: everything placed from above keeps its place
  return keepAll(src, sc, cur);
}

// The stack an element is drawn in: pages (layer=page), back shapes, lines under the shapes, shapes, lines over them,
// text. Order only means something inside one stack, so a step forward or back stays inside it.
function stackOf(e: El): string {
  if (e.kind === 'shape') return e.el.p.layer === 'page' ? 'page' : e.el.back ? 'back' : 'shape';
  if (e.kind === 'conn') return e.el.p.layer === 'front' ? 'over' : 'under';
  return 'text';
}

const overlaps = (a: Box, b: Box) => a.x <= b.x + b.w && b.x <= a.x + a.w && a.y <= b.y + b.h && b.y <= a.y + a.h;

// One step forward or backward: past the next element in the same stack that overlaps it (so every
// step changes what is seen), or past the very next one when nothing above or below overlaps.
export function reorderStep(src: string, sc: Scene, ids: string[], dir: 'forward' | 'backward'): string {
  // on a page placed from the top down, past the nearest element it overlaps only: one it overlaps none of (a
  // section's sheet) would cross a section, and change only what "below" finds
  const moves = stepMoves(sc, ids, dir, anchored(src) ? 'nearest' : 'next');
  return moves.length ? keepAll(src, sc, moveStatementsPast(src, moves)) : src;
}
// next: past the nearest element it overlaps, or the very next one; nearest and farthest: past the nearest or the
// farthest element it overlaps, and nowhere when it overlaps none
function stepMoves(sc: Scene, ids: string[], dir: 'forward' | 'backward', how: 'next' | 'nearest' | 'farthest') {
  const all: El[] = [
    ...sc.shapes.map((el) => ({ kind: 'shape' as const, el })),
    ...sc.texts.map((el) => ({ kind: 'text' as const, el })),
    ...sc.conns.map((el) => ({ kind: 'conn' as const, el })),
  ];
  const chosen = new Set(ids);
  const picked = all.filter((e) => chosen.has(e.el.id));
  const moves: { line: number; anchor: number; where: 'after' | 'before' }[] = [];
  for (const k of new Set(picked.map(stackOf))) {
    const stack = all.filter((e) => stackOf(e) === k).sort((a, b) => a.el.line - b.el.line);
    const mine = stack.filter((e) => chosen.has(e.el.id));
    // forward: the topmost goes first, so the ones below it keep their order once they follow
    if (dir === 'forward') mine.reverse();
    for (const e of mine) {
      const at = stack.indexOf(e);
      const past = (dir === 'forward' ? stack.slice(at + 1) : stack.slice(0, at).reverse()).filter((o) => !chosen.has(o.el.id) && o.el.line !== e.el.line);
      if (!past.length) continue;
      const box = boxOf(e);
      const hit = (o: El) => overlaps(box, boxOf(o));
      const anchor = how === 'farthest' ? [...past].reverse().find(hit) : how === 'nearest' ? past.find(hit) : past.find(hit) ?? past[0];
      if (!anchor) continue;
      moves.push({ line: e.el.line, anchor: anchor.el.line, where: dir === 'forward' ? 'after' : 'before' });
    }
  }
  return moves;
}

export type Layering = 'front' | 'forward' | 'backward' | 'back';

export type AlignMode = 'left' | 'hcenter' | 'right' | 'top' | 'vcenter' | 'bottom';
export function align(src: string, sc: Scene, ids: string[], mode: AlignMode): string {
  const els = ids.map((id) => find(sc, id)).filter((e): e is El => !!e && e.kind !== 'conn');
  if (els.length < 2) return src;
  const u = unionBox(els.map(boxOf));
  let cur = src, scene = sc, sceneAt = placesOf(src);
  const want = new Map<number, Place>(), at0 = sceneAt;
  for (const e of els) {
    const b = boxOf(e);
    let dx = 0, dy = 0;
    if (mode === 'left') dx = u.x - b.x; else if (mode === 'right') dx = u.x + u.w - (b.x + b.w); else if (mode === 'hcenter') dx = u.x + u.w / 2 - (b.x + b.w / 2);
    else if (mode === 'top') dy = u.y - b.y; else if (mode === 'bottom') dy = u.y + u.h - (b.y + b.h); else dy = u.y + u.h / 2 - (b.y + b.h / 2);
    const i = at0.get(e.el.line)!, p = placeOf(e);
    want.set(i, { ...p, x: p.x + Math.round(dx), y: p.y + Math.round(dy) });
    if (!Math.round(dx) && !Math.round(dy)) continue;
    // a move before this one can have written a statement on fewer lines: then build the scene again and find this one
    // by its place. Otherwise the scene's lines and ids still hold (each element moves once, from its own position).
    const nowAt = placesOf(cur);
    if (nowAt.size !== sceneAt.size || [...nowAt.keys()].some((l) => !sceneAt.has(l))) {
      scene = buildScene(cur, null, '', sc.look); sceneAt = nowAt;
    }
    const line = [...sceneAt].find(([, k]) => k === i)?.[0];
    const now = elsOf(scene).find((x) => x.el.line === line);
    if (!now) continue;
    cur = moveElements(cur, scene, [now.el.id], Math.round(dx), Math.round(dy));
  }
  // each was moved against the scene as it was then: one placed from another lands where it should only now
  return anchored(cur) ? settle(cur, sc, want) : cur;
}

// Point the diagram at a look: a bundled name (`look sketch`), a path, or null for the built-in look,
// which removes the line. Only the look line changes; a new one goes at the top.
export function setLook(src: string, look: string | null): string {
  const st = parseStatements(src).find((x) => x.toks[0]?.t === 'word' && x.toks[0].v === 'look');
  const toks: Tok[] | null = look === null ? null : [{ t: 'word', v: 'look' }, { t: /^[a-z][a-z0-9-]*$/i.test(look) ? 'word' : 'str', v: look }];
  if (st) return patchSource(src, new Map([[st.line, () => toks]]));
  return toks ? fmtStmt(toks) + '\n' + src : src;
}

// There is no page size any more: an old `canvas WxH` loses its size, and the line goes if nothing else is on it.
export function dropCanvasSize(src: string): string {
  const st = parseStatements(src).find((x) => x.toks[0]?.t === 'word' && x.toks[0].v === 'canvas' && x.toks.some((t) => /^\d+x\d+$/.test(t.v ?? '')));
  if (!st) return src;
  return patchSource(src, new Map([[st.line, (toks: Tok[]) => {
    const rest = toks.filter((t, i) => i > 0 && !/^\d+x\d+$/.test(t.v ?? ''));
    return rest.length ? [toks[0], ...rest] : null;
  }]]));
}

// Rewrite the diagram's canvas line with background keys (paper=, dots=, dotgap=).
// `bg` maps a key to its new value, or to null to drop it so the look's own value applies;
// keys it does not mention keep what the line had. A line left with nothing on it goes.
export function setCanvas(src: string, sc: Scene, bg: Record<string, string | null> = {}): string {
  const old = sc.canvasLine ? stmtToks(src, sc.canvasLine) ?? [] : [];
  const keep = new Map(old.filter((t) => t.t === 'prop').map((t) => [t.k!, t.v]));
  for (const [k, v] of Object.entries(bg)) if (v === null) keep.delete(k); else keep.set(k, v);
  const toks: Tok[] | null = keep.size ? [{ t: 'word', v: 'canvas' }, ...[...keep].map(([k, v]) => ({ t: 'prop', k, v }) as Tok)] : null;
  if (sc.canvasLine) return patchSource(src, new Map([[sc.canvasLine, () => toks]]));
  if (!toks) return src;
  const lines = src.split('\n');
  const li = lines.findIndex((l) => /^look\b/.test(l));
  lines.splice(li + 1, 0, fmtStmt(toks));
  return lines.join('\n');
}

// Everything that shares a group name with the given elements.
export function withGroups(sc: Scene, ids: string[]): string[] {
  const all = [...sc.shapes, ...sc.texts, ...sc.conns];
  const groups = new Set(ids.map((id) => all.find((x) => x.id === id)?.p.group).filter((g): g is string => !!g));
  if (!groups.size) return ids;
  return [...new Set([...ids, ...all.filter((x) => x.p.group && groups.has(x.p.group)).map((x) => x.id)])];
}

export function groupElements(src: string, sc: Scene, ids: string[]): string {
  const used = new Set([...sc.shapes, ...sc.texts, ...sc.conns].map((x) => x.p.group).filter(Boolean));
  let n = 1;
  while (used.has(`g${n}`)) n++;
  return setProps(src, sc, ids, 'group', `g${n}`);
}

// A legend listing every look style the diagram uses, placed under the drawing. When the diagram has a legend
// already, the styles it does not list yet are added to that one, so a second legend never lands on the first;
// its place and the entries written by hand stay. `added` is how many entries were new.
export function addLegend(src: string, sc: Scene): { src: string; id: string; added: number } | null {
  const skip = new Set(['rect', 'ellipse', 'diamond', 'freehand', 'text', 'arrow', 'line', 'legend']);
  const used: string[] = [];
  const note = (name: string) => { if (!skip.has(name) && sc.look.styles.has(name) && !used.includes(name)) used.push(name); };
  for (const s of sc.shapes) if (!s.back && Math.min(s.w, s.h) > 12) note(s.style);
  for (const c of sc.conns) note(c.style);
  if (sc.conns.some((c) => c.style === 'arrow') && sc.look.styles.has('arrow')) used.push('arrow');
  if (!used.length) return null;
  const label = (n: string) => { const u = sc.look.styles.get(n)?.props.use ?? n; const t = u.split(/[:;,.]/)[0].trim(); return t.charAt(0).toUpperCase() + t.slice(1); };
  const legend = sc.shapes.find((s) => s.shape === 'legend');
  if (legend) {
    const listed = new Set((legend.legend ?? []).map((i) => i.style));
    const missing = used.filter((n) => !listed.has(n));
    const patch: Patch = (t) => missing.reduce((acc, n) => setProp(acc, n, label(n)), t);
    return { src: missing.length ? patchSource(src, new Map([[legend.line, patch]])) : src, id: legend.id, added: missing.length };
  }
  const bottom = Math.max(0, ...sc.shapes.filter((s) => s.shape !== 'legend').map((s) => s.y + s.h), ...sc.texts.map((t) => t.y + t.h), ...sc.conns.flatMap((c) => c.pts.map((p) => p.y)));
  const y = Math.ceil((bottom + 28) / 4) * 4;
  const id = freshId(src, 'legend');
  const line = `${id}: legend at 40,${y} ` + used.map((n) => `${n}=${JSON.stringify(label(n))}`).join(' ');
  return { src: appendStatements(src, [line]), id, added: used.length };
}

// Drag one segment of a right-angle connector sideways. Inner segments move freely; a segment
// that touches an end slides that end along the side (or line, or free point) it is attached to.
export function dragSegment(src: string, sc: Scene, c: Conn, i: number, to: Pt): string {
  const pts = c.pts.map((q) => ({ ...q }));
  const A = pts[i], B = pts[i + 1];
  if (!A || !B || (A.x === B.x && A.y === B.y)) return src;
  const horiz = A.y === B.y;
  let v = Math.round((horiz ? to.y : to.x) / 4) * 4;
  const edits: ((t: Tok[]) => Tok[])[] = [];
  const ends: ['a' | 'b', boolean][] = [['a', i === 0], ['b', i === pts.length - 2]];
  for (const [w, touches] of ends) {
    if (!touches) continue;
    const e = c[w];
    if (e.kind === 'shape') {
      const sideHoriz = e.side === 'left' || e.side === 'right'; // a horizontal segment leaves a left/right side
      if (sideHoriz !== horiz) return src;
      const s = sc.shapes.find((x) => x.id === e.id) ?? sc.texts.find((x) => x.id === e.id);
      if (!s) return src;
      const lo = (horiz ? s.y : s.x) + 4, hi = (horiz ? s.y + s.h : s.x + s.w) - 4;
      v = Math.min(Math.max(v, lo), hi);
      edits.push((t) => setEnd(t, w, `${e.id}.${e.side}@${v}`));
    } else if (e.kind === 'conn') {
      const l = sc.conns.find((x) => x.id === e.id);
      if (!l) return src;
      const vert = l.pts[0].x === l.pts[l.pts.length - 1].x;
      if (vert !== horiz) return src;
      edits.push((t) => setEnd(t, w, `${e.id}@${v}`));
    } else if (e.kind === 'point') {
      const p = w === 'a' ? pts[0] : pts[pts.length - 1];
      edits.push((t) => setEnd(t, w, horiz ? pointText(e, p.x, v) : pointText(e, v, p.y)));
    } else return src;
  }
  if (horiz) { A.y = v; B.y = v; } else { A.x = v; B.x = v; }
  const via = pts.slice(1, -1).map((q) => `${Math.round(q.x)},${Math.round(q.y)}`).join(';');
  edits.push((t) => setProp(t, 'via', via || null));
  return patchSource(src, new Map([[c.line, (t) => edits.reduce((acc, f) => f(acc), t)]]));
}

export function setLabelPos(src: string, c: Conn, p: Pt): string {
  return patchSource(src, new Map([[c.line, (t) => setProp(t, 'lpos', `${Math.round(p.x / 2) * 2},${Math.round(p.y / 2) * 2}`)]]));
}

// Move one corner of a polygon. Corners are stored relative to the top-left of the shape, so the position
// and size are rewritten to fit the new outline.
export function movePolyPoint(src: string, s: Shape, index: number, p: Pt): string {
  if (!s.poly) return src;
  const pts = s.poly.map((q, i) => (i === index ? { x: Math.round(p.x), y: Math.round(p.y) } : { x: Math.round(q.x), y: Math.round(q.y) }));
  const x0 = Math.min(...pts.map((q) => q.x)), y0 = Math.min(...pts.map((q) => q.y));
  const w = Math.max(...pts.map((q) => q.x)) - x0, h = Math.max(...pts.map((q) => q.y)) - y0;
  const points = pts.map((q) => `${q.x - x0},${q.y - y0}`).join(';');
  // the corner sets the height now, so a bottom= edge goes
  return patchSource(src, new Map([[s.line, (t) => setProp(setProp(setSize(setAt(t, x0, y0, s.yBase), w, h), 'points', points), 'bottom', null)]]));
}

// Change how lines run (right angles, straight, curved); a hand-set route belongs to the old shape, so it goes.
export function setRoute(src: string, sc: Scene, ids: string[], route: string): string {
  const patches = new Map<number, Patch>();
  for (const id of ids) {
    const e = find(sc, id);
    if (e?.kind === 'conn') patches.set(e.el.line, (t) => ['via', 'lpos', 'bend'].reduce((acc, k) => setProp(acc, k, null), setProp(t, 'route', route)));
  }
  return patchSource(src, patches);
}

// Bow a curved line so that its middle passes under the pointer.
export function setBend(src: string, c: Conn, p: Pt): string {
  const A = c.pts[0], B = c.pts[c.pts.length - 1];
  const dx = B.x - A.x, dy = B.y - A.y, dist = Math.hypot(dx, dy) || 1;
  const bend = Math.round((((p.x - (A.x + B.x) / 2) * dy - (p.y - (A.y + B.y) / 2) * dx) / dist) / 4) * 4;
  return patchSource(src, new Map([[c.line, (t) => setProp(setProp(setProp(t, 'via', null), 'lpos', null), 'bend', bend ? String(bend) : null)]]));
}

// Forget hand-set waypoints and label position so the connector is routed automatically again.
export function resetRoute(src: string, sc: Scene, ids: string[]): string {
  const patches = new Map<number, Patch>();
  for (const id of ids) { const e = find(sc, id); if (e?.kind === 'conn') patches.set(e.el.line, (t) => setProp(setProp(setProp(t, 'via', null), 'lpos', null), 'lside', null)); }
  return patchSource(src, patches);
}

// A free text's box: where its "at" point goes and how wide it is, from the text as it is drawn now. A plain text
// becomes a box just as wide as its words, starting where they start, so it does not move; a turned text measures
// along its own baseline.
function textBox(t: TextEl): { x: number; y: number; w: number } {
  const rot = Number(t.p.rotate ?? 0), len = rot ? t.h : t.w;
  if (t.lines) return { x: t.ax, y: t.ay, w: len };
  const a = t.p.anchor, back = a === 'middle' ? len / 2 : a === 'end' ? len : 0;
  return { x: t.ax - (rot ? 0 : back), y: t.ay + (rot === 90 ? -back : rot === -90 ? back : 0), w: len };
}

// Line up free texts inside their boxes (align=left|center|right). A text without a box gets one as wide as it is,
// so it stays where it is; its lines then line up with each other inside it. Left is left off.
export function setTextAlign(src: string, sc: Scene, ids: string[], align: 'left' | 'center' | 'right'): string {
  const patches = new Map<number, Patch>();
  for (const id of ids) {
    const e = find(sc, id);
    if (e?.kind !== 'text') continue;
    const t = e.el, b = textBox(t), own = sc.look.styles.get(t.style)?.props.align;
    const v = align === (own ?? 'left') ? null : align;
    patches.set(t.line, (k) => {
      const out = setProp(k, 'align', v);
      if (t.lines) return out;
      return setProp(setProp(setAt(out, Math.round(b.x), t.yBase === undefined ? Math.round(b.y) : b.y, t.yBase), 'anchor', null), 'width', String(Math.ceil(b.w)));
    });
  }
  return patchSource(src, patches);
}

// A text box (width=) widened or narrowed by its left or right handle dragged to `q`: its width= follows, so
// its lines wrap again, and its size stays. The opposite side holds, and so does the top. The handle sits 4px
// outside the box, so `q` is taken back to the edge. A word wider than the box keeps a line to itself.
export function widenText(src: string, t: TextEl, handle: 'e' | 'w', q: Pt): string {
  const fs = Number(t.p.size) || 12;
  const w = Math.max(fs, Math.round(handle === 'e' ? q.x - 4 - t.x : t.x + t.w - (q.x + 4)));
  const x = handle === 'e' ? t.x : t.x + t.w - w;
  return patchSource(src, new Map([[t.line, (tk: Tok[]) => setProp(setAt(tk, Math.round(x), t.yBase === undefined ? Math.round(t.ay) : t.ay, t.yBase), 'width', String(w))]]));
}

// A free text scaled by one of its handles dragged to `q`: the text grows or shrinks with its box, its size= and
// (for a text box) its width= scaled alike, so it wraps the same way. The opposite corner or side
// stays put; a side handle also holds the top (left and right handles) or the left (top and bottom).
export function scaleText(src: string, t: TextEl, handle: string, q: Pt): string {
  const fs = Number(t.p.size) || 12, west = handle.includes('w'), north = handle.includes('n');
  const fx = west ? t.x + t.w : t.x, fy = north ? t.y + t.h : t.y;
  const want = Math.max(/[we]/.test(handle) ? Math.abs(q.x - fx) / (t.w || 1) : 0, /[ns]/.test(handle) ? Math.abs(q.y - fy) / (t.h || 1) : 0);
  const size = Math.max(4, Math.round(fs * want * 2) / 2), k = size / fs; // half-point steps
  const w = t.w * k, h = t.h * k, x1 = west ? fx - w : fx, y1 = north ? fy - h : fy;
  const a = t.p.anchor, ax = t.lines ? x1 : x1 + (a === 'middle' ? w / 2 : a === 'end' ? w : 0);
  return patchSource(src, new Map([[t.line, (tk: Tok[]) => {
    // an anchored text counts from its anchor plus its type size, which changes here
    let out = setProp(setAt(tk, Math.round(ax), Math.round(y1 + size), t.yBase === undefined ? undefined : t.yBase - fs + size), 'size', String(size));
    if (t.lines) out = setProp(out, 'width', String(Math.round(Number(t.p.width) * k)));
    return out;
  }]]));
}

