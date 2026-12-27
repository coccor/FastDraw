// Geometry and reference checks. Messages are written for an agent to act on.
import type { Issue, Look } from './look.ts';
import { color } from './look.ts';
import { textWidth, turnOf, turnPt, isCard, rowStyle, CARD_PAD, textStyleNames, rowMeasure, rowText, listGutter, cardHeight, captionBox, opensOf, isDiagramPath, OPENS_DROP } from './scene.ts';
import { needsRuns, runsWidth, plainText, runProps, splitRuns, mdSpans } from './runs.ts';
import { segHits } from './router.ts';
import { nearProp } from './props.ts';
import { iconBox, tagLayout, textBlock, legible, solidChip, tagWidth } from './render.ts';
import { chartMarks } from './chart.ts';
import type { Scene, Box, Pt, Conn, Shape, TextEl } from './scene.ts';

const num = (v: string | undefined, d: number) => (v === undefined || v === '' || isNaN(+v) ? d : +v);
const inter = (a: Box, b: Box, pad = 0) =>
  a.x + pad < b.x + b.w && b.x + pad < a.x + a.w && a.y + pad < b.y + b.h && b.y + pad < a.y + a.h;
const contains = (o: Box, i: Box) => i.x >= o.x && i.y >= o.y && i.x + i.w <= o.x + o.w && i.y + i.h <= o.y + o.h;
const hasPt = (b: Box, p: Pt) => p.x >= b.x && p.x <= b.x + b.w && p.y >= b.y && p.y <= b.y + b.h;

const inset = (b: Box, n: number): Box => ({ x: b.x + n, y: b.y + n, w: b.w - 2 * n, h: b.h - 2 * n });
const name = (c: Conn) => (c.id.startsWith('_') ? `${c.a.raw} ${c.head ? '->' : '--'} ${c.b.raw}` : c.id);
const tiny = (s: Box) => Math.min(s.w, s.h) <= 12;

// A turned shape (rotate=) is tested in its own frame: a point is turned back about the shape's middle, so the
// shape is its upright box again.
const turned = (s: Shape) => turnOf(s.p) !== 0;
const local = (s: Shape, p: Pt): Pt => (turned(s) ? turnPt(p, { x: s.x + s.w / 2, y: s.y + s.h / 2 }, -turnOf(s.p)) : p);
const corners = (b: Box, turn = 0): Pt[] => {
  const q = [{ x: b.x, y: b.y }, { x: b.x + b.w, y: b.y }, { x: b.x + b.w, y: b.y + b.h }, { x: b.x, y: b.y + b.h }];
  return turn ? q.map((p) => turnPt(p, { x: b.x + b.w / 2, y: b.y + b.h / 2 }, turn)) : q;
};
// A polygon's or an open arc's drawn outline, as points on the canvas: its box is mostly empty space (beside a
// slope, inside a curve), so a thing there is not on it. A closed arc (a slice) and a turned shape keep their box:
// a slice fills most of it, and a turned polygon is rare enough that the box's extra caution costs little. A smoothed
// polygon is measured by its straight corners, which its curve stays close to.
const outlines = new WeakMap<Shape, Pt[] | null>();
function outline(s: Shape): Pt[] | null {
  if (!outlines.has(s)) outlines.set(s, makeOutline(s));
  return outlines.get(s)!;
}
function makeOutline(s: Shape): Pt[] | null {
  if (turned(s)) return null;
  if (s.poly && s.poly.length > 1) return s.p.open === '1' ? s.poly : [...s.poly, s.poly[0]];
  if (s.shape === 'arc' && s.p.open === '1') {
    const a0 = num(s.p.from, 0), a1 = num(s.p.to, 360), cx = s.x + s.w / 2, cy = s.y + s.h / 2;
    return Array.from({ length: 33 }, (_, i) => {
      const d = ((a0 + ((a1 - a0) * i) / 32) * Math.PI) / 180;
      return { x: cx + (s.w / 2) * Math.sin(d), y: cy - (s.h / 2) * Math.cos(d) };
    });
  }
  return null;
}
// Is a point inside a closed outline? (an even number of edge crossings to its right means outside)
function inOutline(o: Pt[], p: Pt): boolean {
  let inside = false;
  for (let i = 0, j = o.length - 1; i < o.length; j = i++) {
    if ((o[i].y > p.y) !== (o[j].y > p.y) && p.x < ((o[j].x - o[i].x) * (p.y - o[i].y)) / (o[j].y - o[i].y) + o[i].x) inside = !inside;
  }
  return inside;
}
// Do a box and a shape, either of them turned, overlap by more than pad? (the separating-axis test on two rectangles)
// A polygon or an open arc is met where its outline crosses the box, or, closed, where the box is inside it.
function meets(b: Box, bTurn: number, s: Shape, pad: number): boolean {
  const o = bTurn ? null : outline(s);
  if (o) {
    if (!inter(b, s, pad)) return false; // the outline is inside the shape's box
    const r = inset(b, pad);
    if (o.slice(1).some((q, i) => segHits(o[i], q, r))) return true;
    return !(s.p.open === '1') && inOutline(o, { x: r.x + r.w / 2, y: r.y + r.h / 2 });
  }
  if (!bTurn && !turned(s)) return inter(b, s, pad);
  const P = corners(inset(b, pad), bTurn), Q = corners(s, turnOf(s.p));
  for (const [A, B] of [[P[0], P[1]], [P[1], P[2]], [Q[0], Q[1]], [Q[1], Q[2]]]) {
    const ax = B.x - A.x, ay = B.y - A.y, along = (p: Pt) => p.x * ax + p.y * ay;
    const p = P.map(along), q = Q.map(along);
    if (Math.max(...p) <= Math.min(...q) || Math.max(...q) <= Math.min(...p)) return false;
  }
  return true;
}
const hasPtIn = (s: Shape, p: Pt) => hasPt(s, local(s, p));
// Is a point in the shape: in a closed polygon's outline rather than its box; an open outline holds nothing
function holds(s: Shape, p: Pt): boolean {
  const o = outline(s);
  return o ? s.p.open !== '1' && inOutline(o, p) : hasPtIn(s, p);
}
// A text as a box and the turn about that box's middle: a turned text (rotate=) turns about its "at" point, which
// is the same as its upright box moved to where that turn takes the box's middle, then turned about the middle.
function textFrame(t: TextEl): [Box, number] {
  const f = t.frame, turn = turnOf(t.p);
  if (!f) return [t, 0];
  const m = turnPt({ x: f.x + f.w / 2, y: f.y + f.h / 2 }, { x: t.ax, y: t.ay }, turn);
  return [{ x: m.x - f.w / 2, y: m.y - f.h / 2, w: f.w, h: f.h }, turn];
}
// an open outline (a trend line, a stroke drawn by hand) is a line: its box is empty space that lines and labels may use
const isLine = (s: Shape) => !!s.poly && s.p.open === '1';

