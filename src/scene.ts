// Turns a diagram file into a resolved scene: shapes, texts and routed connectors.
import { byNumber } from './order.ts';
import { parseStatements } from './parse.ts';
import type { Stmt } from './parse.ts';
import { emptyLook, defaultLook, bundledLook, BUNDLED_LOOK_NAMES, isWebLook, movedLookUrl, LOOKS_REPO } from './look.ts';
import { iconMatches } from './icons.ts';
import { iconStandIn, iconSources } from './iconfiles.ts';
import { leftOutIcon } from './extendedIcons.ts';
import { isBuiltIn } from './iconStyle.ts';
import type { Kind } from './look.ts';
import type { Look, Props, Issue } from './look.ts';
import { needsRuns, runsWidth, mdSpans, type MdSpan } from './runs.ts';
import { crosses, routeAround } from './router.ts';
import { FONT_WIDTHS, WIDTH_CHARS } from './fontWidths.ts';

export type Pt = { x: number; y: number };
export type Box = { x: number; y: number; w: number; h: number };
export type Side = 'top' | 'bottom' | 'left' | 'right';
// style is the key written in the legend statement: a style name, swatch.colour / dot.colour / line.colour /
// box.colour / ring.colour / dash.colour, or like.id (a sample drawn like that shape or line)
export type LegendItem = { style: string; kind: Kind; label: string; x: number; baseline: number; sample: number; props?: Props };
// One row of a table box. y and h are filled in by the layout; a 'rule' row is a dividing line with no height.
// On a chart a row is one series: id is its kind (bars, line, area, dots), cells[0] its name, vals its numbers.
// On a card, lines holds a row's text when it wraps (more than one line), lh the height of one line, and mark the
// number a list=num row shows ("3.").
export type Row = { id?: string; kind: 'row' | 'head' | 'rule'; cells: string[]; vals: string[]; p: Props; y: number; h: number; lines?: string[]; lh?: number; mark?: string };
export type Col = { x: number; w: number };
export type Shape = Box & {
  id: string; line: number; style: string; p: Props; shape: string; text?: string; back: boolean; legend?: LegendItem[];
  rows?: Row[]; cols?: Col[]; headH?: number;
  autoH?: boolean; // written WxAuto: a card whose height follows its rows
  poly?: Pt[]; // shape=polygon: its corners on the canvas
  yBase?: number; yRef?: string; // an anchored y (at x,below+24): the y its number counts from, and the id it follows
  hBase?: number; hRef?: string; // bottom=: the y its number counts from, and the id it follows
};
// opens="./orders.fdraw" on a shape: the more detailed diagram behind it, by its path from this file. Only a relative
// path to a .fdraw file counts: a diagram is untrusted, so it cannot send a click to a web address or another kind of
// file. A shape with no outline of its own (a chart, a legend, an open line) has no edge for the cards to show under.
export const OPENS_DROP = 10; // how far the cards behind such a shape reach below it
export function opensOf(s: Pick<Shape, 'shape' | 'p'>): string | null {
  const v = s.p.opens;
  if (!v || !isDiagramPath(v) || s.shape === 'chart' || s.shape === 'legend' || s.p.open === '1') return null;
  return v;
}
export const isDiagramPath = (v: string) => v.toLowerCase().endsWith('.fdraw') && !v.startsWith('/') && !v.includes(':') && !v.includes('\\');

// lines: a text box's lines (width=), each written line broken to fit; a plain text draws its own lines
// frame: a turned text's (rotate=) box before it turns; x, y, w and h are then the box around the turned text
export type TextEl = Box & { id: string; line: number; style: string; p: Props; text: string; ax: number; ay: number; lines?: string[]; frame?: Box; yBase?: number; yRef?: string };

/** Math.min(...xs) without a spread: NaN if any is NaN, Infinity for none. */
export function minOf(xs: Iterable<number>): number {
  let m = Infinity;
  for (const x of xs) { if (Number.isNaN(x)) return NaN; if (x < m) m = x; }
  return m;
}
/** Math.max(...xs) without a spread, which throws past ~120k values (a file is untrusted): NaN if any is NaN, -Infinity for none. */
export function maxOf(xs: Iterable<number>): number {
  let m = -Infinity;
  for (const x of xs) { if (Number.isNaN(x)) return NaN; if (x > m) m = x; }
  return m;
}

// The lines of `text` no wider than `w`: each written line broken at its spaces; a word wider than w keeps a line to itself.
// A {name: words} run is one word here, so a line never breaks inside it.
export function wrapLines(text: string, w: number, measure: (s: string) => number): string[] {
  const out: string[] = [];
  for (const line of text.split('\n')) {
    // in code points, as mdSpans counts them: a line never breaks inside braces; it may break inside a Markdown
    // span, which then closes at the end of the line and opens again at the start of the next
    const c = Array.from(line), cp: number[] = [];
    for (let u = 0, k = 0; k < c.length; k++) { cp[u] = k; u += c[k].length; }
    cp[line.length] = c.length;
    const braces: [number, number][] = [];
    for (const m of line.matchAll(/\{[A-Za-z][\w-]*: ?[^{}]*\}/g)) braces.push([cp[m.index!], cp[m.index! + m[0].length]]);
    const spans: MdSpan[] = [];
    let from = 0;
    for (const [a, b] of [...braces, [c.length, c.length]]) { for (const span of mdSpans(c, from, a)) spans.push(span); from = b; }
    // the span whose words reach past pos: the last one opened before it
    const spanAt = (pos: number) => {
      let lo = 0, hi = spans.length - 1, f = -1;
      while (lo <= hi) { const mid = (lo + hi) >> 1; if (spans[mid].open < pos) { f = mid; lo = mid + 1; } else hi = mid - 1; }
      return f < 0 ? undefined : spans[f];
    };
    const mark = (span: MdSpan) => (span.code ? '`' : '*'.repeat(span.n));
    const words: [number, number][] = [];
    let start = 0, bi = 0;
    for (let k = 0; k <= c.length; k++) {
      if (k < c.length && c[k] !== ' ') continue;
      while (bi < braces.length && braces[bi][1] <= k) bi++;
      if (k < c.length && bi < braces.length && braces[bi][0] < k) continue;
      // a line breaks inside a span only where the mark it closes and opens again would still be read as one: not
      // right inside its marks, not after a space or tab (an empty word) or a backslash (it would keep the mark as
      // written), not before a space or tab, and for stars not after a slash (lib/*) or next to another star
      const span = k < c.length ? spanAt(k) : undefined;
      if (span && span.open + span.n <= k && k < span.close) {
        const prev = c[k - 1], after = c[k + 1], blank = (ch: string | undefined) => ch === ' ' || ch === '\t';
        if (k === span.open + span.n || k + 1 === span.close || blank(prev) || prev === '\\' || blank(after) ||
          (!span.code && (prev === '/' || prev === '*' || after === '*'))) continue;
      }
      words.push([start, k]);
      start = k + 1;
    }
    const seg = (i: number, n: number) => {
      const s = words[i][0], e = words[i + n - 1][1], a = spanAt(s), b = spanAt(e);
      return (a && a.open + a.n <= s && s < a.close ? mark(a) : '') + c.slice(s, e).join('') + (b && b.open + b.n < e && e < b.close ? mark(b) : '');
    };
    // Each line takes its first word and then as many more as fit. A text only grows as words join it, so the
    // count is found by doubling and then halving: the same lines as adding one word at a time, without measuring
    // a long line again for every word (a file is untrusted on the Worker, and one huge line would hang it).
    for (let i = 0; i < words.length;) {
      const fits = (k: number) => measure(seg(i, k)) <= w;
      let lo = 1, hi = 0, step = 1;
      while (i + lo < words.length) {
        const k = Math.min(lo + step, words.length - i);
        if (fits(k)) { lo = k; step *= 2; } else { hi = k; break; }
      }
      while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (fits(mid)) lo = mid; else hi = mid; }
      out.push(seg(i, lo));
      i += lo;
    }
  }
  return out;
}
export type End = {
  raw: string; kind: 'point' | 'rel' | 'shape' | 'conn';
  id?: string; row?: string; side?: Side; v?: number; rel?: Pt;
  pt: Pt; dir: Pt | null; fanned?: boolean;
  // a point whose y follows an element (84,fig4.top+316), or everything written above its line (84,below+10: below,
  // with upTo how many elements were placed when the line was read); ref: the id of the element it was found to
  // follow, once resolved
  yAnchor?: { id: string; edge: 'top' | 'bottom'; n: number; below: boolean; upTo?: number; ref?: string };
};
export type Label = Box & { text: string; cx: number; baseline: number; size: number; spacing: number; font: string };
export type Conn = {
  id: string; line: number; style: string; p: Props;
  a: End; b: End; pts: Pt[]; head: boolean; tail: boolean; headM: string; tailM: string; ortho: boolean; ushape: boolean;
  curve: boolean; // route=curve: pts holds the smooth line as many short steps
  text?: string; label?: Label;
  ends?: Label[]; // label.start= and label.end=: a short text beside each end
};
export type Scene = {
  // the picture's extent: everything drawn, plus a margin all round (there is no fixed page)
  file: string; x: number; y: number; w: number; h: number; look: Look; canvasLine?: number;
  canvasSize?: boolean; // the canvas line still carries a WxH, which is no longer used
  baseCanvas?: Props; // the look's own canvas statement, before the diagram's canvas line overrides any of it
  fontFiles?: string[]; // extra font files the look brings (command line only)
  shapes: Shape[]; texts: TextEl[]; conns: Conn[]; issues: Issue[];
};

// What can sit on the end of a line. The last six are the entity-relationship cardinalities.
export const SERIES = ['bars', 'line', 'area', 'dots'];
// The background keys a diagram's canvas line may set, overriding the look's canvas statement.
export const CANVAS_KEYS = ['paper', 'dots', 'dotgap', 'grid', 'gridgap', 'lines', 'linegap', 'cross', 'crossgap', 'iso', 'isogap', 'bars', 'bargap', 'diag', 'diaggap', 'graph', 'graphgap', 'hex', 'hexgap'];
export const MARKERS = ['none', 'arrow', 'open', 'stealth', 'double', 'half', 'triangle', 'diamond', 'diamond-solid', 'square', 'square-solid', 'dot', 'circle', 'bar', 'cross', 'stop', 'one', 'only-one', 'many', 'one-many', 'zero-one', 'zero-many'];

const DIRS: Record<Side, Pt> = { top: { x: 0, y: -1 }, bottom: { x: 0, y: 1 }, left: { x: -1, y: 0 }, right: { x: 1, y: 0 } };
const num = (v: string | undefined, d: number) => (v === undefined || v === '' || isNaN(+v) ? d : +v);

export function textWidth(text: string, size: number, font: string, weight: number, spacing: number): number {
  const f = font === 'mono' ? 0.6 : font === 'serif' ? 0.46 : weight >= 600 ? 0.58 : 0.56;
  return text.length * size * (f + spacing);
}

// How wide text is when drawn in a look's font, letter by letter from the widths of the fonts FastDraw ships
// (a family it does not ship is measured as the bundled font for its role), with the look's letter-spacing.
// textWidth above stays the generous guess that sizes boxes; this is for things that must hug their text.
export function measureText(look: Look, text: string, size: number, role: string, weight: number, spacing: number): number {
  const fam = (look.fonts.get(role) ?? role).toLowerCase();
  const chars = [...text];
  let em = 0;
  // a family name comes from the look file, so only the table's own keys count (not "constructor" and the like)
  const known = Object.hasOwn(FONT_WIDTHS, fam);
  if (fam.includes('mono') || (role === 'mono' && !known)) em = chars.length * 0.6;
  else {
    const byWeight = known ? FONT_WIDTHS[fam] : FONT_WIDTHS[role === 'serif' ? 'newsreader' : 'geist'];
    const near = Object.keys(byWeight).map(Number).sort((a, b) => Math.abs(a - weight) - Math.abs(b - weight) || b - a)[0];
    const table = byWeight[near] ?? FONT_WIDTHS.geist[400], fallback = table[WIDTH_CHARS.indexOf('o')];
    for (const ch of chars) {
      const w = table[WIDTH_CHARS.indexOf(ch)] ?? -1;
      em += (w >= 0 ? w : ch.codePointAt(0)! >= 0x1100 ? 100 : fallback) / 100;
    }
  }
  return em * size + Math.max(0, chars.length - 1) * spacing * size;
}

const cx = (b: Box) => b.x + b.w / 2;
const cy = (b: Box) => b.y + b.h / 2;
const within = (v: number, lo: number, hi: number) => v >= lo && v <= hi;

// rotate=deg: how far an element is turned, clockwise, in degrees (0 when it is not). A shape turns about its middle,
// a text about its "at" point.
export function turnOf(p: Props): number {
  const r = num(p.rotate, 0) % 360;
  return Number.isFinite(r) && r !== 0 ? r : 0;
}
// cos and sin of a turn; exact for quarter turns, so a box turned by 90 lands on whole numbers
function cosSin(deg: number): [number, number] {
  if (deg % 90 === 0) return ([[1, 0], [0, 1], [-1, 0], [0, -1]] as [number, number][])[(((deg / 90) % 4) + 4) % 4];
  const a = (deg * Math.PI) / 180;
  return [Math.cos(a), Math.sin(a)];
}
// p turned clockwise by deg about c (the y axis points down, as on the canvas)
export function turnPt(p: Pt, c: Pt, deg: number): Pt {
  const [co, si] = cosSin(deg), dx = p.x - c.x, dy = p.y - c.y;
  return { x: c.x + dx * co - dy * si, y: c.y + dx * si + dy * co };
}
// The box around b once it is turned by deg about c.
export function turnedBox(b: Box, c: Pt, deg: number): Box {
  const q = [{ x: b.x, y: b.y }, { x: b.x + b.w, y: b.y }, { x: b.x, y: b.y + b.h }, { x: b.x + b.w, y: b.y + b.h }].map((p) => turnPt(p, c, deg));
  const x0 = minOf(q.map((p) => p.x)), y0 = minOf(q.map((p) => p.y));
  return { x: x0, y: y0, w: maxOf(q.map((p) => p.x)) - x0, h: maxOf(q.map((p) => p.y)) - y0 };
}
const mid = (b: Box): Pt => ({ x: cx(b), y: cy(b) });
const r2 = (v: number) => Math.round(v * 100) / 100;
// What a shape covers on the canvas: its box, or the box around it once turned.
export function footprint(s: Shape): Box {
  const t = turnOf(s.p);
  return t ? turnedBox(s, mid(s), t) : s;
}

export function autoSides(A: Box, B: Box): [Side, Side] {
  if (within(cx(A), B.x, B.x + B.w) || within(cx(B), A.x, A.x + A.w)) return cy(A) <= cy(B) ? ['bottom', 'top'] : ['top', 'bottom'];
  if (within(cy(A), B.y, B.y + B.h) || within(cy(B), A.y, A.y + A.h)) return cx(A) <= cx(B) ? ['right', 'left'] : ['left', 'right'];
  return [cx(B) > cx(A) ? 'right' : 'left', cy(A) < cy(B) ? 'top' : 'bottom'];
}

// Point on a shape's side. v: undefined = use fraction f; <= 1 = fraction; > 1 = absolute coordinate.
export function sidePoint(s: Box & { shape?: string }, side: Side, v: number | undefined, f: number): Pt {
  const horiz = side === 'top' || side === 'bottom';
  const frac = v !== undefined && v <= 1 ? v : f;
  let along = v !== undefined && v > 1 ? v : horiz ? s.x + frac * s.w : s.y + frac * s.h;
  along = Math.round(Math.min(Math.max(along, horiz ? s.x : s.y), horiz ? s.x + s.w : s.y + s.h));
  let inset = 0;
  const t = horiz ? Math.abs(along - cx(s)) / (s.w / 2 || 1) : Math.abs(along - cy(s)) / (s.h / 2 || 1);
  const half = horiz ? s.h / 2 : s.w / 2;
  if (s.shape === 'diamond') inset = half * t;
  else if (s.shape === 'ellipse') inset = half * (1 - Math.sqrt(Math.max(0, 1 - t * t)));
  inset = Math.round(inset);
  if (side === 'top') return { x: along, y: s.y + inset };
  if (side === 'bottom') return { x: along, y: s.y + s.h - inset };
  if (side === 'left') return { x: s.x + inset, y: along };
  return { x: s.x + s.w - inset, y: along };
}

export function corner(A: Pt, B: Pt, horizFirst: boolean): Pt {
  return horizFirst ? { x: B.x, y: A.y } : { x: A.x, y: B.y };
}

export function route(c: Conn, via: Pt[]): Pt[] {
  const P0 = c.a.pt, P1 = c.b.pt, d0 = c.a.dir, d1 = c.b.dir;
  if (!c.ortho) return [P0, ...via, P1];
  if (via.length === 0) {
    const aligned = P0.x === P1.x || P0.y === P1.y;
    if (d0 && d1) {
      const h0 = d0.x !== 0, h1 = d1.x !== 0;
      if (h0 !== h1) return [P0, corner(P0, P1, h0), P1];
      const same = d0.x === d1.x && d0.y === d1.y;
      if (same) {
        c.ushape = true;
        const off = num(c.p.loop, 36);
        if (h0) { const ox = d0.x > 0 ? Math.max(P0.x, P1.x) + off : Math.min(P0.x, P1.x) - off; return [P0, { x: ox, y: P0.y }, { x: ox, y: P1.y }, P1]; }
        const oy = d0.y > 0 ? Math.max(P0.y, P1.y) + off : Math.min(P0.y, P1.y) - off;
        return [P0, { x: P0.x, y: oy }, { x: P1.x, y: oy }, P1];
      }
      if (h0 ? P0.y === P1.y : P0.x === P1.x) return [P0, P1];
      if (h0) { const mx = Math.round((P0.x + P1.x) / 2); return [P0, { x: mx, y: P0.y }, { x: mx, y: P1.y }, P1]; }
      const my = Math.round((P0.y + P1.y) / 2);
      return [P0, { x: P0.x, y: my }, { x: P1.x, y: my }, P1];
    }
    if (aligned) return [P0, P1];
    // An end on a free point has no side to arrive from: it is met along the main direction of travel,
    // with the step in the middle, so its arrowhead does not turn up or down in the last few pixels.
    const dx = P1.x - P0.x, dy = P1.y - P0.y, horiz = Math.abs(dx) >= Math.abs(dy);
    const zig = (): Pt[] => {
      if (horiz) { const mx = Math.round((P0.x + P1.x) / 2); return [P0, { x: mx, y: P0.y }, { x: mx, y: P1.y }, P1]; }
      const my = Math.round((P0.y + P1.y) / 2);
      return [P0, { x: P0.x, y: my }, { x: P1.x, y: my }, P1];
    };
    // a shape side that already faces the main direction leads into the same step
    const faces = (d: Pt, s: number) => (horiz ? d.x * dx * s > 0 : d.y * dy * s > 0);
    if (d0) return faces(d0, 1) ? zig() : [P0, corner(P0, P1, d0.x !== 0), P1];
    if (d1) return faces(d1, -1) ? zig() : [P0, corner(P0, P1, d1.x === 0), P1];
    return zig();
  }
  const pts = [P0, ...via, P1];
  const out: Pt[] = [P0];
  for (let i = 0; i < pts.length - 1; i++) {
    const A = pts[i], B = pts[i + 1];
    if (A.x !== B.x && A.y !== B.y) {
      let hf: boolean;
      if (i === pts.length - 2 && d1) hf = d1.x === 0;
      else if (i === 0 && d0) hf = d0.x !== 0;
      else { const prev = out[out.length - 2]; hf = prev ? prev.y !== A.y : true; }
      out.push(corner(A, B, hf));
    }
    out.push(B);
  }
  return out;
}

// A smooth line from P0 to P1, returned as short straight steps so everything else can treat it as a polyline.
// With via points it passes through each of them. With bend it bows that many px to the left of its direction
// of travel (negative: to the right). Otherwise it leaves and arrives along the sides it is attached to.
export function curvePts(P0: Pt, d0: Pt | null, P1: Pt, d1: Pt | null, via: Pt[], bend: number): Pt[] {
  const segs: [Pt, Pt, Pt, Pt][] = [];
  const dx = P1.x - P0.x, dy = P1.y - P0.y, dist = Math.hypot(dx, dy) || 1;
  if (via.length) {
    // through each point along the line joining its neighbours; the ends leave and arrive along the sides
    // they are attached to. Each handle is a third of its own segment, so a short hop next to a long one
    // rounds the corner instead of swinging wide.
    const P = [P0, ...via, P1];
    const unit = (x: number, y: number) => { const l = Math.hypot(x, y) || 1; return { x: x / l, y: y / l }; };
    const T = P.map((p, i) => i === 0 ? (d0 ?? unit(P[1].x - p.x, P[1].y - p.y))
      : i === P.length - 1 ? (d1 ? { x: -d1.x, y: -d1.y } : unit(p.x - P[i - 1].x, p.y - P[i - 1].y))
      : unit(P[i + 1].x - P[i - 1].x, P[i + 1].y - P[i - 1].y));
    for (let i = 0; i < P.length - 1; i++) {
      const p1 = P[i], p2 = P[i + 1], L = Math.hypot(p2.x - p1.x, p2.y - p1.y) / 3;
      segs.push([p1, { x: p1.x + T[i].x * L, y: p1.y + T[i].y * L }, { x: p2.x - T[i + 1].x * L, y: p2.y - T[i + 1].y * L }, p2]);
    }
  } else if (!isNaN(bend)) {
    const ox = (dy / dist) * bend * (4 / 3), oy = (-dx / dist) * bend * (4 / 3);
    segs.push([P0, { x: P0.x + dx / 3 + ox, y: P0.y + dy / 3 + oy }, { x: P0.x + (2 * dx) / 3 + ox, y: P0.y + (2 * dy) / 3 + oy }, P1]);
  } else {
    const k = Math.min(Math.max(dist * 0.4, 24), 160);
    const flat = Math.abs(dx) >= Math.abs(dy);
    const u0 = d0 ?? (flat ? { x: Math.sign(dx) || 1, y: 0 } : { x: 0, y: Math.sign(dy) || 1 });
    const u1 = d1 ?? (flat ? { x: -(Math.sign(dx) || 1), y: 0 } : { x: 0, y: -(Math.sign(dy) || 1) });
    segs.push([P0, { x: P0.x + u0.x * k, y: P0.y + u0.y * k }, { x: P1.x + u1.x * k, y: P1.y + u1.y * k }, P1]);
  }
  const out: Pt[] = [P0];
  const N = 24;
  for (const [a, b, c, d] of segs) for (let i = 1; i <= N; i++) {
    const t = i / N, m = 1 - t;
    const f = (p: 'x' | 'y') => m * m * m * a[p] + 3 * m * m * t * b[p] + 3 * m * t * t * c[p] + t * t * t * d[p];
    out.push(i === N ? d : { x: Math.round(f('x') * 10) / 10, y: Math.round(f('y') * 10) / 10 });
  }
  return out;
}

export function pointAlong(c: Conn, v: number): Pt {
  const first = c.pts[0], last = c.pts[c.pts.length - 1];
  if (v > 1) {
    if (first.x === last.x) return { x: first.x, y: v };
    if (first.y === last.y) return { x: v, y: first.y };
  }
  const f = Math.min(Math.max(v, 0), 1);
  return { x: Math.round(first.x + (last.x - first.x) * f), y: Math.round(first.y + (last.y - first.y) * f) };
}