// ---- can the text be read against what it sits on? --------------------------
type RGB = [number, number, number];
function rgba(look: Look, v: string | undefined): [number, number, number, number] | null {
  const c = color(look, v);
  let m = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(c);
  if (m) { const h = m[1].length === 3 ? m[1].split('').map((x) => x + x).join('') : m[1]; return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16), 1]; }
  m = /^rgba\((\d+),(\d+),(\d+),([\d.]+)\)$/.exec(c);
  return m ? [+m[1], +m[2], +m[3], Math.min(1, +m[4])] : null;
}
const over = (top: [number, number, number, number] | null, under: RGB): RGB => (top ? [0, 1, 2].map((i) => top[i] * top[3] + under[i] * (1 - top[3])) as RGB : under);
function contrast(a: RGB, b: RGB): number {
  const lum = (c: RGB) => { const [r, g, bl] = c.map((v) => { const x = v / 255; return x <= 0.03928 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4); }); return 0.2126 * r + 0.7152 * g + 0.0722 * bl; };
  const la = lum(a), lb = lum(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}
const FAINT = 1.8; // below this, text is close to invisible; ordinary body text is 4.5 and up

export function check(sc: Scene): Issue[] {
  sc = legible(sc);
  const out: Issue[] = [...sc.issues];
  const warn = (line: number, msg: string) => out.push({ line, level: 'warn', msg });
  const hint = (line: number, msg: string) => out.push({ line, level: 'hint', msg });
  // {name: words} with a name that is no text style or colour of the look is drawn as written, braces and all
  const unknownRuns = (line: number, id: string, text: string | undefined) => {
    for (const m of (text ?? '').matchAll(/(\{?)\{([A-Za-z][\w-]*): ?[^{}]*\}/g)) {
      if (runProps(sc.look, m[2]) || /^\d/.test(m[2])) continue;
      // {{name: words} escapes a run; with a name that is no run both braces are drawn
      if (m[1]) { hint(line, `{{${m[2]}: …} in ${id} is drawn with both braces: a doubled brace escapes only the name of a run (a text style or colour of the look), and "${m[2]}" is not one; for a run, write {${m[2]}: …} with one brace`); continue; }
      const bg = ['paper', 'card'].includes(m[2].toLowerCase());
      hint(line, bg ? `{${m[2]}: …} in ${id} is drawn as written, braces and all: ${m[2].toLowerCase()} is the colour of the page or a box, so words in it would vanish; use another colour or text style`
        : `{${m[2]}: …} in ${id} is drawn as written, braces and all: "${m[2]}" is no text style or colour of the look (its text styles: ${textStyleNames(sc.look)})`);
    }
  };
  for (const t of sc.texts) unknownRuns(t.line, t.id, t.text);
  // opens= names the diagram behind a shape; its cards need room below the shape
  for (const el of [...sc.shapes, ...sc.texts, ...sc.conns]) {
    const v = el.p.opens;
    if (v === undefined) continue;
    if (!isDiagramPath(v)) { warn(el.line, `opens="${v}" on ${el.id} is not a path to a .fdraw file from this one, such as opens="./orders.fdraw", so nothing opens`); continue; }
    const s = sc.shapes.find((o) => o === el);
    if (!s || !opensOf(s)) { warn(el.line, `opens= on ${el.id} does nothing: it is for a box or another closed shape, or an icon`); continue; }
    if (turned(s) || s.p.overlap === 'ok') continue;
    const cap = captionBox(s), y = cap ? cap.y + cap.h : s.y + s.h, cards: Box = { x: s.x + 8, y: y + 0.5, w: s.w - 16, h: OPENS_DROP + 2 };
    const near = [...sc.shapes.filter((o) => o !== s && !isLine(o)), ...sc.texts].find((o) => o.p.overlap !== 'ok' && inter(cards, o) && !contains(o, cards) && !contains(s, o));
    if (near) warn(el.line, `the cards under ${el.id} (opens=) touch ${near.id}; leave ${OPENS_DROP + 4}pt clear below ${el.id}`);
  }
  // **words with no closing ** draws its stars as written: likely a slip. A mark ends at its line and does not reach
  // past code or other marked words, so each line is looked at on its own; code such as f(**kwargs) and (a)**(b) is
  // left alone, and **( or **[ counts only at the start of a line or after a space
  for (const el of [...sc.texts, ...sc.shapes]) {
    const texts = [el.text, el.p.sub, ...('rows' in el && el.rows ? el.rows.flatMap((r) => r.cells) : [])].flatMap((t) => t?.split('\n') ?? []);
    for (const t of texts) {
      if (!t.includes('**')) continue;
      const runs = splitRuns(sc.look, unescapedStars(t));
      // **`code`** or **{mono: x}**: the stars touch a run of their own, so they are drawn as written
      if (runs.some((r, i) => !r.p && ((/(?:^|\s)\*\*$/.test(r.t) && runs[i + 1]?.p) || (/^\*\*(?:$|[\s.,;:!?)])/.test(r.t) && runs[i - 1]?.p)))) {
        hint(el.line, `"**" next to code or braces in ${el.id} is drawn as written, since marks do not nest: write {bold: \`code\`} for bold code`);
        continue;
      }
      // a run after the first starts after code or braces, not at the line's start: \u0001 stands for what is there
      const m = runs.flatMap((r, i) => (r.p ? [] : [...((i ? '\u0001' : '') + r.t).matchAll(/(?:^|[^\p{Alphabetic}\p{N}*])(\*\*[\p{Alphabetic}\p{N}][^*]{0,24})|(?:^|\s)(\*\*[(\[][^*]{0,24})/gu)]))
        .map((x) => x[1] ?? x[2]).find((x) => !/^\*\*[\p{Alphabetic}\p{N}_]+[),\]}]/u.test(x));
      if (!m) continue;
      hint(el.line, `"**" in ${el.id} opens bold that no "**" closes, so the stars are drawn as written ("${m}"): put "**" right after the words, on the same line, before any code or other marked words (marks do not nest), and with a space before a backtick (**Note:** \`id\`); write bold around brackets inside them, (**beta**), and put code such as f(**kwargs) in backticks`);
      break;
    }
  }
  // Markdown marks and braces are drawn as written in a line's label, as in a kicker or a corner tag (below)
  const marked = (v: string) => /\{[A-Za-z][\w-]*: ?[^{}]*\}/.test(v) || splitRuns(sc.look, v).some((r) => r.p);
  for (const c of sc.conns) for (const [k, v] of [['label', c.text], ['label.start', c.p['label.start']], ['label.end', c.p['label.end']]] as const)
    if (v && marked(v)) hint(c.line, `the ${k} "${v}" on ${c.id} is drawn as written, marks and braces and all: styled words work in boxes, text, sub=, value= and rows, not in a line's labels`);
  // a property FastDraw does not read is drawn as nothing; one that is a letter or two from a known key is likely a
  // slip (colour=, titel.size=). The look's own keys and a legend's entries are not properties of the element.
  const LEGEND_KEY = /^(swatch|dot|line|box|ring|dash|like)\./;
  for (const el of [...sc.shapes, ...sc.texts, ...sc.conns]) {
    const own = sc.look.styles.get(el.style)?.props ?? {}, legend = 'shape' in el && el.shape === 'legend';
    for (const k of Object.keys(el.p)) {
      if (k in own || (legend && (sc.look.styles.has(k) || LEGEND_KEY.test(k)))) continue;
      const near = nearProp(k);
      if (near) hint(el.line, `${k}= is not a property FastDraw reads, so it does nothing; did you mean ${near}=?`);
    }
  }
  const front = sc.shapes.filter((s) => !s.back);

  for (let i = 0; i < front.length; i++) for (let j = i + 1; j < front.length; j++) {
    const a = front[i], b = front[j];
    if (a.p.overlap === 'ok' || b.p.overlap === 'ok') continue;
    if (turned(a) || turned(b)) {
      if (meets(a, turnOf(a.p), b, 0.5) && !corners(b, turnOf(b.p)).every((p) => hasPtIn(a, p)) && !corners(a, turnOf(a.p)).every((p) => hasPtIn(b, p))) warn(b.line, `${b.id} overlaps ${a.id}; move one of them`);
      continue;
    }
    // a polygon or an open arc overlaps what its outline crosses: a box wholly inside its outline is nested in it, and
    // one beside a slope or inside a curve is clear of it, though both are inside its box
    const oa = outline(a), ob = outline(b);
    if (oa || ob) {
      if (!inter(a, b, 0.5)) continue; // each outline lies inside its own box
      // an outline shape inside another's box is drawn in it (a sparkline in a card, a gauge's two arcs), as a box
      // inside a box is below; a chart is not a container, as there
      if ((oa && contains(b, a) && b.shape !== 'chart') || (ob && contains(a, b) && a.shape !== 'chart')) continue;
      const crosses = (o: Pt[] | null, r: Box) => !!o && o.slice(1).some((q, i) => segHits(o[i], q, inset(r, 0.5)));
      if (crosses(oa, b) || crosses(ob, a)) warn(b.line, `${b.id} overlaps ${a.id}; move one of them`);
      continue;
    }
    // a box inside another is nested in it, but a chart holds no boxes: its bars cover whatever is under them
    if (!inter(a, b, 0.5) || (contains(a, b) && a.shape !== 'chart') || (contains(b, a) && b.shape !== 'chart')) continue;
    const ox = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x), oy = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
    warn(b.line, `${b.id} overlaps ${a.id} by ${Math.round(Math.min(ox, oy))}pt; move one of them`);
  }

  const paperRgb = over(rgba(sc.look, sc.look.canvas.paper ?? 'paper'), [255, 255, 255]);
  // an icon shape's fill is inside the icon's own outline, not a background behind anything
  const fillOf = (s: Shape): RGB | null => (s.shape !== 'icon' && s.p.fill && s.p.fill !== 'none' && rgba(sc.look, s.p.fill) ? over(rgba(sc.look, s.p.fill), paperRgb) : null);
  for (const s of front) {
    if (s.rows || s.shape === 'legend' || s.shape === 'chart' || s.p['title.pos'] === 'top') continue;
    // a box with no fill of its own shows whatever filled shape lies under its middle
    const cxs = s.x + s.w / 2, cys = s.y + s.h / 2, at = sc.shapes.indexOf(s);
    const below = fillOf(s) ? undefined : sc.shapes.slice(0, at).reverse().find((o) => !o.back && !o.rows && fillOf(o) && hasPtIn(o, { x: cxs, y: cys }));
    const bg = fillOf(s) ?? (below ? fillOf(below)! : paperRgb);
    for (const [what, has, key, dflt] of [['text', s.text, 'title.color', 'ink'], ['second line', s.p.sub, 'sub.color', 'muted']] as const) {
      const fg = rgba(sc.look, s.p[key] ?? dflt);
      if (has && fg && fg[3] > 0.3 && contrast(over(fg, bg), bg) < FAINT) warn(s.line, `the ${what} of ${s.id} is almost the same colour as its background and cannot be read; set ${key}= to a colour that stands out (on a dark or accent fill, #ffffff)`);
    }
  }
  // a filled corner tag (tag.fill=, tag.tr.fill=) is the background of its own text
  // every shape, a zone's caption-row tag included; a table draws only tag.tr
  for (const s of sc.shapes) {
    for (const corner of s.shape === 'table' ? ['tr'] : ['', 'tr', 'bl', 'br']) {
      const key = corner ? 'tag.' + corner : 'tag', own = (x: string) => (corner ? s.p[key + '.' + x] : undefined) ?? s.p['tag.' + x];
      const f = own('fill'), fill = s.p[key] && f && f !== 'none' ? rgba(sc.look, f) : null;
      if (!fill) continue;
      const bg = over(fill, fillOf(s) ?? paperRgb), fg = rgba(sc.look, own('color') ?? 'muted'), set = corner ? key + '.color' : 'tag.color';
      if (fg && fg[3] > 0.3 && contrast(over(fg, bg), bg) < FAINT) warn(s.line, `the tag "${s.p[key]}" on ${s.id} is almost the same colour as its fill and cannot be read; set ${set}= to a colour that stands out (paper on a dark or accent fill)`);
    }
  }
  for (const t of sc.texts) {
    if (solidChip(sc.look, t.p.chip)) continue; // a solid chip is the background of its own text (see legible)
    // the last-drawn filled shape under the middle of the text is what the text sits on: pages (layer=page) are drawn
    // first, then back shapes, then the rest, each in file order (a section's sheet is written after what it holds)
    const mx = t.x + t.w / 2, my = t.y + t.h / 2, drawn = (s: Shape) => (s.back ? (s.p.layer === 'page' ? 0 : 1) : 2);
    const under = sc.shapes.map((s, k) => ({ s, k })).filter(({ s }) => !s.rows && s.shape !== 'legend' && s.shape !== 'chart' && fillOf(s) && hasPtIn(s, { x: mx, y: my }))
      .reduce<{ s: Shape; k: number } | undefined>((a, b) => (!a || drawn(b.s) > drawn(a.s) || (drawn(b.s) === drawn(a.s) && b.k > a.k) ? b : a), undefined)?.s;
    const fg = rgba(sc.look, t.p.color ?? 'ink');
    if (!fg || fg[3] <= 0.3) continue; // a watermark is meant to be faint
    const bg = under ? fillOf(under)! : paperRgb;
    if (contrast(over(fg, bg), bg) < FAINT) warn(t.line, `text ${t.id} is almost the same colour as ${under ? under.id : 'the paper'} behind it and cannot be read; change its color=`);
  }
  for (const s of front) {
    // a small mark (a dot, a tick) need not sit on the grid, but text written in it must still fit
    const off = !tiny(s) && s.shape !== 'polygon' && [s.x, s.y, s.w, s.h].some((v) => v % 4 !== 0);
    if (off) hint(s.line, `${s.id} is off the 4pt grid (${s.x},${s.y} ${s.w}x${s.h}); use multiples of 4`);
    if (s.shape === 'icon') continue; // its text is a caption under it, not inside: nothing has to fit
    const p = s.p;
    if (s.text && p['title.pos'] !== 'top') {
      const size = num(p['title.size'], 12), ib = iconBox(s), room = (s.shape === 'diamond' || s.shape === 'ellipse' ? s.w * 0.72 : tiny(s) ? s.w : s.w - 16) - (ib?.block ? ib.block + 4 : ib && ib.dx ? ib.size + 8 + 8 : 0);
      for (const l of s.text.split('\n')) {
        // a line with runs is measured as drawn, run by run; a plain one by the usual generous guess
        const font = p['title.font'] ?? 'sans', weight = num(p['title.weight'], 600), spacing = num(p['title.spacing'], 0);
        const tw = needsRuns(sc.look, l) ? runsWidth(sc.look, l, { font, size, weight, color: 'ink', spacing }) : textWidth(l, size, font, weight, spacing);
        if (tw > room) warn(s.line, `text "${plainText(sc.look, l)}" (~${Math.round(tw)}pt) does not fit in ${s.id} (${Math.round(room)}pt of room); widen it or break the line with \\n`);
      }
    }
    if (tiny(s)) continue;
    const ic = iconBox(s);
    if (ic && ic.dy > 0) {
      const lines = s.text ? s.text.split('\n').length : 0, subs = p.sub ? p.sub.split('\n').length : 0;
      const need = Math.ceil((lines * Math.round(num(p['title.size'], 12) * 1.17) + (subs ? num(p['sub.size'], 9) + 7 + (subs - 1) * Math.round(num(p['sub.size'], 9) * 1.3) : 0) + (ic.room ?? ic.size) + 6 + 16) / 4) * 4;
      if (s.h < need) warn(s.line, `the icon and text of ${s.id} need ${need}pt of height; make it taller or use icon.pos=left`);
    } else if (ic && ic.size + 8 > Math.min(s.w, s.h) && s.style !== 'icon') warn(s.line, `the ${ic.size}pt icon does not fit in ${s.id}; make the box bigger or set icon.size=`);
    for (const l of p.sub ? p.sub.split('\n') : []) {
      const sz = num(p['sub.size'], 9), font = p['sub.font'] ?? 'mono';
      const tw = needsRuns(sc.look, l) ? runsWidth(sc.look, l, { font, size: sz, weight: 400, color: 'muted', spacing: 0 }) : textWidth(l, sz, font, 400, 0);
      if (tw > s.w - 12) warn(s.line, `sub text "${plainText(sc.look, l)}" (~${Math.round(tw)}pt) does not fit in ${s.id} (${s.w - 12}pt of room)`);
    }
    if (p.tag && (s.text || p.sub) && p['title.pos'] !== 'top' && !s.rows && s.shape !== 'chart') {
      // the same layout the renderer uses; short of room, say how tall the box would need to be
      const size = num(p['title.size'], 12), block = textBlock(s, size);
      const fits = (h: number) => tagLayout({ ...s, h }, sc.look, block, size, s.y + h / 2).fits;
      let need = Math.ceil(s.h / 4) * 4; while (!fits(need) && need < s.h + 400) need += 4;
      if (!fits(s.h)) warn(s.line, `the tag "${p.tag}" sits on the text of ${s.id}; make it at least ${need}pt tall or drop the tag`);
    }
    // a bottom corner tag must stay under the centred text
    const low = p['tag.bl'] || p['tag.br'];
    // a table draws no bottom tag (scene warns), and its height follows its rows
    if (low && (s.text || p.sub) && !isCard(s) && s.shape !== 'table' && p['title.pos'] !== 'top') {
      const th = Math.max(12, Math.ceil(num(p['tag.size'], 7) + 4)), block = textBlock(s, num(p['title.size'], 12));
      const need = Math.ceil((block + 2 * (th + 10)) / 4) * 4;
      if (s.h < need) warn(s.line, `the tag "${low}" at the bottom of ${s.id} sits on its text; make it at least ${need}pt tall`);
    }
    // a value shares the name's first line, at its right: the name must end before the value starts. A card's name
    // and a title.align=left name start at the left padding, a centred one is centred; a right-aligned one is where
    // the value is.
    if (p.value && s.text && p['title.pos'] !== 'top') {
      const size = num(p['title.size'], 12), first = s.text.split('\n')[0], vsize = num(p['value.size'], 9);
      const tfont = p['title.font'] ?? 'sans', tw = needsRuns(sc.look, first) ? runsWidth(sc.look, first, { font: tfont, size, weight: num(p['title.weight'], 600), color: 'ink', spacing: num(p['title.spacing'], 0) }) : textWidth(first, size, tfont, num(p['title.weight'], 600), num(p['title.spacing'], 0));
      const vw = textWidth(plainText(sc.look, p.value), vsize, p['value.font'] ?? 'mono', 400, 0), v = plainText(sc.look, p.value);
      const align = isCard(s) ? 'left' : p['title.align'] ?? 'center';
      if (align === 'right') warn(s.line, `value= and title.align=right both sit at the right of ${s.id}; put the name at the left or the centre`);
      else if (align === 'left' && CARD_PAD + tw + 8 + vw > s.w - CARD_PAD) warn(s.line, `value="${v}" runs into the text of ${s.id}; widen it to ${Math.ceil((tw + vw + 8 + 2 * CARD_PAD) / 4) * 4}`);
      else if (align !== 'left' && tw / 2 + 8 + vw > s.w / 2 - CARD_PAD) warn(s.line, `value="${v}" runs into the text of ${s.id}; widen it to ${Math.ceil((tw + 2 * (vw + 8 + CARD_PAD)) / 4) * 4} or use title.align=left`);
    }
    if (p.value && p['tag.tr'] && s.shape !== 'table') warn(s.line, `value= and tag.tr= both sit at the top right of ${s.id}; keep one`);
    const capsOf = (t: string | undefined, on: boolean) => (on && t ? t.toUpperCase() : t);
    for (const t of [capsOf(s.text, p['title.caps'] === '1'), p.sub, p.value]) unknownRuns(s.line, s.id, t);
    // a kicker and the corner tags are drawn as written: braces and Markdown marks there are not runs
    for (const k of ['kicker', 'tag', 'tag.tr', 'tag.bl', 'tag.br']) {
      if (p[k] && marked(p[k])) hint(s.line, `${k}="${p[k]}" on ${s.id} is drawn as written, braces and marks and all: styled runs work in the text, sub=, value= and rows, not in ${k}=`);
    }
    for (const r of s.rows ?? []) r.cells.forEach((c, k) => unknownRuns(s.line, s.id, capsOf(c, k === 0 && isCard(s) && rowStyle(sc.look, r).caps === '1')));
    // a kicker runs from the left padding (after the tag, when there is one) and must end before the right padding or
    // a tag.tr; a table widens itself for its kicker, so only other shapes are measured
    if (p.kicker && s.shape !== 'table' && p['title.pos'] !== 'top') {
      const caps = p['kicker.caps'] !== '0', kt = caps ? p.kicker.toUpperCase() : p.kicker, ks = num(p['kicker.size'], 8);
      const kw = textWidth(kt, ks, p['kicker.font'] ?? 'mono', num(p['kicker.weight'], 400), num(p['kicker.spacing'], 0.12));
      const start = CARD_PAD + (p.tag ? tagWidth(sc.look, p) + 6 : 0), end = s.w - CARD_PAD - (p['tag.tr'] ? tagWidth(sc.look, { ...p, tag: p['tag.tr'] }) + 6 : 0);
      if (start + kw > end) warn(s.line, `kicker="${p.kicker}" (~${Math.round(kw)}pt) does not fit across ${s.id} (${Math.max(0, Math.round(end - start))}pt of room); shorten it or widen ${s.id}`);
    }
    // a table makes room for its kicker itself (its header grows)
    if (p.kicker && !isCard(s) && s.shape !== 'table' && (s.text || p.sub)) {
      const need = Math.ceil((20 + textBlock(s, num(p['title.size'], 12)) + 12) / 4) * 4;
      if (s.h < need) warn(s.line, `the kicker and text of ${s.id} need ${need}pt of height; make it taller`);
    }
    // numbered and bulleted rows are a card's; a table or chart row draws no number or bullet, so say so
    if (!isCard(s)) for (const r of s.rows ?? []) {
      if (r.p.list !== undefined) warn(s.line, `list=${r.p.list} on a row of ${s.id} does nothing: numbered and bulleted rows are for a card, a node with | rows`);
      else if (r.p.n !== undefined) warn(s.line, `n=${r.p.n} on a row of ${s.id} does nothing: it numbers a list=num row in a card`);
    }
    if (isCard(s)) {
      // a row wraps to fit between the card's sides; only a word (or a styled run) too long for a line of its own
      // still runs past them, beside the value (the second text) on the first line
      for (const r of s.rows!) {
        if (r.kind === 'rule' || !r.cells[0]) continue;
        const m = rowMeasure(sc.look, r), gut = listGutter(sc.look, r), vw = r.cells[1] ? m.value(r.cells[1]) + 8 : 0, room = s.w - CARD_PAD * 2;
        // only the first line sits beside the value; the lines under it have the card's whole room
        const lines = (r.lines ?? [rowText(sc.look, r)]).map((l, k) => ({ w: m.text(l), beside: k === 0 ? vw : 0 }));
        const worst = lines.reduce((a, b) => (b.w + b.beside > a.w + a.beside ? b : a));
        if (worst.w + gut + worst.beside > room + 0.5) warn(s.line, `the row "${plainText(sc.look, r.cells[0])}" has a word too long to wrap (~${Math.round(worst.w)}pt) for ${s.id} (${room - gut - worst.beside}pt of room); widen it to ${Math.ceil((worst.w + gut + worst.beside + CARD_PAD * 2) / 4) * 4} or shorten the word`);
      }
      if (s.rows!.some((r) => r.p.n !== undefined && r.p.list !== 'num')) hint(s.line, `n= numbers a list=num row; it does nothing on another row of ${s.id}`);
      const need = cardHeight(sc.look, s);
      if (!s.autoH && s.h < need) warn(s.line, `the rows of ${s.id} need ${need}pt of height; make it ${s.w}x${need}, or ${s.w}xauto to follow them`);
    }
  }

  const seen = new Set<string>();
  for (let i = 0; i < front.length; i++) for (let j = i + 1; j < front.length; j++) {
    const a = front[i], b = front[j];
    if (tiny(a) || tiny(b) || turned(a) || turned(b) || contains(a, b) || contains(b, a) || a.p.overlap === 'ok' || b.p.overlap === 'ok') continue; // free-form drawings line up by design, not by edges
    const pairs: [string, number, number][] = [
      ['top edges', a.y, b.y], ['vertical centres', a.y + a.h / 2, b.y + b.h / 2],
      ['left edges', a.x, b.x], ['horizontal centres', a.x + a.w / 2, b.x + b.w / 2],
    ];
    for (const [what, va, vb] of pairs) {
      // an auto-height card's middle follows its rows, so only its top can be lined up by hand
      if (what === 'vertical centres' && (a.autoH || b.autoH)) continue;
      const d = Math.abs(va - vb);
      if (d > 0 && d <= 3 && !seen.has(a.id + b.id)) {
        seen.add(a.id + b.id);
        hint(b.line, `${b.id} and ${a.id} have ${what} ${d}pt apart; line them up?`);
      }
    }
  }

  // the way into the box through each side, for an arrowhead arriving there
  const INWARD: Record<string, Pt> = { top: { x: 0, y: 1 }, bottom: { x: 0, y: -1 }, left: { x: 1, y: 0 }, right: { x: -1, y: 0 } };
  for (const c of sc.conns) {
    // a curve bowed with bend= (or led through via points) can meet a side almost along it: its arrowhead then lies
    // on the edge, under the box, which is drawn over the lines. A straight or right-angled line always meets a
    // side square, so only curves are measured.
    if (c.curve && c.pts.length > 2) {
      for (const [on, e, from, step] of [[c.head, c.b, c.pts.length - 1, -1], [c.tail, c.a, 0, 1]] as const) {
        if (!on || e.kind !== 'shape' || !e.side) continue;
        const end = c.pts[from];
        let k = from;
        while (k + step >= 0 && k + step < c.pts.length && Math.hypot(c.pts[k].x - end.x, c.pts[k].y - end.y) < 8) k += step;
        const dx = end.x - c.pts[k].x, dy = end.y - c.pts[k].y, len = Math.hypot(dx, dy) || 1;
        // on a turned shape the side faces the way the scene turned the end's direction to
        const n = e.dir ? { x: -e.dir.x, y: -e.dir.y } : INWARD[e.side];
        if ((dx * n.x + dy * n.y) / len < 0.5) warn(c.line, `the arrowhead of ${name(c)} meets the ${e.side} side of ${e.id} almost along it, so the box covers it; drop bend= or make it smaller, or end the line on another side`);
      }
    }
    const hit = new Set<string>();
    for (let i = 0; i < c.pts.length - 1; i++) {
      const A = c.pts[i], B = c.pts[i + 1];
      if (c.ortho && A.x !== B.x && A.y !== B.y) warn(c.line, `${name(c)} has a diagonal segment (${A.x},${A.y} to ${B.x},${B.y}); fix the via points so each step is horizontal or vertical`);
      for (const s of front) {
        if (c.p.layer === 'back' || c.p.layer === 'front') break; // a grid line or guide meant to run behind the boxes
        if (s.id === c.a.id || s.id === c.b.id || tiny(s) || hit.has(s.id) || isLine(s)) continue;
        if (hasPtIn(s, c.pts[0]) || hasPtIn(s, c.pts[c.pts.length - 1])) continue;
        if (segHits(local(s, A), local(s, B), inset(s, 1))) { hit.add(s.id); warn(c.line, `${name(c)} passes through ${s.id}; route around it with from=/to= sides or via=x,y`); }
      }
    }
    const first = c.pts[0], last = c.pts[c.pts.length - 1];
    for (const e of c.ends ?? []) {
      const s = front.find((o) => !tiny(o) && !isLine(o) && meets(e, 0, o, 1));
      if (s) warn(c.line, `the end label "${e.text}" of ${name(c)} collides with ${s.id}; put the end labels on the other side of the line with label.ends.side=below (left on an upright end), or move things apart`);
      // the line's own name, another line's name or end label
      const near = [c.label, ...sc.conns.filter((o) => o !== c).flatMap((o) => [o.label, ...(o.line > c.line ? o.ends ?? [] : [])])];
      const lab = near.find((l) => l && inter(e, l, 0));
      if (lab) warn(c.line, `the end label "${e.text}" of ${name(c)} overlaps the label "${lab.text}"; lengthen the line, move the name with lpos=x,y or lside=, or flip the end labels with label.ends.side=`);
      const on = sc.conns.find((o) => o !== c && o.pts.slice(1).some((q, i) => segHits(o.pts[i], q, inset(e, 1))));
      if (on) warn(c.line, `the end label "${e.text}" of ${name(c)} sits on the line ${name(on)}; flip it with label.ends.side= or move the lines apart`);
    }
    const l = c.label;
    if (!l) continue;
    for (const s of front) if (!tiny(s) && !isLine(s) && meets(l, 0, s, 1)) warn(c.line, `label "${l.text}" of ${name(c)} collides with ${s.id}; shorten it, move things apart, or place it with lpos=x,y or lside=below|left`);
    for (const z of sc.shapes) {
      if (!z.back || !meets(l, 0, z, 0) || corners(l).every((p) => hasPtIn(z, p))) continue;
      warn(c.line, `label "${l.text}" of ${name(c)} sits on the border of ${z.id}; place it on a clear stretch of the line with lpos=x,y`);
    }
    for (let i = 0; i < c.pts.length - 1; i++) {
      if (segHits(c.pts[i], c.pts[i + 1], inset(l, 1))) { warn(c.line, `label "${l.text}" of ${name(c)} sits on its own line; move it with lpos=x,y or lside=`); break; }
    }
    for (const o of sc.conns) {
      if (o === c) continue;
      if (o.label && o.line > c.line && inter(l, o.label, 0)) warn(o.line, `labels "${o.label.text}" and "${l.text}" overlap; move one with lpos=x,y or lside=`);
      for (let i = 0; i < o.pts.length - 1; i++) {
        if (segHits(o.pts[i], o.pts[i + 1], inset(l, 1))) { warn(c.line, `label "${l.text}" of ${name(c)} sits on the line ${name(o)}; move it with lpos=x,y or lside=`); break; }
      }
    }
    const segLen = Math.max(...c.pts.slice(1).map((p, i) => Math.abs(p.x - c.pts[i].x) + Math.abs(p.y - c.pts[i].y)));
    const A = c.pts[0];
    if (!c.p.lpos && c.pts.every((p) => p.y === A.y) && l.w > segLen - 8) warn(c.line, `label "${l.text}" (${l.w}pt) is wider than its line (${Math.round(segLen)}pt); shorten the label or give the line more room`);
  }

  for (let i = 0; i < sc.conns.length; i++) for (let j = i + 1; j < sc.conns.length; j++) {
    const a = sc.conns[i], b = sc.conns[j];
    if (a.p.layer === 'front' || b.p.layer === 'front') continue;
    // lines that leave from, or arrive at, the very same point share a trunk on purpose (a tree, a fan-in)
    const same = (p: Pt, q: Pt) => p.x === q.x && p.y === q.y;
    if (same(a.pts[0], b.pts[0]) || same(a.pts[a.pts.length - 1], b.pts[b.pts.length - 1])) continue;
    let done = false;
    for (let m = 0; m < a.pts.length - 1 && !done; m++) for (let n = 0; n < b.pts.length - 1 && !done; n++) {
      const [A, B, C, D] = [a.pts[m], a.pts[m + 1], b.pts[n], b.pts[n + 1]];
      const ah = A.y === B.y, av = A.x === B.x, bh = C.y === D.y, bv = C.x === D.x;
      let ov = 0, gap = Infinity;
      if (ah && bh && !(av || bv)) { ov = Math.min(Math.max(A.x, B.x), Math.max(C.x, D.x)) - Math.max(Math.min(A.x, B.x), Math.min(C.x, D.x)); gap = Math.abs(A.y - C.y); }
      else if (av && bv && !(ah || bh)) { ov = Math.min(Math.max(A.y, B.y), Math.max(C.y, D.y)) - Math.max(Math.min(A.y, B.y), Math.min(C.y, D.y)); gap = Math.abs(A.x - C.x); }
      if (ov > 4 && gap < 1) { warn(b.line, `${name(b)} runs on top of ${name(a)} for ${Math.round(ov)}pt; give them separate attach points (from=side@pos) or routes`); done = true; }
      else if (ov > 12 && gap < 8) { hint(b.line, `${name(b)} runs ${gap}pt from ${name(a)}; keep parallel lines at least 12pt apart`); done = true; }
    }
  }

  for (const t of sc.texts) {
    const [tb, tt] = textFrame(t), tc = corners(tb, tt);
    for (const s of front) if (!tiny(s) && s.shape !== 'chart' && s.p.overlap !== 'ok' && t.p.overlap !== 'ok' && meets(tb, tt, s, 1) && !tc.every((p) => (tt ? hasPtIn(s, p) : holds(s, p)))) warn(t.line, `text ${t.id} overlaps ${s.id}`);
    // a text in the empty part of a chart names a line or a point; one on a bar or a dot is in the way of the data
    for (const s of front) if (s.shape === 'chart' && !turned(s) && s.p.overlap !== 'ok' && t.p.overlap !== 'ok' && chartMarks(s).some((m) => meets(tb, tt, { ...s, ...m, p: {} }, 1))) warn(t.line, `text ${t.id} sits on the bars or dots of chart ${s.id}; move it to a clear part of the chart or outside it`);
    for (const s of front) if (s.shape === 'chart' && !turned(s) && s.p.overlap !== 'ok' && t.p.overlap !== 'ok' && chartBands(s).some((b) => meets(tb, tt, { ...s, ...b, p: {} }, 1))) warn(t.line, `text ${t.id} overlaps the labels chart ${s.id} draws outside its plot box; leave 48pt above and under a chart`);
    for (const o of sc.texts) if (o.line > t.line && inter(t, o, 1) && t.p.overlap !== 'ok' && o.p.overlap !== 'ok') warn(o.line, `text ${o.id} overlaps text ${t.id}`);
  }

  if (sc.canvasSize && sc.canvasLine) hint(sc.canvasLine, 'the canvas has no size any more: the picture is as big as what is drawn, plus a margin; remove WxH from this line');

  // an element with no id of its own is named by its line, not by the id made up for it
  for (const i of out) i.msg = i.msg.replace(/(^|[\s("])_[stc](\d+)\b/g, '$1the unnamed element on line $2');
  const rank = { error: 0, warn: 1, hint: 2 };
  return out.sort((a, b) => rank[a.level] - rank[b.level] || a.line - b.line);
}

// The line with each star or backtick written with a backslash made blank, so it is not taken for a mark; inside code
// a backslash is a backslash, as the renderer draws it, so code is left as it is
function unescapedStars(t: string): string {
  const c = Array.from(t), code = mdSpans(c).filter((s) => s.code);
  let k = 0;
  for (let i = 0; i < c.length; i++) {
    while (k < code.length && code[k]!.close < i) k++;
    if (k < code.length && i >= code[k]!.open) continue;
    if (c[i] === '\\' && (c[i + 1] === '*' || c[i + 1] === '`')) { c[i] = ' '; c[++i] = ' '; }
  }
  return c.join('');
}

// What a chart draws outside its plot box (src/chart.ts): its x labels (9pt mono, 8pt under the box) and x title (36pt
// under it) below, and its title (12 or 32pt above), y title (12pt above) and key (20pt above) when it has them. `below` counts only the box.
function chartBands(s: Shape): Box[] {
  const tick = Number(s.p['tick.size'] ?? 9) || 9, key = (s.rows ?? []).filter((r) => r.cells[0]).length > 1 && s.p.key !== '0';
  const out: Box[] = [{ x: s.x, y: s.y + s.h + 2, w: s.w, h: (s.p.xtitle ? 40 : 11 + tick) - 2 }];
  const up = s.text ? (s.p.ytitle || key ? 44 : 24) : s.p.ytitle || key ? 22 : 0;
  if (up) out.push({ x: s.x, y: s.y - up, w: s.w, h: up - 2 });
  return out;
}