// label.start= and label.end=: a short text beside each end of the line (a cardinality, a port number), above an end
// that runs level and right of one that runs upright; label.ends.side=below or left puts both on the other side.
export function endLabels(c: Conn): Label[] | undefined {
  const size = num(c.p['label.size'], 8), spacing = num(c.p['label.spacing'], 0.08), font = c.p['label.font'] ?? 'mono';
  const flip = c.p['label.ends.side'] === 'below' || c.p['label.ends.side'] === 'left', h = size + 4, n = c.pts.length;
  const out: Label[] = [];
  for (const [k, P, Q] of [['label.start', c.pts[0], c.pts[1]], ['label.end', c.pts[n - 1], c.pts[n - 2]]] as const) {
    const v = c.p[k];
    if (!v || n < 2) continue;
    const text = c.p['label.caps'] === '0' ? v : v.toUpperCase();
    const w = Math.ceil(textWidth(text, size, font, 400, spacing)), dx = Q.x - P.x, dy = Q.y - P.y;
    // 8 along the line from the end, clear of its marker, and 4 off the line
    const level = Math.abs(dx) >= Math.abs(dy);
    const cx = Math.round(level ? P.x + Math.sign(dx) * (8 + w / 2) : P.x + (flip ? -1 : 1) * (6 + w / 2));
    const cy = Math.round(level ? P.y + (flip ? 1 : -1) * (4 + h / 2) : P.y + Math.sign(dy) * (8 + h / 2));
    out.push({ text, cx, baseline: cy + h / 2 - 3, x: cx - w / 2, y: cy - h / 2, w, h, size, spacing, font });
  }
  return out.length ? out : undefined;
}

export function makeLabel(c: Conn, avoid: Box[] = []): Label | undefined {
  if (!c.text) return undefined;
  const size = num(c.p['label.size'], 8), spacing = num(c.p['label.spacing'], 0.08), font = c.p['label.font'] ?? 'mono';
  const text = c.p['label.caps'] === '0' ? c.text : c.text.toUpperCase();
  const w = Math.ceil((textWidth(text, size, font, 400, spacing) + 12) / 4) * 4, h = size + 4;
  if (c.p.lpos) {
    const [lx, ly] = c.p.lpos.split(',').map(Number);
    return { text, cx: lx, baseline: ly, x: lx - w / 2, y: ly - h + 2, w, h, size, spacing, font };
  }
  let best = 0;
  if (c.curve) best = Math.floor((c.pts.length - 1) / 2); // the middle of the curve
  else if (c.ushape && c.pts.length === 4) best = 1;
  else {
    let len = -1;
    for (let i = 0; i < c.pts.length - 1; i++) {
      const l = Math.abs(c.pts[i + 1].x - c.pts[i].x) + Math.abs(c.pts[i + 1].y - c.pts[i].y);
      if (l > len) { len = l; best = i; }
    }
  }
  const A = c.pts[best], B = c.pts[best + 1];
  const mx = (A.x + B.x) / 2, my = (A.y + B.y) / 2;
  // with no side asked for, a label that would land on a box goes to the other side of its line
  const at = (side: string | undefined): Label => {
    if (c.curve) {
      // beside the middle of the curve, pushed out square to it far enough to clear the line
      const P = c.pts[best], Q = c.pts[Math.min(best + 1, c.pts.length - 1)], O = c.pts[Math.max(best - 1, 0)];
      const tx = Q.x - O.x, ty = Q.y - O.y, tl = Math.hypot(tx, ty) || 1;
      let nx = ty / tl, ny = -tx / tl;
      if (ny > 0 || (ny === 0 && nx < 0)) { nx = -nx; ny = -ny; } // up, or right of a vertical stretch
      if (side === 'below' || side === 'left') { nx = -nx; ny = -ny; }
      const off = 6 + (Math.abs(nx) * w + Math.abs(ny) * h) / 2;
      const lx = Math.round(P.x + nx * off), ly = Math.round(P.y + ny * off);
      return { text, cx: lx, baseline: ly + h / 2 - 3, x: lx - w / 2, y: ly - h / 2, w, h, size, spacing, font };
    }
    if (A.x === B.x && A.y !== B.y) {
      const x = side === 'left' ? A.x - 8 - w : A.x + 8;
      return { text, cx: x + w / 2, baseline: Math.round(my) + 3, x, y: Math.round(my) - h + 5, w, h, size, spacing, font };
    }
    const baseline = side === 'below' ? Math.round(my) + 18 : Math.round(my) - 10;
    return { text, cx: Math.round(mx), baseline, x: Math.round(mx) - w / 2, y: baseline - h + 2, w, h, size, spacing, font };
  };
  const hits = (l: Label) => avoid.some((o) => l.x < o.x + o.w && l.x + l.w > o.x && l.y < o.y + o.h && l.y + l.h > o.y);
  const first = at(c.p.lside);
  if (c.p.lside || !hits(first)) return first;
  const other = at(A.x === B.x && A.y !== B.y ? 'left' : 'below');
  return hits(other) ? first : other;
}

// A card: an ordinary box with rows (| "text" lines) under its name. A kicker (kicker="...") sits at the top left,
// the name and second line follow it left-aligned, and the rows run down from there, 12pt in from either side.
// The scene places the rows, so a line can end on one (box.rowid); the renderer draws them where they are.
export const CARD_PAD = 12;
export function isCard(s: Shape): boolean {
  return !!s.rows?.length && s.shape !== 'table' && s.shape !== 'chart' && s.shape !== 'legend';
}
// Where a card's name starts: under the kicker or tag when it has one.
export function cardTop(s: Shape): number {
  return s.y + (s.p.kicker || s.p.tag ? 22 : 10);
}
// A row's text style: the look's text style named by style=, with the row's own text keys over it.
/** The look's text styles, for a message: "code, small, note, …". */
export const textStyleNames = (look: Look): string => nameList([...look.styles.values()].filter((s) => s.kind === 'text').map((s) => s.name));
/** Names for a message, at most 40 of them: a look file is untrusted and may define thousands of styles. */
export const nameList = (names: string[]): string => names.slice(0, 40).join(', ') + (names.length > 40 ? `, and ${names.length - 40} more` : '');
export function rowStyle(look: Look, r: Row): Props {
  const st = r.p.style ? look.styles.get(r.p.style) : undefined;
  return { font: 'sans', size: '10', weight: '400', color: 'ink', ...(st?.kind === 'text' ? st.props : {}), ...r.p };
}
// A list row (list=num, list=dot) starts its text this far in, after its number or bullet; its wrapped lines start
// there too. The number's room fits "00." in the row's type, so 9. and 10. line up on their dots.
export function listGutter(look: Look, r: Row): number {
  if (r.p.list !== 'num' && r.p.list !== 'dot') return 0;
  const rp = rowStyle(look, r), size = num(rp.size, 10);
  return r.p.list === 'dot' ? Math.round(size * 1.2) : Math.ceil(measureText(look, '00.', size, rp.font ?? 'sans', num(rp.weight, 400), num(rp.spacing, 0)) + 6);
}
// How wide a row's text and value are drawn: its runs as drawn, else measured in the look's font. The value is regular weight.
export function rowMeasure(look: Look, r: Row): { text: (t: string) => number; value: (t: string) => number } {
  const rp = rowStyle(look, r), size = num(rp.size, 10), font = rp.font ?? 'sans', weight = num(rp.weight, 400), spacing = num(rp.spacing, 0);
  const m = (wt: number) => (t: string) => (needsRuns(look, t) ? runsWidth(look, t, { font, size, weight: wt, color: 'ink', spacing }) : measureText(look, t, size, font, wt, spacing));
  return { text: m(weight), value: m(400) };
}
// A card row's text as drawn: upper case with caps=1.
export const rowText = (look: Look, r: Row): string => (rowStyle(look, r).caps === '1' ? (r.cells[0] ?? '').toUpperCase() : r.cells[0] ?? '');
export function layoutCard(sh: Shape, rows: Row[], look: Look, err: (m: string) => void): void {
  const p = sh.p, tsize = num(p['title.size'], 12);
  const block = sh.text || p.sub ? textBlockOf(sh.text, p, tsize) : 0;
  let y = cardTop(sh) + (block ? block + 6 : 2), n = 0;
  const seen = new Set<string>();
  for (const r of rows) {
    const rst = r.p.style ? look.styles.get(r.p.style) : undefined;
    if (r.p.style && rst?.kind !== 'text') err(`style=${r.p.style} in a row of ${sh.id}: a row takes a text style of the look (${textStyleNames(look)})`);
    // a chip style sizes itself to a few words, not to a row: it goes inside the row's text
    else if (rst?.props.chip && rst.props.chip !== 'none') err(`style=${r.p.style} in a row of ${sh.id} is a chip; put it in the text instead: | "{${r.p.style}: ${r.cells[0] ?? '9'}}"`);
    if (r.p.list !== undefined && r.p.list !== 'num' && r.p.list !== 'dot') err(`list=${r.p.list} in a row of ${sh.id}: a row is a numbered item (list=num) or a bullet (list=dot)`);
    if (r.p.n !== undefined && !(Number.isInteger(+r.p.n) && r.p.n.trim() !== '')) err(`n=${r.p.n} in a row of ${sh.id}: the number a list=num row shows, a whole number such as n=5`);
    // list=num rows count on through the card, across dividers and other rows; n= sets the count
    if (r.p.list === 'num') { n = r.p.n !== undefined && Number.isInteger(+r.p.n) && r.p.n.trim() !== '' ? +r.p.n : n + 1; r.mark = `${n}.`; }
    // a divider is 6pt with its hairline in the middle; a line of text is 1.4 times its size
    if (r.kind === 'rule') { r.y = y; r.h = num(r.p.h, 6); y += r.h; }
    else {
      // a row wider than its room wraps at its spaces, the value (the second text) keeping the first line's right end
      const lh = Math.round(num(rowStyle(look, r).size, 10) * 1.4), m = rowMeasure(look, r), t = rowText(look, r);
      const room = sh.w - CARD_PAD * 2 - listGutter(look, r) - (r.cells[1] ? m.value(r.cells[1]) + 8 : 0);
      const lines = t && m.text(t) > room ? wrapLines(t, Math.max(room, 1), m.text) : [t];
      if (lines.length > 1) { r.lines = lines; r.lh = lh; }
      r.y = y; r.h = num(r.p.h, lh * lines.length); y += r.h;
    }
    if (r.id) { if (seen.has(r.id)) err(`the row id "${r.id}" is used twice in ${sh.id}`); seen.add(r.id); }
    if (r.cells.length > 2) err(`a card row has its text and at most one value on the right: | "text" "value"`);
  }
  sh.rows = rows;
}
// How tall a card has to be for its rows: 8pt under the last one, or room for a bottom corner tag and its 8pt margin;
// a multiple of 4.
export function cardHeight(look: Look, s: Shape): number {
  const p = s.p, th = Math.max(12, Math.ceil(num(p['tag.size'], 7) + 4)), foot = p['tag.bl'] || p['tag.br'] ? th + 12 : 8;
  const last = s.rows![s.rows!.length - 1];
  return Math.ceil((last.y + last.h + foot - s.y) / 4) * 4;
}
// How tall a shape's name and second line are, stacked.
export function textBlockOf(text: string | undefined, p: Props, titleSize: number): number {
  const subSize = num(p['sub.size'], 9), subs = p.sub ? p.sub.split('\n').length : 0;
  const lines = text ? text.split('\n').length : 0;
  return lines * Math.round(titleSize * 1.17) + (subs ? subSize + 7 + (subs - 1) * Math.round(subSize * 1.3) : 0);
}

// A table's kicker (the ER "ENTITY" line, UML's «interface») takes this much of the header above the name.
export const TABLE_KICKER = 12;

// Lays out a table box: a header with the title, then rows of cells in columns. The height always follows the rows.
// A cell or a header line with runs ({badge: PK}, {muted: …}) is measured as it is drawn.
export function layoutTable(look: Look, sh: Shape, rows: Row[], minW: number, err: (m: string) => void, warn: (m: string) => void): void {
  const p = sh.p;
  const fs = num(p['cell.size'], 10), font = p['cell.font'] ?? 'mono';
  const rowH = num(p['row.h'], 24), pad = num(p['cell.pad'], 12), gap = num(p['cell.gap'], 16);
  const tsize = num(p['title.size'], 12), tlines = sh.text ? (p['title.caps'] === '1' ? sh.text.toUpperCase() : sh.text).split('\n') : [];
  const kh = sh.text && p.kicker ? TABLE_KICKER : 0;
  const headH = sh.text ? num(p['head.h'], 32) + kh + (tlines.length - 1) * Math.ceil((tsize * 1.25) / 4) * 4 : 0; // each extra line adds a multiple of 4, to stay on the grid
  // the header holds the name, a kicker above it and tag.tr= at its right end; the other corner tags have no place
  if (p.tag || p['tag.bl'] || p['tag.br']) warn(`on a table only tag.tr= is drawn, at the right end of the header; tag=, tag.bl= and tag.br= are left out`);
  if (!sh.text && (p.kicker || p['tag.tr'])) warn(`kicker= and tag.tr= on a table go in its header, so they need the table's name: ${sh.id}: table "name" …`);
  const cellW = (t: string, weight: number) => (needsRuns(look, t) ? runsWidth(look, t, { font, size: fs, weight, color: 'ink', spacing: 0 }) : textWidth(t, fs, font, weight, 0));
  const n = Math.max(0, ...rows.map((r) => r.cells.length));
  const widths: number[] = [];
  // a row with a single cell in a table of several columns runs across the whole width instead of widening column 1
  const spans = (r: Row) => n > 1 && r.cells.length === 1 && r.kind !== 'head';
  for (let j = 0; j < n; j++) widths.push(Math.max(0, ...rows.filter((r) => !spans(r)).map((r) => (r.cells[j] === undefined ? 0 : cellW(r.cells[j], r.kind === 'head' ? 600 : 400)))));
  if (p.align === 'center' && n > 1) { const m = maxOf(widths.slice(1)); for (let j = 1; j < n; j++) widths[j] = m; }
  const spanW = Math.max(0, ...rows.filter(spans).map((r) => cellW(r.cells[0], 400) + pad * 2));
  const colsW = n ? pad * 2 + widths.reduce((a, b) => a + b, 0) + gap * (n - 1) : 0;
  const natural = Math.max(spanW, colsW);
  const tf = p['title.font'] ?? 'sans', tw = num(p['title.weight'], 600), ts = num(p['title.spacing'], 0);
  const lineW = (l: string) => (needsRuns(look, l) ? runsWidth(look, l, { font: tf, size: tsize, weight: tw, color: 'ink', spacing: ts }) : textWidth(l, tsize, tf, tw, ts));
  // the kicker is drawn in capitals unless kicker.caps=0, letter-spaced 0.12em unless kicker.spacing= says otherwise
  const kickerW = kh ? textWidth(p['kicker.caps'] === '0' ? p.kicker! : p.kicker!.toUpperCase(), num(p['kicker.size'], 8), p['kicker.font'] ?? 'mono', num(p['kicker.weight'], 400), num(p['kicker.spacing'], 0.12)) : 0;
  // tag.tr= sits at the right end: a left-aligned name needs room for it once, a centred one on both sides
  const tagW = sh.text && p['tag.tr'] ? (Math.ceil((textWidth(p['tag.tr'], num(p['tag.size'], 7), p['tag.font'] ?? 'mono', 400, num(p['tag.spacing'], 0)) + 12) / 4) * 4 + 8) * (p['title.align'] === 'left' ? 1 : 2) : 0;
  const titleW = sh.text ? Math.max(maxOf(tlines.map(lineW)), kickerW) + pad * 2 + tagW : 0;
  const W = Math.ceil(Math.max(minW, natural, titleW, 48) / 4) * 4;
  if (minW && Math.max(natural, titleW) > minW + 4) warn(`${sh.id} was given a width of ${minW} but its content needs ${W}, so it is drawn ${W} wide; shorten the cells or give it room`);
  if (n) widths[0] += W - colsW; // spare width goes to the first column, so the others sit against the right edge
  const cols: Col[] = [];
  let x = pad;
  for (const w of widths) { cols.push({ x, w }); x += w + gap; }
  let y = sh.y + headH;
  const seen = new Set<string>();
  for (const r of rows) {
    r.y = y; r.h = r.kind === 'rule' ? 0 : num(r.p.h, rowH); y += r.h;
    if (r.id) { if (seen.has(r.id)) err(`the row id "${r.id}" is used twice in ${sh.id}`); seen.add(r.id); }
  }
  sh.w = W; sh.h = Math.max(y - sh.y, rowH);
  sh.rows = rows; sh.cols = cols; sh.headH = headH;
}

export function parseEnd(raw: string): End | null {
  const base = { raw, pt: { x: 0, y: 0 }, dir: null };
  // relative end: one of the numbers carries a "+" (+0,260  +40,-20  -40,+0). Two minus signs are a
  // plain point (-40,-20), since the canvas runs on past 0 in every direction
  let m = /^(\+\d+(?:\.\d+)?),([+-]?\d+(?:\.\d+)?)$/.exec(raw) ?? /^(-\d+(?:\.\d+)?),(\+\d+(?:\.\d+)?)$/.exec(raw);
  if (m) return { ...base, kind: 'rel', rel: { x: +m[1], y: +m[2] } };
  m = /^(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)$/.exec(raw);
  if (m) return { ...base, kind: 'point', pt: { x: +m[1], y: +m[2] } };
  // a point whose y follows an element's top or bottom, or everything above its line, as a shape's or a text's at can
  m = /^(-?\d+(?:\.\d+)?),(below|[A-Za-z_][\w-]*\.(?:top|bottom))(?:([+-])(\d+(?:\.\d+)?))?$/.exec(raw);
  if (m) {
    const below = m[2] === 'below', [id, edge] = below ? ['below', 'bottom'] : m[2].split('.');
    return { ...base, kind: 'point', pt: { x: +m[1], y: 0 }, yAnchor: { id, edge: edge as 'top' | 'bottom', n: m[3] === '-' ? -m[4] : +(m[4] ?? 0), below } };
  }
  // id, id.side, id.side@pos, and for a table row: id.row or id.row.left|right
  m = /^([A-Za-z_][\w-]*)(?:\.([A-Za-z_][\w-]*))?(?:\.(left|right))?(?:@(-?[\d.]+))?$/.exec(raw);
  if (m) {
    const isSide = m[2] !== undefined && m[2] in DIRS;
    if (isSide && m[3]) return null;
    return { ...base, kind: 'shape', id: m[1], row: isSide ? undefined : m[2], side: (isSide ? m[2] : m[3]) as Side | undefined, v: m[4] === undefined ? undefined : +m[4] };
  }
  return null;
}

// The path in the diagram's `look "..."` statement, if it has one.
export function lookPath(src: string): string | undefined {
  const st = parseStatements(src).find((s) => s.toks[0]?.t === 'word' && s.toks[0].v === 'look');
  return st?.toks[1]?.v;
}

// The diagram drawn with another look: its look statement now names `look` (a bundled name, or a
// path to a .look file relative to the diagram). The statement is rewritten where it stands, or added
// at the end when the diagram has none, so every other line keeps its number.
export function withLook(src: string, look: string): string {
  const line = `look ${/^[a-z][a-z0-9-]*$/.test(look) ? look : JSON.stringify(look)}`;
  const lines = src.split(/\r?\n/);
  const sts = parseStatements(src).filter((s) => s.toks[0]?.t === 'word' && s.toks[0].v === 'look');
  if (!sts.length) return src.replace(/\s*$/, '') + '\n' + line + '\n';
  sts.forEach((s, i) => { for (let l = s.line; l <= s.end; l++) lines[l - 1] = l === s.line && i === 0 ? line : ''; });
  return lines.join('\n');
}

// lookIn: the already-parsed look the diagram points to, or null if it could not be found.
// drawIn: a look to draw the diagram in instead of the one it names (the version of its look for the
// editor's theme); the source is left as it is, so line numbers and ids stay those of the diagram.
export function buildScene(src: string, lookIn: Look | null, file = '', drawIn?: Look): Scene {
  const issues: Issue[] = [];
  const err = (line: number, msg: string) => issues.push({ line, level: 'error', msg });
  const warn = (line: number, msg: string) => issues.push({ line, level: 'warn', msg });
  const stmts: Stmt[] = parseStatements(src);

  const lookStmt = stmts.find((s) => s.toks[0]?.v === 'look' && s.toks[0].t === 'word');
  // a bare name is one of the looks that ship with FastDraw, whatever file a caller may have read
  const named = bundledLook(lookStmt?.toks[1]?.v ?? '');
  let look: Look = drawIn ?? named ?? lookIn ?? (lookStmt ? emptyLook() : defaultLook());
  const baseCanvas = look.canvas;
  if (lookStmt && !drawIn) {
    const p = lookStmt.toks[1]?.v;
    if (!p) err(lookStmt.line, `look needs a name or a path, e.g. look sketch or look "./team.look" (named looks: ${BUNDLED_LOOK_NAMES.join(', ')})`);
    else if (!named && !lookIn) err(lookStmt.line, isWebLook(p) ? `the look at ${p} could not be fetched`
      : movedLookUrl(p) ? `the ${p} look no longer ships with FastDraw; it is in ${LOOKS_REPO} on GitHub: look "${movedLookUrl(p)}"`
      : /[\\/]|\.look$/i.test(p) ? `look file not found: ${p}` : `no look named ${p}; named looks: ${BUNDLED_LOOK_NAMES.join(', ')}, or give a path to a .look file`);
    else for (const i of look.issues) issues.push({ ...i, line: lookStmt.line, msg: `${i.msg} (in look, line ${i.line})` });
  }

  const shapes: Shape[] = [], texts: TextEl[] = [], conns: Conn[] = [];
  const ids = new Map<string, 'shape' | 'text' | 'conn'>();
  let canvasLine: number | undefined, canvasSize = false;
  const legends: (() => void)[] = []; // legends with no size of their own, laid out once the content's width is known
  const unplaced: Shape[] = [];
  // shapes and texts with a position, in file order, as an anchored y (at x,below+24) finds them
  const placed: (Box & { id: string })[] = [];
  // below: the lowest bottom of everything written so far (of two at the same height, the later one), a shape's
  // footprint once turned (rotate=) and an icon's caption under it included; id.bottom is the box's own edge
  // lows[i] is the lowest of placed[0..i], kept as each is placed (a box does not change once placed), and byId the first
  // placed with each id, so a page of many lines is placed in one pass
  const lows: (Box & { id: string })[] = [], byId = new Map<string, Box & { id: string }>();
  const place = (e: Box & { id: string }, more: (Box | null)[] = []) => {
    const prev = lows[lows.length - 1];
    let low = e.y + e.h;
    for (const b of more) if (b && b.y + b.h > low) low = b.y + b.h;
    const reach = low > e.y + e.h ? { x: e.x, y: e.y, w: e.w, h: low - e.y, id: e.id } : e;
    placed.push(e); lows.push(!prev || reach.y + reach.h >= prev.y + prev.h ? reach : prev);
    if (!byId.has(e.id)) byId.set(e.id, e);
  };
  const lowest = (upTo = placed.length) => (upTo ? lows[upTo - 1] : undefined);
  // the y an anchor counts from: a bottom edge moved down to the 4pt grid line at or under it, so what follows a
  // text of fractional height stays on the grid; a top edge as it is, so id.top is level with that top
  const edgeY = (ref: Box, edge: string) => (edge === 'top' ? ref.y : Math.ceil((ref.y + ref.h) / 4 - 1e-9) * 4);
  const styleNames = () => [...look.styles.values()];

  for (const st of stmts) {
    const toks = st.toks;
    const first = toks[0];
    if (first.t === 'word' && first.v === 'look') continue;
    if (first.t === 'word' && first.v === 'canvas') {
      // the canvas has no size: the picture is as big as what is drawn. A WxH left from older files is ignored
      canvasLine = st.line;
      // paper= and the page patterns (dots=, grid=, lines=, cross=, iso=, bars=, diag=, graph=, hex= and their gaps) on the diagram's canvas
      // line override the look's background for this diagram
      const bg: Props = {};
      for (const t of toks.slice(1)) {
        if (/^\d+x\d+$/.test(t.v ?? '')) canvasSize = true;
        else if (t.t === 'prop' && CANVAS_KEYS.includes(t.k!)) bg[t.k!] = t.v;
        else err(st.line, `canvas only takes ${CANVAS_KEYS.map((k) => k + '=').join(', ')}; remove ${t.t === 'prop' ? t.k + '=' : t.v}`);
      }
      if (Object.keys(bg).length) look = { ...look, canvas: { ...look.canvas, ...bg } };
      continue;
    }
    let i = 0;
    let id: string | undefined;
    if (first.t === 'word' && first.v.endsWith(':') && first.v.length > 1) { id = first.v.slice(0, -1); i = 1; }
    const opIdx = toks.findIndex((t) => t.t === 'word' && (t.v === '->' || t.v === '--' || t.v === '<->'));
    const register = (kind: 'shape' | 'text' | 'conn', auto: string): string => {
      const finalId = id ?? `_${auto}${st.line}`;
      if (ids.has(finalId)) err(st.line, `the id "${finalId}" is already used; ids must be unique`);
      ids.set(finalId, kind);
      return finalId;
    };

    if (opIdx >= 0) {
      const aTok = toks[opIdx - 1], bTok = toks[opIdx + 1];
      if (!aTok || opIdx - 1 < i || !bTok) { err(st.line, 'a connector needs something on both sides, e.g. a -> b'); continue; }
      const a = parseEnd(aTok.v), b = parseEnd(bTok.v);
      if (!a || !b) { err(st.line, `cannot read the connector end "${!a ? aTok.v : bTok.v}"; use an id, id.side, id.side@pos, id@pos or x,y`); continue; }
      for (const e of [a, b]) if (e.yAnchor?.below) e.yAnchor.upTo = placed.length;
      const op = toks[opIdx].v;
      const over: Props = {};
      let text: string | undefined;
      for (const t of toks.slice(opIdx + 2)) {
        if (t.t === 'str') text = text ?? t.v;
        else if (t.t === 'prop') over[t.k!] = t.v;
        else err(st.line, `unexpected word "${t.v}" after the connector; properties look like key=value`);
      }
      // a plain -- that ends on a table row is a relationship: right-angled, not a slanted line
      const styleName = over.style ?? (op === '--' ? (a.row || b.row ? 'relation' : 'line') : 'arrow');
      const style = look.styles.get(styleName);
      if (!style || style.kind !== 'line') {
        err(st.line, `"${styleName}" is not a line style in the look; line styles: ${nameList(styleNames().filter((s) => s.kind === 'line').map((s) => s.name))}`);
        continue;
      }
      const p = { ...style.props, ...over };
      if (p.route && !['ortho', 'straight', 'curve'].includes(p.route)) err(st.line, `route=${p.route} is not a route; use ortho, straight or curve`);
      if (over.rotate !== undefined) warn(st.line, 'rotate= does nothing on a line; it follows the things it joins');
      // -> and <-> put the style's head on the line; head= and tail= on the statement choose any marker for either end
      const styleHead = style.props.head && style.props.head !== 'none' ? style.props.head : 'arrow';
      // a style made for plain lines (head=none: a rule, a lifeline) never grows a head, even when written with ->
      const plain = style.props.head === 'none' && styleName !== 'line';
      const headM = over.head ?? (op === '--' || plain ? 'none' : styleHead);
      const tailM = over.tail ?? (op === '<->' ? headM : op === '--' ? 'none' : style.props.tail ?? 'none');
      for (const mk of [headM, tailM]) if (!MARKERS.includes(mk)) err(st.line, `"${mk}" is not an end marker; use one of: ${MARKERS.join(', ')}`);
      const ok = (mk: string) => (MARKERS.includes(mk) ? mk : 'arrow');
      conns.push({
        id: register('conn', 'c'), line: st.line, style: styleName, p, a, b, pts: [],
        head: headM !== 'none', tail: tailM !== 'none', headM: ok(headM), tailM: ok(tailM),
        ortho: (p.route ?? 'ortho') === 'ortho', curve: p.route === 'curve', ushape: false, text,
      });
      continue;
    }

    const kindTok = toks[i++];
    if (!kindTok || kindTok.t !== 'word') { err(st.line, 'expected: id: style "text" at x,y'); continue; }
    let style = look.styles.get(kindTok.v);
    if (!style || style.kind === 'line') {
      err(st.line, `unknown style "${kindTok.v}"; available: ${nameList(styleNames().filter((s) => s.kind !== 'line').map((s) => s.name))}`);
      continue;
    }
    let text: string | undefined, at: Pt | undefined, size: { w: number; h: number } | undefined, autoH = false;
    let anchor: { ref: string; n: number } | undefined, yBase: number | undefined, yRef: string | undefined;
    const over: Props = {};
    const rows: Row[] = [];
    for (; i < toks.length; i++) {
      const t = toks[i];
      if (t.t === 'word' && (t.v === '|' || t.v === '|=')) { rows.push({ kind: t.v === '|' ? 'row' : 'head', cells: [], vals: [], p: {}, y: 0, h: 0 }); continue; }
      const row = rows[rows.length - 1];
      if (row) {
        // everything after a "|" belongs to that row: an optional id, then one "text" per column
        if (t.t === 'str') row.cells.push(t.v);
        else if (t.t === 'prop') row.p[t.k!] = t.v;
        else if (t.v === '---' && !row.cells.length && !row.id) row.kind = 'rule';
        else if (!row.id && !row.cells.length && /^[A-Za-z_][\w-]*$/.test(t.v) && !(t.v in DIRS)) row.id = t.v;
        else if (/^([+-]?\d*\.?\d+(,[+-]?\d*\.?\d+){0,2}|_)$/.test(t.v)) row.vals.push(t.v); // a number, a pair (3,40), a triple (x,y,radius), or _ for no value
        else err(st.line, `unexpected word "${t.v}" in a table row; a row is: | id "cell" "cell" (the id is optional, and cannot be top, bottom, left or right)`);
        continue;
      }
      if (t.t === 'str') text = text ?? t.v;
      else if (t.t === 'prop') over[t.k!] = t.v;
      else if (t.v === 'at') {
        const v = toks[++i]?.v ?? '';
        const m = /^(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)$/.exec(v);
        // y may follow something drawn above: below+24, or an element's top or bottom (fig1.top+24, intro.bottom+16)
        const r = /^(-?\d+(?:\.\d+)?),(below|[A-Za-z_][\w-]*\.(?:top|bottom))(?:([+-])(\d+(?:\.\d+)?))?$/.exec(v);
        if (m) at = { x: +m[1], y: +m[2] };
        else if (r) { at = { x: +r[1], y: NaN }; anchor = { ref: r[2], n: r[3] === '-' ? -r[4] : +(r[4] ?? 0) }; }
        else err(st.line, 'after "at" write the position as x,y with no space, e.g. at 40,240 (or at 40,below+24 to start 24pt under the element above)');
      } else if (/^\d+(\.\d+)?x(\d+(\.\d+)?|auto)$/.test(t.v)) {
        // WxAuto: a card's height follows its rows
        const [w, h] = t.v.split('x'); size = { w: +w, h: h === 'auto' ? 0 : +h }; autoH = h === 'auto';
      } else err(st.line, `unexpected word "${t.v}"; properties look like key=value and text goes in "quotes"`);
    }
    let base = style.props;
    let styleName = style.name;
    if (over.style) {
      const s2 = look.styles.get(over.style);
      if (!s2 || s2.kind !== style.kind) err(st.line, `style=${over.style} is not a ${style.kind} style in the look`);
      else { base = { ...base, ...s2.props }; styleName = s2.name; }
    }
    const p = { ...base, ...over };
    // an anchored y: the element's top sits n points under everything written above it in the file (below), or under or
    // over an element's top or bottom. Only what is already placed can be an anchor, so the file reads top to bottom.
    // yBase is the y the number counts from, kept for the editor, which rewrites the number when the element moves.
    if (at && anchor) {
      const [rid, edge] = anchor.ref === 'below' ? [null, 'bottom'] : anchor.ref.split('.');
      const ref = rid === null ? lowest() : byId.get(rid);
      if (!ref) {
        err(st.line, rid === null ? 'at x,below has nothing above it to follow; give the first element a number: at 40,40'
          : shapes.some((o) => o.id === rid) || texts.some((o) => o.id === rid) ? `${rid} has no position of its own (no at x,y), so nothing can be placed from it`
          : `${rid} is not an element written above this line; an anchor must come first in the file`);
        at = { x: at.x, y: 0 };
      } else {
        // a text's "at" is its baseline: its top is one type size higher
        const top = style.kind === 'text' ? num(p.size, 12) : 0;
        yBase = edgeY(ref, edge) + top; yRef = ref.id;
        at = { x: at.x, y: yBase + anchor.n };
      }
    }
    if (style.kind === 'text') {
      if (!at) { err(st.line, 'text needs a position: at x,y'); continue; }
      const fs = num(p.size, 12);
      let lines = (text ?? '').split('\n');
      const t2 = p.caps === '1' ? (text ?? '').toUpperCase() : text ?? '';
      // a line with runs or a chip is as wide as it is drawn; a plain one gets the usual generous guess
      const runBase = { font: p.font ?? 'sans', size: fs, weight: num(p.weight, 400), color: p.color ?? 'ink', spacing: num(p.spacing, 0) };
      const measure = (l: string) => (needsRuns(look, l, p) ? runsWidth(look, l, runBase, p) : textWidth(l, fs, p.font ?? 'sans', num(p.weight, 400), num(p.spacing, 0)));
      let w = maxOf(lines.map(measure));
      // width=W makes a text box: "at" is its left end, its lines wrap to W and align= places them in it
      const box = num(p.width, 0) > 0 ? num(p.width, 0) : 0;
      let wrapped: string[] | undefined;
      if (p.width !== undefined && !box) err(st.line, `width=${p.width}: a text box's width is a number of points, e.g. width=240`);
      if (p.align !== undefined && !['left', 'center', 'right'].includes(p.align)) err(st.line, `align=${p.align}: a text lines up left, center or right`);
      // the lines break where the drawn words reach the box's edge, measured in the look's own font
      const drawn = (l: string) => (needsRuns(look, l, p) ? runsWidth(look, l, runBase, p) : measureText(look, l, fs, p.font ?? 'sans', num(p.weight, 400), num(p.spacing, 0)));
      if (box) {
        wrapped = wrapLines(t2, box, drawn); lines = wrapped; w = box;
        // a word or a styled run wider than the box keeps a line to itself and is drawn past the box's edge
        const widest = maxOf(wrapped.map(drawn));
        if (widest > box + 0.5) warn(st.line, `a word or styled run in this text is wider than width=${box}; make it at least width=${Math.ceil(widest / 4) * 4}`);
      }
      else if (p.align !== undefined && p.align !== 'left') warn(st.line, `align= lines a text up inside its box; give it a width (width=240), or move its at point with anchor=${p.align === 'center' ? 'middle' : 'end'}`);
      if (box && p.anchor !== undefined && p.anchor !== 'start') warn(st.line, `anchor= does nothing on a text box (width=): its at point is the left end; use align=${p.anchor === 'middle' ? 'center' : 'right'}`);
      const anchor = box ? 'start' : p.anchor ?? 'start';
      const x = anchor === 'middle' ? at.x - w / 2 : anchor === 'end' ? at.x - w : at.x;
      const th = fs * 1.3 * lines.length;
      // rotate= turns the text clockwise about its "at" point: -90 reads upwards, 90 downwards, any angle between
      if (p.rotate !== undefined && !isFinite(+p.rotate)) err(st.line, `rotate=${p.rotate}: an angle in degrees, turning clockwise (rotate=-90 reads upwards)`);
      const rot = num(p.rotate, 0);
      const dx = x - at.x; // where the text starts, measured along its own baseline
      // dy= draws the text lower than its "at" point (higher when negative), along its own up and down; "at" stays
      // what the file says, so moving the text in the editor writes the same kind of number back
      if (p.dy !== undefined && !isFinite(+p.dy)) err(st.line, `dy=${p.dy}: how many points lower the text is drawn, e.g. dy=6`);
      const drop = num(p.dy, 0);
      const flat = { x, y: at.y - fs + drop, w, h: th };
      const bx = rot === -90 ? { x: at.x - fs + drop, y: at.y - dx - w, w: th, h: w } : rot === 90 ? { x: at.x - th + fs - drop, y: at.y + dx, w: th, h: w }
        : turnOf(p) ? turnedBox(flat, at, turnOf(p)) : flat;
      // frame: the text's box before it is turned, which the editor draws turned
      texts.push({ id: register('text', 't'), line: st.line, style: styleName, p, text: t2, ax: at.x, ay: at.y, ...bx, ...(wrapped ? { lines: wrapped } : {}), ...(turnOf(p) ? { frame: flat } : {}), ...(yBase !== undefined ? { yBase, yRef } : {}) });
      place(texts[texts.length - 1]);
      continue;
    }
    if (!size && p.size) { const m = /^(\d+(?:\.\d+)?)x(\d+(?:\.\d+)?|auto)$/.exec(p.size); if (m) { size = { w: +m[1], h: m[2] === 'auto' ? 0 : +m[2] }; autoH = m[2] === 'auto'; } }
    const size0 = size;
    size = size ?? { w: 120, h: 48 };
    const sh: Shape = {
      id: register('shape', 's'), line: st.line, style: styleName, p, shape: p.shape ?? 'rect', text,
      back: p.layer === 'back' || p.layer === 'page', x: at?.x ?? 0, y: at?.y ?? 0, w: size.w, h: size.h,
    };
    // bottom= puts the shape's bottom edge at an element written above: a sheet behind a section is written after
    // it, from its first line down to its last (bottom=below+40), and grows with it
    let bottomSet = false;
    if (over.bottom !== undefined) {
      const m = /^(below|[A-Za-z_][\w-]*\.(?:top|bottom))(?:([+-])(\d+(?:\.\d+)?))?$/.exec(over.bottom);
      const [rid, edge] = !m ? [null, ''] : m[1] === 'below' ? [null, 'bottom'] : m[1].split('.');
      const ref = !m ? undefined : rid === null ? lowest() : byId.get(rid);
      if (!m) err(st.line, `bottom=${over.bottom}: the shape's bottom edge follows an element above it, e.g. bottom=below+40 or bottom=intro.bottom+24`);
      else if (!at) err(st.line, `bottom= needs the shape's own position: at x,y`);
      else if (!ref) err(st.line, rid === null ? 'bottom=below has nothing above it to follow' : `${rid} is not an element written above this line; an anchor must come first in the file`);
      else {
        const base = edgeY(ref, edge), n = m[2] === '-' ? -m[3] : +(m[3] ?? 0);
        if (base + n <= sh.y) err(st.line, `bottom=${over.bottom} is at y=${base + n}, not under the shape's top (y=${sh.y})`);
        else { sh.h = base + n - sh.y; sh.hBase = base; sh.hRef = ref.id; bottomSet = true; }
      }
    }
    const hBottom = bottomSet ? sh.h : NaN;
    const standIn = iconStandIn(look, p.icon);
    if (standIn) warn(st.line, `icon ${p.icon} is one of the look's icon files (${iconSources(look, p.icon)}), which could not be loaded here, so the built-in icon ${standIn} is drawn in its place`);
    // the local editor leaves the full icon set out: the icon exists, so this is not a mistake in the file
    else if (p.icon && !look.icons.has(p.icon) && !look.images.has(p.icon) && leftOutIcon(p.icon)) warn(st.line, `icon ${p.icon} is in the full icon set, which this editor leaves out, so it is not drawn here; the editor at fastdraw.dev draws it`);
    else if (p.icon && p.icon !== 'none' && !look.icons.has(p.icon) && !look.images.has(p.icon)) {
      const every = [...look.images.keys(), ...look.icons.keys()];
      // a look that hides the built-in icons suggests only its own, when it has some
      const own = look.hideBuiltIns ? [...new Set(every.filter((n) => !isBuiltIn(look, n)))] : [];
      const all = own.length ? own : every;
      // name the closest ones first: a team's folder can hold hundreds
      const near = all.filter((n) => iconMatches(n, p.icon) || (n.length > 2 && p.icon.includes(n))), list = [...new Set([...near, ...all])].slice(0, 40);
      const folder = look.iconDirs.length && !look.images.size ? ` (the look's icon folder ${look.iconDirs.join(', ')} could not be read here)` : '';
      err(st.line, `there is no icon called "${p.icon}"${folder}; the look has: ${list.join(', ')}${all.length > list.length ? `, and ${all.length - list.length} more (run "fastdraw icons" to see them all)` : ''}`);
    }
    if (p['icon.width'] !== undefined && !(Number(p['icon.width']) > 0 && Number(p['icon.width']) <= 8)) err(st.line, `icon.width=${p['icon.width']}: the icon's line thickness in points, a number from 0.5 to 8 (e.g. icon.width=2)`);
    if (p['icon.style'] !== undefined && !['outline', 'solid', 'duotone'].includes(p['icon.style'])) err(st.line, `icon.style=${p['icon.style']}: an icon is drawn as an outline (the default), filled in one colour (icon.style=solid), or as an outline over a light tint (icon.style=duotone)`);
    else if ((p['icon.style'] === 'solid' || p['icon.style'] === 'duotone') && p.icon && p.icon !== 'none' && (look.icons.has(p.icon) || look.images.has(p.icon)) && !isBuiltIn(look, p.icon)) warn(st.line, `icon ${p.icon} is the look's own, with no ${p['icon.style']} version (only the built-in icons have one), so it is drawn as it is; drop icon.style=${p['icon.style']}`);
    if (p['icon.pos'] && !['left', 'top', 'corner'].includes(p['icon.pos'])) err(st.line, `icon.pos=${p['icon.pos']}: an icon sits left of the text, on top of it, or in the top-left corner as a tab (icon.pos=left, icon.pos=top or icon.pos=corner)`);
    if (p.rotate !== undefined && !isFinite(+p.rotate)) err(st.line, `rotate=${p.rotate}: an angle in degrees; the shape turns clockwise about its middle (e.g. rotate=45)`);
    for (const k of ['color', 'weight', 'font', 'italic']) if (over[k] !== undefined) warn(st.line, `${k}= does nothing on a shape; its text is set with title.${k}= (and sub.${k}= for the second line)`);
    if (sh.shape === 'polygon') {
      // points are written relative to the element's position; a given WxH stretches them to fit
      const rel = (p.points ?? '').split(';').filter(Boolean).map((q) => { const [x, y] = q.split(',').map(Number); return { x, y }; });
      if (rel.length < 2 || rel.some((q) => isNaN(q.x) || isNaN(q.y))) err(st.line, 'a polygon needs its corners: points=x,y;x,y;x,y measured from its "at" position, e.g. points=60,0;120,100;0,100');
      else {
        const nw = maxOf(rel.map((q) => q.x)), nh = maxOf(rel.map((q) => q.y));
        if (rel.some((q) => q.x < 0 || q.y < 0)) err(st.line, 'polygon points cannot be negative; they are measured from the "at" position, which is the top-left of the shape');
        if (!size0) { sh.w = nw; sh.h = nh; }
        const kx = nw ? sh.w / nw : 1, ky = nh ? sh.h / nh : 1;
        sh.poly = rel.map((q) => ({ x: Math.round((sh.x + q.x * kx) * 100) / 100, y: Math.round((sh.y + q.y * ky) * 100) / 100 }));
      }
    }
    if (sh.shape === 'arc') for (const k of ['from', 'to', 'inner']) if (p[k] !== undefined && isNaN(+p[k])) err(st.line, `${k}=${p[k]} must be a number (from= and to= are degrees clockwise from the top; inner= is 0 to 1)`);
    if (sh.shape === 'table') layoutTable(look, sh, rows, size0?.w ?? 0, (m) => err(st.line, m), (m) => warn(st.line, m));
    else if (sh.shape === 'chart') {
      sh.rows = rows;
      if (!size0) err(st.line, 'a chart needs a size for its plot area: at x,y WxH');
      for (const k of ['step', 'xstep']) if (p[k] !== undefined && !(Number(p[k]) > 0)) err(st.line, `${k}=${p[k]} must be a number above 0`);
      for (const k of ['x', 'y']) { const m = /^(-?[\d.]+)\.\.(-?[\d.]+)$/.exec(p[k] ?? ''); if (m && !(+m[2] > +m[1])) err(st.line, `${k}=${p[k]} must run upwards, e.g. ${k}=0..100`); }
      const n = p.x && !/^-?[\d.]+\.\.-?[\d.]+$/.test(p.x) ? p.x.split(',').length : 0;
      for (const r of rows) {
        if (!r.id || !SERIES.includes(r.id)) err(st.line, `a chart row starts with the kind of series: ${SERIES.join(', ')}; e.g. | bars "Revenue" 42 61 75`);
        else if (!r.vals.length) err(st.line, `the ${r.id} series ${r.cells[0] ? `"${r.cells[0]}" ` : ''}has no numbers; write them after the name: | ${r.id} "Name" 42 61 75`);
        else if (n && r.vals.length !== n && !r.vals[0].includes(',')) warn(st.line, `the ${r.id} series ${r.cells[0] ? `"${r.cells[0]}" ` : ''}has ${r.vals.length} values but x= names ${n} categories`);
      }
    }
    else if (rows.length && (sh.shape === 'legend' || sh.shape === 'icon')) err(st.line, `rows (the parts starting with "|") only work on a box, a table or a chart; "${styleName}" is not one`);
    else if (rows.length) {
      // a card is a box: its rows are laid out in a rectangle. Another outline (a diamond, a look's drum-shaped
      // store) gets them in its box all the same, so moving a diagram to another look never stops it drawing.
      if (sh.shape !== 'rect') warn(st.line, `rows (the parts starting with "|") are laid out in the box of ${sh.id}, but this look draws "${styleName}" as a ${sh.shape}; use a box style such as node for a card`);
      layoutCard(sh, rows, look, (m) => err(st.line, m));
      if (autoH) { sh.h = cardHeight(look, sh); sh.autoH = true; }
    }
    // a table and a legend already take their height from what is in them; nothing else has rows to grow to
    if (autoH && !sh.autoH && !bottomSet && sh.shape !== 'table' && sh.shape !== 'legend') { err(st.line, `${size!.w}xauto: an auto height is for a card, a box with rows (| "text") that it grows to fit; give ${sh.id} a height, e.g. ${size!.w}x64`); sh.h = 48; }
    // what lays out its contents sets its own height after bottom= did (a legend's comes later still)
    if (bottomSet && (sh.h !== hBottom || sh.shape === 'legend')) {
      err(st.line, `bottom=${over.bottom} does nothing on ${sh.id}: a Wxauto card with rows, a table, a legend and a polygon with no size take their height from what is in them; leave bottom= out`);
      sh.hBase = sh.hRef = undefined;
    }
    if (sh.shape === 'legend') {
      // one statement lays out a whole legend: every style="label" pair is an entry
      const adhoc = (k: string) => /^(swatch|dot|line|box|ring|dash)\.(.+)$/.exec(k);
      const like = (k: string) => /^like\.(.+)$/.exec(k);
      let entries = Object.entries(over).filter(([k]) => k !== 'style' && (look.styles.has(k) || adhoc(k) || like(k)));
      for (const [k] of entries) {
        const m = adhoc(k);
        if (m && (m[1] === 'swatch' || m[1] === 'dot') && m[2] === 'paper') warn(st.line, `${k} is filled with the colour of the page, so it cannot be seen; ${m[1] === 'dot' ? 'ring' : 'box'}.ink draws an outline instead`);
      }
      // like.id: a sample drawn as that shape or line is drawn, dash, outline and all, found once every element is read
      const liked = new Map<string, { kind: Kind; sample: number; props: Props }>();
      const resolveLikes = () => {
        for (const [k] of entries) {
          const m = like(k);
          if (!m) continue;
          const c = conns.find((o) => o.id === m[1]), s = shapes.find((o) => o.id === m[1] && o !== sh);
          if (c) {
            // the sample is a short straight line, so the line's route does not apply; its head is the one it draws
            const { route: _route, ...rest } = c.p;
            liked.set(k, { kind: 'line', sample: 28, props: { ...rest, head: c.head ? c.headM : 'none' } });
          } else if (s && s.shape !== 'legend') {
            const shape = s.shape === 'ellipse' ? 'dot' : s.shape === 'diamond' ? 'diamond' : 'rect';
            liked.set(k, { kind: 'shape', sample: shape === 'diamond' ? 22 : 14, props: { ...s.p, shape } });
          } else warn(st.line, `${k}: there is no shape or line with the id "${m[1]}" for this legend entry to copy`);
        }
        entries = entries.filter(([k]) => !like(k) || liked.has(k));
      };
      const fs = num(p['item.size'], 8.5), font = p['item.font'] ?? 'sans';
      const titled = (p.title ?? 'none') !== 'none';
      const layout = (W: number) => {
      const items: LegendItem[] = entries.map(([k, label]): LegendItem => {
        const lk = liked.get(k);
        if (lk) return { style: k, kind: lk.kind, label, x: 0, baseline: 0, sample: lk.sample, props: lk.props };
        const m = adhoc(k);
        if (m) {
          // an entry for something that is not a style of the look: a colour swatch, a dot or a line, filled or
          // outlined (box, ring), or a dashed line
          const c = m[2];
          if (m[1] === 'line' || m[1] === 'dash') return { style: k, kind: 'line', label, x: 0, baseline: 0, sample: 28, props: { stroke: c, sw: '1.6', head: 'none', ...(m[1] === 'dash' ? { dash: '4,3' } : {}) } };
          const props: Props = m[1] === 'dot' ? { shape: 'dot', fill: c, stroke: 'none' } : m[1] === 'ring' ? { shape: 'dot', fill: 'none', stroke: c } : m[1] === 'box' ? { shape: 'rect', fill: 'none', stroke: c, radius: '2' } : { shape: 'rect', fill: c, stroke: 'none', radius: '2' };
          return { style: k, kind: 'shape', label, x: 0, baseline: 0, sample: 14, props };
        }
        const st = look.styles.get(k)!;
        const sample = st.kind === 'line' ? 28 : st.kind === 'text' ? 16 : st.props.shape === 'diamond' ? 22 : 14;
        return { style: k, kind: st.kind, label, x: 0, baseline: 0, sample };
      });
      const widths = items.map((it) => it.sample + 6 + textWidth(it.label, fs, font, 400, 0));
      const rows: number[][] = [[]];
      let run = 0;
      widths.forEach((w, i) => {
        const row = rows[rows.length - 1];
        if (row.length && run + 20 + w > W) { rows.push([i]); run = w; } else { run += (row.length ? 20 : 0) + w; row.push(i); }
      });
      const first = sh.y + (titled ? 40 : 20);
      rows.forEach((row, r) => {
        const sum = row.reduce((a, i) => a + widths[i], 0);
        const gap = rows.length === 1 && row.length > 1 ? Math.min(64, Math.max(20, (W - sum) / (row.length - 1))) : 24;
        let x = sh.x;
        for (const i of row) { items[i].x = Math.round(x); items[i].baseline = first + r * 20; x += widths[i] + gap; }
      });
      sh.w = W; sh.h = (titled ? 40 : 20) + (rows.length - 1) * 20 + 12;
      sh.legend = items;
      };
      // every legend is laid out once the whole file is read, so like.id can name an element written after it
      if (size0) legends.push(() => { resolveLikes(); layout(sh.w); });
      else legends.push(() => {
        resolveLikes();
        // as wide as the rest of the drawing, measured from the legend's own left edge
        const rights = [...shapes.filter((o) => o.shape !== 'legend').map((o) => o.x + o.w), ...texts.map((t) => t.x + t.w),
          ...conns.flatMap((c) => [c.a, c.b].filter((e) => e.kind === 'point').map((e) => e.pt.x))]; // rules and axes drawn between free points
        layout(rights.length ? Math.max(200, Math.round((maxOf(rights) - sh.x) / 4) * 4) : 920);
      });
      if (!entries.length) warn(st.line, 'this legend has no entries; add style="what it means" for each style, e.g. focal="The main service"');
    }
    if (!at) unplaced.push(sh);
    else if (sh.shape !== 'legend') place(sh, [footprint(sh), captionFootprint(sh)]);
    if (yBase !== undefined) { sh.yBase = yBase; sh.yRef = yRef; }
    shapes.push(sh);
  }

  for (const l of legends) l();

  // a connector's anchored points (84,fig4.top+316), now that every element has its place
  for (const c of conns) for (const e of [c.a, c.b]) {
    if (!e.yAnchor) continue;
    const { id, upTo, below } = e.yAnchor;
    const ref = below ? lowest(upTo) : byId.get(id);
    if (!ref) { err(c.line, below ? `${e.raw}: nothing is written above this line to follow` : `${id} in ${e.raw} is not an element with a position; a point can follow the top or bottom of a box or a text`); continue; }
    e.pt = { x: e.pt.x, y: edgeY(ref, e.yAnchor.edge) + e.yAnchor.n };
    e.yAnchor.ref = ref.id;
  }

  // Fallback placement for shapes with no position: a row under everything else.
  if (unplaced.length) {
    const placed = shapes.filter((s) => !unplaced.includes(s));
    let x = 40;
    const y = placed.length ? maxOf(placed.map((s) => s.y + s.h)) + 40 : 40;
    for (const s of unplaced) {
      s.x = x; s.y = y; x += s.w + 40;
      warn(s.line, `${s.id} has no position ("at x,y"); it was dropped in a row at ${s.x},${s.y}`);
    }
  }

  // ---- connector resolution -------------------------------------------------
  const shapeById = new Map<string, Box & { shape?: string }>();
  for (const s of shapes) shapeById.set(s.id, s);
  // a turned shape's turn; a line on a turned text meets the box around it, as for any text
  const turnById = new Map(shapes.filter((s) => turnOf(s.p)).map((s) => [s.id, turnOf(s.p)]));
  for (const t of texts) shapeById.set(t.id, { x: t.x - 4, y: t.y - 2, w: t.w + 8, h: t.h + 4 });
  const connById = new Map(conns.map((c) => [c.id, c]));
  const rowsById = new Map(shapes.filter((s) => s.rows).map((s) => [s.id, s.rows!]));
  // what an end attaches to: the whole shape, or one row of a table
  const tgt = (e: End): Box & { shape?: string } => {
    const S = shapeById.get(e.id!)!;
    const r = e.row ? rowsById.get(e.id!)?.find((q) => q.id === e.row) : undefined;
    // a wrapped card row is met level with its first line, beside the words it begins with
    return r ? { x: S.x, y: r.y, w: S.w, h: r.lines ? r.lh! : r.h } : S;
  };
  const sideKey = (e: End) => `${e.id}${e.row ? '.' + e.row : ''}|${e.side}`;
  // the turn (rotate=) of the shape an end is on, about the shape's middle; null when it is not turned
  const turnAt = (e: End): { c: Pt; deg: number } | null => {
    const deg = e.kind === 'shape' ? turnById.get(e.id!) : undefined;
    return deg ? { c: mid(shapeById.get(e.id!)!), deg } : null;
  };
  // a step (dx,dy) as the turned shape of end e sees it
  const turnBack = (e: End, r: Pt): Pt => { const t = turnAt(e); return t ? turnPt(r, { x: 0, y: 0 }, -t.deg) : r; };
  // box b as the turned shape of end e sees it: the same size, its middle turned back about the shape's
  const seenFrom = (e: End, b: Box | null): Box | null => {
    const t = turnAt(e);
    if (!t || !b) return b;
    const m = turnPt(mid(b), t.c, -t.deg);
    return { x: m.x - b.w / 2, y: m.y - b.h / 2, w: b.w, h: b.h };
  };
  const done = new Set<Conn>();
  const bad = new Set<Conn>();

  for (const c of conns) for (const e of [c.a, c.b]) {
    if (e.kind !== 'shape') continue;
    if (shapeById.has(e.id!)) {
      if (e.row && !rowsById.get(e.id!)?.some((r) => r.id === e.row)) {
        const have = (rowsById.get(e.id!) ?? []).filter((r) => r.id).map((r) => r.id);
        err(c.line, `${e.raw}: "${e.id}" has no row called "${e.row}"${have.length ? `; its rows: ${have.join(', ')}` : ' (only a table or a card has rows; a side is top, bottom, left or right)'}`);
        bad.add(c);
      }
      continue;
    }
    if (connById.has(e.id!)) {
      e.kind = 'conn';
      if (e.side) { err(c.line, `${e.raw}: "${e.id}" is a line, so it has no sides; use ${e.id}@position`); bad.add(c); }
      if (e.v === undefined) e.v = 0.5;
    } else { err(c.line, `connector refers to "${e.id}", which does not exist`); bad.add(c); }
  }
  for (const c of conns) if (c.a.kind === 'rel' && c.b.kind === 'rel') { err(c.line, 'only one end of a connector can be relative (+dx,+dy)'); bad.add(c); }

  const taken: [Pt, Pt][] = []; // segments already routed, so detours can keep off them
  const resolvePass = (batch: Conn[]) => {
    const boxOf = (e: End): Box | null => {
      if (e.kind === 'shape') return tgt(e);
      if (e.kind === 'point') return { x: e.pt.x, y: e.pt.y, w: 0, h: 0 };
      if (e.kind === 'conn') { e.pt = pointAlong(connById.get(e.id!)!, e.v!); return { x: e.pt.x, y: e.pt.y, w: 0, h: 0 }; }
      return null;
    };
    // sides (an end on a turned shape picks its side as the shape sees the other end, turned back with it)
    for (const c of batch) {
      const ba = boxOf(c.a), bb = boxOf(c.b);
      const relSide = (r: Pt): Side => (Math.abs(r.y) >= Math.abs(r.x) ? (r.y >= 0 ? 'bottom' : 'top') : r.x >= 0 ? 'right' : 'left');
      // a table row is reached from the left or right edge of the table, whichever faces the other end
      const rowSide = (me: Box, other: Box | null, rel: Pt): Side => ((other ? cx(other) >= cx(me) : rel.x >= 0) ? 'right' : 'left');
      if (c.a.kind === 'shape' && !c.a.side) {
        const ob = seenFrom(c.a, bb), rel = c.b.rel && turnBack(c.a, c.b.rel);
        c.a.side = c.a.row ? rowSide(ba!, ob, rel ?? { x: 0, y: 0 }) : ob ? autoSides(ba!, ob)[0] : relSide(rel!);
        c.a.fanned = true;
      }
      if (c.b.kind === 'shape' && !c.b.side) {
        const back = turnBack(c.b, c.a.rel ? { x: -c.a.rel.x, y: -c.a.rel.y } : { x: 0, y: 0 }), ob = seenFrom(c.b, ba);
        c.b.side = c.b.row ? rowSide(bb!, ob, back) : ob ? autoSides(ob, bb!)[1] : relSide(back);
        c.b.fanned = true;
      }
    }
    // fan-out of ends that share a side and have no explicit position
    const groups = new Map<string, { c: Conn; e: End; o: End }[]>();
    for (const c of batch) for (const [e, o] of [[c.a, c.b], [c.b, c.a]] as [End, End][]) {
      if (e.kind !== 'shape' || e.v !== undefined) continue;
      const k = sideKey(e);
      if (!groups.has(k)) groups.set(k, []);
      groups.get(k)!.push({ c, e, o });
    }
    const frac = new Map<End, number>();
    const single = new Set<End>();
    for (const [k, g] of groups) {
      const horiz = k.endsWith('top') || k.endsWith('bottom');
      const ref = (e: End, o: End) => { const b = seenFrom(e, boxOf(o)); return b ? (horiz ? cx(b) : cy(b)) : 0; };
      if (g.length === 1) { frac.set(g[0].e, 0.5); single.add(g[0].e); continue; }
      const order = g.map((m, idx) => ({ m, idx, r: ref(m.e, m.o) })).sort((p, q) => byNumber(p.r, q.r) || p.idx - q.idx);
      order.forEach((o, n) => frac.set(o.m.e, (n + 1) / (g.length + 1)));
    }
    for (const c of batch) {
      for (const e of [c.a, c.b]) {
        if (e.kind === 'shape') {
          const S = tgt(e);
          e.pt = sidePoint(S, e.side!, e.v, frac.get(e) ?? 0.5);
          e.dir = DIRS[e.side!];
          if (e.v !== undefined && e.v > 1) {
            const horiz = e.side === 'top' || e.side === 'bottom';
            const lo = horiz ? S.x : S.y, hi = horiz ? S.x + S.w : S.y + S.h;
            if (e.v < lo || e.v > hi) warn(c.line, `${e.raw}: ${e.v} is outside the ${e.side} side of ${e.id}, which runs from ${lo} to ${hi}; the end was moved to the nearest point`);
          }
          const t = turnAt(e);
          if (t) {
            // the point turns with the shape; a right-angled line leaves along whichever way is nearest the turned side
            const q = turnPt(e.pt, t.c, t.deg), d = turnPt(e.dir, { x: 0, y: 0 }, t.deg);
            e.pt = { x: Math.round(q.x), y: Math.round(q.y) };
            const ax = Math.abs(Math.round(d.x * 1e6)), ay = Math.abs(Math.round(d.y * 1e6));
            e.dir = !c.ortho ? d : ax >= ay ? { x: Math.sign(d.x), y: 0 } : { x: 0, y: Math.sign(d.y) };
          }
        }
      }
      // keep a lone connector straight when the two things line up
      const a = c.a, b = c.b;
      const opposing = a.dir && b.dir && a.dir.x === -b.dir.x && a.dir.y === -b.dir.y;
      if (a.kind === 'shape' && b.kind === 'shape' && opposing && !turnAt(a) && !turnAt(b)) {
        const A = tgt(a), B = tgt(b);
        const horiz = a.side === 'top' || a.side === 'bottom';
        const lo = horiz ? Math.max(A.x, B.x) : Math.max(A.y, B.y);
        const hi = horiz ? Math.min(A.x + A.w, B.x + B.w) : Math.min(A.y + A.h, B.y + B.h);
        if (hi > lo) {
          let pos: number | undefined;
          if (single.has(a) && single.has(b)) {
            const ca = horiz ? cx(A) : cy(A), cb = horiz ? cx(B) : cy(B);
            const small = (horiz ? A.w <= B.w : A.h <= B.h) ? ca : cb, other = small === ca ? cb : ca;
            pos = within(small, lo, hi) ? small : within(other, lo, hi) ? other : (lo + hi) / 2;
          } else if (!single.has(a) && !single.has(b) && a.v === undefined && b.v === undefined) {
            const ga = groups.get(sideKey(a))!, gb = groups.get(sideKey(b))!;
            const same = ga.length === gb.length && ga.every((m) => gb.some((n) => n.c === m.c));
            if (same) pos = lo + (hi - lo) * frac.get(a)!;
          } else if (single.has(a) && b.v !== undefined) pos = horiz ? b.pt.x : b.pt.y;
          else if (single.has(b) && a.v !== undefined) pos = horiz ? a.pt.x : a.pt.y;
          if (pos !== undefined && within(pos, lo, hi)) {
            a.pt = sidePoint(A, a.side!, Math.max(pos, 1.0001), 0.5);
            b.pt = sidePoint(B, b.side!, Math.max(pos, 1.0001), 0.5);
          }
        }
      }
      for (const [e, o] of [[a, b], [b, a]] as [End, End][]) {
        if (e.kind !== 'shape' || !single.has(e) || (o.kind !== 'point' && o.kind !== 'conn') || turnAt(e)) continue;
        const S = tgt(e);
        const horiz = e.side === 'top' || e.side === 'bottom';
        const pos = horiz ? o.pt.x : o.pt.y;
        if (within(pos, (horiz ? S.x : S.y) + 2, (horiz ? S.x + S.w : S.y + S.h) - 2)) e.pt = sidePoint(S, e.side!, Math.max(pos, 1.0001), 0.5);
      }
      if (a.kind === 'rel') a.pt = { x: b.pt.x + a.rel!.x, y: b.pt.y + a.rel!.y };
      if (b.kind === 'rel') b.pt = { x: a.pt.x + b.rel!.x, y: a.pt.y + b.rel!.y };
      let via: Pt[] = [];
      if (c.p.via) {
        via = c.p.via.split(';').map((s) => { const [x, y] = s.split(',').map(Number); return { x, y }; });
        if (via.some((v) => isNaN(v.x) || isNaN(v.y))) { err(c.line, 'via must look like via=x,y or via=x,y;x,y'); via = []; }
      }
      if (a.pt.x === b.pt.x && a.pt.y === b.pt.y) warn(c.line, `${c.a.raw} and ${c.b.raw} meet at the same point (${a.pt.x},${a.pt.y}), so this line has no length and is not drawn; attach it to other sides`);
      c.pts = c.curve ? curvePts(a.pt, a.dir, b.pt, b.dir, via, num(c.p.bend, NaN)) : route(c, via);
      // the simple route cuts through a box: find a way around (hand-set via points are left alone)
      if (c.ortho && !via.length && !c.ushape) {
        const strictlyIn = (o: Box, p: Pt) => p.x > o.x + 1 && p.x < o.x + o.w - 1 && p.y > o.y + 1 && p.y < o.y + o.h - 1;
        // (an open outline is a line, not a box: nothing goes around it)
        const obs: Box[] = shapes.filter((o) => !o.back && o.shape !== 'legend' && !(o.poly && o.p.open === '1') && Math.min(o.w, o.h) > 12 && !strictlyIn(footprint(o), a.pt) && !strictlyIn(footprint(o), b.pt)).map(footprint);
        // an icon's caption hangs below it: other lines go around it too
        for (const o of shapes) {
          const cb = o.id !== c.a.id && o.id !== c.b.id ? captionFootprint(o) : null;
          if (cb) obs.push({ x: cb.x - 4, y: cb.y - 2, w: cb.w + 8, h: cb.h + 4 });
        }
        if (crosses(c.pts, obs)) { const alt = routeAround(a.pt, a.dir, b.pt, b.dir, obs, taken); if (alt) c.pts = alt; }
      }
      if (c.ortho) for (let i = 0; i < c.pts.length - 1; i++) taken.push([c.pts[i], c.pts[i + 1]]);
      // the end labels first: they sit where they must, by the ends, and the name keeps off them
      c.ends = endLabels(c);
      c.label = makeLabel(c, [...shapes.filter((o) => !o.back && o.shape !== 'legend').map(footprint), ...(c.ends ?? [])]);
      done.add(c);
    }
  };

  const good = conns.filter((c) => !bad.has(c));
  const refsConn = (c: Conn) => c.a.kind === 'conn' || c.b.kind === 'conn';
  resolvePass(good.filter((c) => !refsConn(c)));
  const second = good.filter(refsConn);
  for (const c of second) for (const e of [c.a, c.b]) {
    if (e.kind === 'conn' && !done.has(connById.get(e.id!)!)) {
      err(c.line, `"${e.id}" is itself attached to a line; attach to a line that starts at a shape or a point`);
      bad.add(c);
    }
  }
  resolvePass(second.filter((c) => !bad.has(c)));
  const finalConns = conns.filter((c) => done.has(c));

  const ext = extent([...shapes.map(footprint), ...shapes.map(captionFootprint).filter((b): b is Box => !!b)], texts, finalConns);
  return { file, ...ext, look, canvasLine, canvasSize, baseCanvas, shapes, texts, conns: finalConns, issues };
}

// The caption under an icon shape: its text and second line, centred below the icon. Null for any other shape.
export const ICON_CAPTION_GAP = 6;
export function captionBox(s: Shape): Box | null {
  if (s.shape !== 'icon' || (!s.text && !s.p.sub)) return null;
  const p = s.p, size = +(p['title.size'] ?? 11) || 11, sub = +(p['sub.size'] ?? 9) || 9;
  const lines = s.text ? s.text.split('\n') : [], subs = p.sub ? p.sub.split('\n') : [];
  const w = Math.max(0, ...lines.map((l) => textWidth(l, size, p['title.font'] ?? 'sans', +(p['title.weight'] ?? 600) || 600, 0)), ...subs.map((l) => textWidth(l, sub, p['sub.font'] ?? 'mono', 400, 0)));
  const h = lines.length * Math.round(size * 1.17) + (subs.length ? 2 + subs.length * Math.round(sub * 1.3) : 0);
  return { x: s.x + s.w / 2 - w / 2, y: s.y + s.h + ICON_CAPTION_GAP, w, h };
}

// The caption under an icon as it sits on the canvas: turned with the icon (rotate=), about the icon's middle.
export function captionFootprint(s: Shape): Box | null {
  const b = captionBox(s), t = turnOf(s.p);
  return b && t ? turnedBox(b, mid(s), t) : b;
}

// The picture's extent: the box around every shape, text, line and line label (its name and end labels), 40px clear on all sides,
// on the 4px grid. An empty drawing still gets a small picture.
export const MARGIN = 40;
export function extent(shapes: Box[], texts: Box[], conns: Conn[]): Box {
  const boxes: Box[] = [...shapes, ...texts, ...conns.flatMap((c) => [...c.pts.map((p) => ({ x: p.x, y: p.y, w: 0, h: 0 })), ...(c.label ? [c.label] : []), ...(c.ends ?? [])])];
  if (!boxes.length) return { x: 0, y: 0, w: 400, h: 240 };
  const x0 = minOf(boxes.map((b) => b.x)), y0 = minOf(boxes.map((b) => b.y));
  const x1 = maxOf(boxes.map((b) => b.x + b.w)), y1 = maxOf(boxes.map((b) => b.y + b.h));
  const x = Math.floor((x0 - MARGIN) / 4) * 4, y = Math.floor((y0 - MARGIN) / 4) * 4;
  return { x, y, w: Math.ceil((x1 + MARGIN) / 4) * 4 - x, h: Math.ceil((y1 + MARGIN) / 4) * 4 - y };
}
