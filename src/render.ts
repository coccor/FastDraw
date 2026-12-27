// Draws a resolved scene as SVG. The same output feeds PNG export.
import { color, fontFamily } from './look.ts';
import type { Look, Props } from './look.ts';
import { endLabels, textWidth, measureText, ICON_CAPTION_GAP, turnOf, isCard, cardTop, rowStyle, listGutter, textBlockOf, CARD_PAD, TABLE_KICKER, captionBox, opensOf, OPENS_DROP } from './scene.ts';
import type { Scene, Shape, Conn, Pt, TextEl } from './scene.ts';
import { drawChart } from './chart.ts';
import { isIconUri, iconStandIn } from './iconfiles.ts';
import { ICON_BOX, isBuiltIn, weightFor, iconLayers } from './iconStyle.ts';
import type { IconStyle } from './iconStyle.ts';
import { canSketch, sketchSvg, rectD, ellipseD } from './sketch.ts';
import { needsRuns, runsSvg, plainText } from './runs.ts';
import type { RunBase } from './runs.ts';

// Per render: how rough the look draws (canvas sketch=, 0 for clean lines) and the fill patterns it needs.
let R = { amt: 0, defs: new Map<string, string>() };
const roughOf = (p: Props) => (p.sketch === '0' ? 0 : R.amt);

// A fill pattern, defined once per render however many shapes use it. kind is hatch (diagonal lines,
// a = gap, b = line weight) or dots (a halftone, a = gap, b = dot radius).
function pattern(kind: 'hatch' | 'dots', c: string, a: number, b: number): string {
  const key = `${kind}|${c}|${a}|${b}`;
  let id = R.defs.get(key);
  if (!id) {
    id = `fd-${kind}-${R.defs.size}`;
    R.defs.set(key, id);
  }
  return `url(#${id})`;
}
// hatch=colour fills a shape with diagonal pencil lines; hatch.gap and hatch.sw space and weigh them.
function hatchFill(look: Look, p: Props): string | null {
  if (!p.hatch || p.hatch === 'none') return null;
  return pattern('hatch', col(look, p.hatch), num(p['hatch.gap'], 6), num(p['hatch.sw'], 1));
}
// halftone=colour fills a shape with a field of printed dots; halftone.gap spaces them, halftone.r sizes them.
function dotFill(look: Look, p: Props): string | null {
  if (!p.halftone || p.halftone === 'none') return null;
  return pattern('dots', col(look, p.halftone), Math.max(2, num(p['halftone.gap'], 6)), num(p['halftone.r'], 1.05));
}
function hatchDefs(): string {
  return [...R.defs].map(([key, id]) => {
    const [kind, c, a, b] = key.split('|');
    if (kind === 'dots') return `<pattern id="${id}" width="${a}" height="${a}" patternUnits="userSpaceOnUse"><circle cx="${+a / 4}" cy="${+a / 4}" r="${b}" fill="${c}"/><circle cx="${(+a * 3) / 4}" cy="${(+a * 3) / 4}" r="${b}" fill="${c}"/></pattern>`;
    return `<pattern id="${id}" width="${a}" height="${a}" patternUnits="userSpaceOnUse" patternTransform="rotate(-41)"><line x1="0" y1="0" x2="0" y2="${a}" stroke="${c}" stroke-width="${b}" stroke-linecap="round"/></pattern>`;
  }).join('');
}
// One element drawn outside a whole render (a piece for an exporter): with the look's roughness, and the fill
// patterns it uses defined in front of it. The render state is put back afterwards.
export function drawPiece(look: Look, draw: () => string): string {
  const keep = R;
  R = { amt: Math.max(0, Math.min(num(pageMarks(look).sketch, 0), 4)), defs: new Map() };
  try { const body = draw(); return R.defs.size ? `<defs>${hatchDefs()}</defs>${body}` : body; }
  finally { R = keep; }
}
const BLEND = ' style="mix-blend-mode:multiply"';
const blendOf = (p: Props) => (p.blend === 'multiply' ? BLEND : '');
// opacity=0..1: the whole element (fill, outline, text, arrowheads) drawn see-through, as one layer
function faded(p: Props, svg: string): string {
  const o = Math.min(1, Math.max(0, num(p.opacity, 1)));
  return o < 1 ? `<g opacity="${r2(o)}">${svg}</g>` : svg;
}
// rotate=deg: a shape drawn turned clockwise about its middle, everything on it (text, icon, caption) turning with it
function turned(s: Shape, svg: string): string {
  const t = turnOf(s.p);
  return t ? `<g transform="rotate(${r2(t)} ${r2(s.x + s.w / 2)} ${r2(s.y + s.h / 2)})">${svg}</g>` : svg;
}
// The same shape somewhere else: for a slab under it, a shadow beside it, a fill printed out of register.
const shifted = (s: Shape, dx: number, dy: number): Shape => ({ ...s, x: s.x + dx, y: s.y + dy, poly: s.poly?.map((q) => ({ x: q.x + dx, y: q.y + dy })) });
const boxy = (s: Shape) => s.shape !== 'polygon' && s.shape !== 'arc';
const SHADOW_STEPS = 6;

// What is drawn under a shape before the shape itself:
//   shade=colour  a shadow of fine diagonal lines down its right and bottom (shade.size, shade.gap, shade.sw)
//   depth=N       a slab N pixels below it, so it reads as a solid with a side (depth.fill, depth.stroke)
//   shadow=colour a soft shadow, the shape grown in steps that fade out (shadow.size, shadow.dx, shadow.dy)
function underlay(look: Look, s: Shape): string[] {
  const p = s.p, out: string[] = deck(look, s);
  if (p.shadow && p.shadow !== 'none' && boxy(s)) {
    const size = num(p['shadow.size'], 12), dx = num(p['shadow.dx'], 0), dy = num(p['shadow.dy'], 4), c = col(look, p.shadow);
    for (let i = SHADOW_STEPS; i >= 1; i--) {
      const e = r2((size * i) / SHADOW_STEPS);
      const grown: Shape = { ...s, x: s.x - e + dx, y: s.y - e + dy, w: s.w + e * 2, h: s.h + e * 2, p: { ...p, radius: String(num(p.radius, 0) + e) } };
      out.push(outlinePlain(grown, `fill="${c}" fill-opacity="${r2(1 / SHADOW_STEPS)}" stroke="none"`));
    }
  }
  if (p.shade && p.shade !== 'none') {
    const k = num(p['shade.size'], 5);
    out.push(outlinePlain(shifted(s, k, k), `fill="${pattern('hatch', col(look, p.shade), num(p['shade.gap'], 2.6), num(p['shade.sw'], 0.6))}" stroke="none"`));
  }
  const d = num(p.depth, 0);
  if (d > 0) {
    const under = shifted(s, 0, d), paper = col(look, look.canvas.paper ?? 'paper');
    let a = `fill="${col(look, p['depth.fill'] ?? 'ink/0.2')}" stroke="${col(look, p['depth.stroke'] ?? p.stroke)}"`;
    if (p.stroke && p.stroke !== 'none') a += ` stroke-width="${num(p.sw, 1)}"`;
    out.push(outlinePlain(under, `fill="${paper}"`), outlinePlain(under, a));
  }
  return out;
}

// opens=file.fdraw: two cards peeking out below the shape, for the more detailed diagram behind it (opensOf). Under a
// box only the edges below it are drawn, so they do not show through a see-through one (a zone); any other outline is
// repeated lower and narrower, on paper.
function deck(look: Look, s: Shape): string[] {
  if (!opensOf(s)) return [];
  const p = s.p, out: string[] = [], paper = col(look, look.canvas.paper ?? 'paper'), cap = captionBox(s);
  const b = cap ? { x: Math.min(s.x, cap.x), w: Math.max(s.w, cap.w), h: cap.y + cap.h - s.y } : s;
  const r = s.shape === 'icon' ? 0 : Math.min(num(p.radius, 0), b.w / 2, b.h / 2), step = OPENS_DROP / 2;
  const flat = s.shape === 'rect' || s.shape === 'table' || s.shape === 'icon', foot = num(p.depth, 0) > 0 && s.shape !== 'icon' ? num(p.depth, 0) : 0;
  for (const k of [2, 1]) {
    const dx = Math.min(Math.max(8, r), b.w / 4) + Math.min(8, b.w / 8) * (k - 1), y = r2(s.y + b.h + foot + step * k);
    const line = `stroke="${col(look, k === 1 ? 'ink/0.75' : 'ink/0.4')}" stroke-width="1"`;
    if (flat) {
      const x0 = r2(b.x + dx), x1 = r2(b.x + b.w - dx);
      out.push(`<path d="M ${x0},${r2(y - step)} L ${x0},${r2(y - 3)} Q ${x0},${y} ${r2(x0 + 3)},${y} L ${r2(x1 - 3)},${y} Q ${x1},${y} ${x1},${r2(y - 3)} L ${x1},${r2(y - step)}" fill="${paper}" ${line}/>`);
      continue;
    }
    const f = (s.w - 2 * dx) / s.w, down = foot + step * k;
    const card: Shape = { ...s, x: r2(s.x + dx), y: s.y + down, w: r2(s.w - 2 * dx), poly: s.poly?.map((q) => ({ x: r2(s.x + dx + (q.x - s.x) * f), y: q.y + down })) };
    out.push(outlinePlain(card, `fill="${paper}" ${line}`));
  }
  return out;
}

// What is drawn on a shape after its outline:
//   inner=colour    a second, finer rule just inside the outline (inner.gap, inner.sw)
//   corners=plus    a mark on each corner of a box: plus or square (corners.color, corners.size)
//   side=colour     a bar down the left edge of a box (side.w)
//   icon.block=c    the strip that holds the icon at the left of a box, filled (icon.block.w)
function overlay(look: Look, s: Shape): string[] {
  const p = s.p, out: string[] = [];
  if (p.inner && p.inner !== 'none' && boxy(s)) {
    const g = num(p['inner.gap'], 3.5);
    if (s.w > g * 2 + 4 && s.h > g * 2 + 4) {
      const inset: Shape = { ...s, x: s.x + g, y: s.y + g, w: s.w - g * 2, h: s.h - g * 2, p: { ...p, radius: String(Math.max(0, num(p.radius, 0) - g)) } };
      out.push(outlinePlain(inset, `fill="none" stroke="${col(look, p.inner)}" stroke-width="${num(p['inner.sw'], 0.6)}"`));
    }
  }
  // side=colour: a bar down the left edge (side.w wide, default 4), as IBM draws a side bar node and a group
  // icon.block=colour: the strip at the left that holds the icon, filled, as IBM draws a colour block node
  const ib = iconBox(s), strips: [string | undefined, number][] = [[p.side, num(p['side.w'], 4)], [ib?.block ? p['icon.block'] : undefined, ib?.block ?? 0]];
  for (const [c, w] of strips) if (c && c !== 'none' && w > 0 && s.shape === 'rect') out.push(`<path d="${leftStrip(s, w)}" fill="${col(look, c)}"/>`);
  if (p.corners && p.corners !== 'none' && (s.shape === 'rect' || s.shape === 'table')) {
    const c = col(look, p['corners.color'] ?? p.stroke ?? 'ink'), k = num(p['corners.size'], p.corners === 'plus' ? 7 : 5) / 2;
    for (const [x, y] of [[s.x, s.y], [s.x + s.w, s.y], [s.x, s.y + s.h], [s.x + s.w, s.y + s.h]]) {
      out.push(p.corners === 'plus' ? `<path d="M ${x - k},${y} H ${x + k} M ${x},${y - k} V ${y + k}" stroke="${c}" stroke-width="1.2" fill="none"/>` : `<rect x="${x - k}" y="${y - k}" width="${k * 2}" height="${k * 2}" fill="${c}"/>`);
    }
  }
  return out;
}

// The left w pixels of a box, with the box's own rounding on the two left corners.
function leftStrip(s: Shape, w: number): string {
  const r = Math.min(num(s.p.radius, 0), w, s.h / 2), x = s.x, y = s.y, b = s.y + s.h;
  return r > 0 ? `M ${r2(x + r)},${y} H ${r2(x + w)} V ${b} H ${r2(x + r)} Q ${x},${b} ${x},${r2(b - r)} V ${r2(y + r)} Q ${x},${y} ${r2(x + r)},${y} Z` : `M ${x},${y} H ${r2(x + w)} V ${b} H ${x} Z`;
}

export const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
export const num = (v: string | undefined, d: number) => (v === undefined || v === '' || isNaN(+v) ? d : +v);
export const r2 = (n: number) => Math.round(n * 100) / 100;
// Everything interpolated into an attribute goes through esc: diagram files are untrusted input
// and the editor injects this markup into the page.
export const col = (look: Look, v: string | undefined, over?: string) => esc(color(look, v, over));
const fam = (look: Look, v: string | undefined) => esc(fontFamily(look, v));

export function textAttrs(look: Look, p: Props, pre: string, d: { font: string; size: number; weight: number; color: string }) {
  const g = (k: string) => p[pre + k];
  const size = num(g('size'), d.size);
  const spacing = num(g('spacing'), 0);
  let a = `font-family="${fam(look, g('font') ?? d.font)}" font-size="${size}" fill="${col(look, g('color') ?? d.color)}"`;
  const weight = num(g('weight'), d.weight);
  if (weight !== 400) a += ` font-weight="${weight}"`;
  if (g('italic') === '1') a += ' font-style="italic"';
  if (spacing) a += ` letter-spacing="${r2(spacing * size)}"`;
  return { a, size, spacing, font: g('font') ?? d.font, weight };
}

function strokeAttrs(look: Look, p: Props): string {
  let a = `fill="${col(look, p.fill)}" stroke="${col(look, p.stroke)}"`;
  if (p.stroke && p.stroke !== 'none') a += ` stroke-width="${num(p.sw, 1)}"`;
  if (p.dash && p.dash !== 'none') a += ` stroke-dasharray="${esc(p.dash)}"`;
  if (p.cap === 'round') a += ' stroke-linecap="round"';
  return a;
}

// The outline as path data, so it can be drawn by hand. Arcs keep their clean outline.
function shapeD(s: Shape): string | null {
  const { x, y, w, h } = s;
  if (s.shape === 'ellipse') return ellipseD(x, y, w, h);
  if (s.shape === 'diamond') return `M ${x + w / 2},${y} L ${x + w},${y + h / 2} L ${x + w / 2},${y + h} L ${x},${y + h / 2} Z`;
  if (s.shape === 'polygon') return s.poly ? polyD(s) : null;
  if (s.shape === 'path') return s.p.path ? scaledPath(s) : null;
  if (s.shape === 'arc') return null;
  return rectD(x, y, w, h, Math.min(num(s.p.radius, 0), w / 2, h / 2));
}

// path is written in a 0..1 box and scaled to the element (M, L, C, Q, Z only)
function scaledPath(s: Shape): string {
  let isX = true;
  return s.p.path.replace(/-?\d*\.?\d+/g, (n) => { const v = isX ? s.x + +n * s.w : s.y + +n * s.h; isX = !isX; return String(r2(v)); });
}

function polyD(s: Shape): string {
  const P = s.poly!, open = s.p.open === '1';
  if (s.p.smooth === '1' && P.length > 2) {
    // a smooth line through every corner
    const at = (i: number) => (open ? P[Math.min(Math.max(i, 0), P.length - 1)] : P[(i + P.length) % P.length]);
    let d = `M ${P[0].x},${P[0].y}`;
    for (let i = 0; i < (open ? P.length - 1 : P.length); i++) {
      const p0 = at(i - 1), p1 = at(i), p2 = at(i + 1), p3 = at(i + 2);
      d += ` C ${r2(p1.x + (p2.x - p0.x) / 6)},${r2(p1.y + (p2.y - p0.y) / 6)} ${r2(p2.x - (p3.x - p1.x) / 6)},${r2(p2.y - (p3.y - p1.y) / 6)} ${p2.x},${p2.y}`;
    }
    return d + (open ? '' : ' Z');
  }
  return `M ${P.map((q) => `${q.x},${q.y}`).join(' L ')}${open ? '' : ' Z'}`;
}

// under: a fill painted between the shape's own fill and its stroke (a hatch)
function outline(s: Shape, attrs: string, under?: string): string {
  const amt = roughOf(s.p);
  if (amt) {
    const d = shapeD(s);
    if (d && canSketch(d)) {
      const a = s.shape === 'polygon' && s.p.open === '1' ? attrs.replace(/fill="[^"]*"/, 'fill="none"') : attrs;
      return sketchSvg(d, a, amt, under ? `<path d="{d}" fill="${under}" stroke="none"/>` : '');
    }
  }
  if (!under) return outlinePlain(s, attrs);
  return [outlinePlain(s, attrs.replace(/stroke="[^"]*"/, 'stroke="none"')), outlinePlain(s, `fill="${under}" stroke="none"`), outlinePlain(s, attrs.replace(/fill="[^"]*"/, 'fill="none"'))].join('\n');
}

export function outlinePlain(s: Shape, attrs: string): string {
  const { x, y, w, h } = s;
  if (s.shape === 'ellipse') return `<ellipse cx="${x + w / 2}" cy="${y + h / 2}" rx="${w / 2}" ry="${h / 2}" ${attrs}/>`;
  if (s.shape === 'diamond') return `<polygon points="${x + w / 2},${y} ${x + w},${y + h / 2} ${x + w / 2},${y + h} ${x},${y + h / 2}" ${attrs}/>`;
  if (s.shape === 'path' && s.p.path) {
    // path is written in a 0..1 box and scaled to the element (M, L, C, Q, Z only)
    let isX = true;
    const d = s.p.path.replace(/-?\d*\.?\d+/g, (n) => { const v = isX ? x + +n * w : y + +n * h; isX = !isX; return String(r2(v)); });
    return `<path d="${esc(d)}" ${attrs}/>`;
  }
  if (s.shape === 'polygon' && s.poly) {
    const P = s.poly, open = s.p.open === '1';
    const a = open ? attrs.replace(/fill="[^"]*"/, 'fill="none"') : attrs;
    if (s.p.smooth === '1' && P.length > 2) {
      // a smooth line through every corner
      const at = (i: number) => (open ? P[Math.min(Math.max(i, 0), P.length - 1)] : P[(i + P.length) % P.length]);
      let d = `M ${P[0].x},${P[0].y}`;
      for (let i = 0; i < (open ? P.length - 1 : P.length); i++) {
        const p0 = at(i - 1), p1 = at(i), p2 = at(i + 1), p3 = at(i + 2);
        d += ` C ${r2(p1.x + (p2.x - p0.x) / 6)},${r2(p1.y + (p2.y - p0.y) / 6)} ${r2(p2.x - (p3.x - p1.x) / 6)},${r2(p2.y - (p3.y - p1.y) / 6)} ${p2.x},${p2.y}`;
      }
      return `<path d="${d}${open ? '' : ' Z'}" stroke-linejoin="round" ${a}/>`;
    }
    return `<${open ? 'polyline' : 'polygon'} points="${P.map((q) => `${q.x},${q.y}`).join(' ')}" stroke-linejoin="round" ${a}/>`;
  }
  if (s.shape === 'arc') {
    // a slice of the ellipse that fills the box: from= and to= in degrees clockwise from the top
    const a0 = num(s.p.from, 0), a1 = num(s.p.to, 360), inner = Math.min(Math.max(num(s.p.inner, 0), 0), 0.98), open = s.p.open === '1';
    const cx0 = x + w / 2, cy0 = y + h / 2;
    const pt = (deg: number, k: number) => `${r2(cx0 + (w / 2) * k * Math.sin((deg * Math.PI) / 180))},${r2(cy0 - (h / 2) * k * Math.cos((deg * Math.PI) / 180))}`;
    const sweep = (k: number, f: number, t: number) => {
      // an arc cannot draw a full turn in one go, so it is drawn in two halves
      const mid = (f + t) / 2, dir = t > f ? 1 : 0, r = `${r2((w / 2) * k)} ${r2((h / 2) * k)}`;
      return `A ${r} 0 0 ${dir} ${pt(mid, k)} A ${r} 0 0 ${dir} ${pt(t, k)}`;
    };
    const full = Math.abs(a1 - a0) >= 360;
    let d = `M ${pt(a0, 1)} ${sweep(1, a0, a1)}`;
    // an open arc ends round; cap=round already in attrs would be written twice, which is invalid XML
    if (open) return `<path d="${d}" ${attrs.replace(/fill="[^"]*"/, 'fill="none"').replace(' stroke-linecap="round"', '')} stroke-linecap="round"/>`;
    if (inner > 0) d += full ? ` Z M ${pt(a1, inner)} ${sweep(inner, a1, a0)} Z` : ` L ${pt(a1, inner)} ${sweep(inner, a1, a0)} Z`;
    else d += full ? ' Z' : ` L ${r2(cx0)},${r2(cy0)} Z`;
    return `<path d="${d}" fill-rule="evenodd" stroke-linejoin="round" ${attrs}/>`;
  }
  const rx = Math.min(num(s.p.radius, 0), w / 2, h / 2);
  return `<rect x="${x}" y="${y}" width="${w}" height="${h}"${rx ? ` rx="${rx}"` : ''} ${attrs}/>`;
}

function drawLegend(look: Look, s: Shape): string {
  const p = s.p, out: string[] = [];
  out.push(`<line x1="${s.x}" y1="${s.y}" x2="${s.x + s.w}" y2="${s.y}" stroke="${col(look, p.rule ?? 'ink/0.12')}" stroke-width="0.8"/>`);
  if ((p.title ?? 'none') !== 'none') {
    const t = textAttrs(look, p, 'title.', { font: 'mono', size: 8, weight: 400, color: 'muted' });
    out.push(`<text x="${s.x}" y="${s.y + 16}" ${t.a}>${esc(p['title.caps'] === '0' ? p.title : p.title.toUpperCase())}</text>`);
  }
  const it = textAttrs(look, p, 'item.', { font: 'sans', size: 8.5, weight: 400, color: 'muted' });
  for (const e of s.legend ?? []) {
    const sp = e.props ?? look.styles.get(e.style)?.props ?? {};
    const y = e.baseline;
    if (e.kind === 'line') {
      const sw = Math.min(num(sp.sw, 1.2), 1.6), stroke = col(look, sp.stroke ?? 'muted');
      const mk = sp.head === 'none' || sp.route === 'straight' ? 'none' : sp.head ?? 'arrow', head = mk !== 'none';
      // head.color draws the end in its own colour, as on the line itself (a leader's ink dot)
      const endInk = sp['head.color'] && sp['head.color'] !== 'none' ? col(look, sp['head.color']) : stroke;
      const hm = marker(mk, { x: e.x + 28, y: y - 3 }, { x: e.x, y: y - 3 }, sw, endInk, col(look, look.canvas.paper ?? 'paper'), 1, endInk, headDims(sp));
      const dash = sp.dash && sp.dash !== 'none' ? ` stroke-dasharray="${esc(sp.dash)}"` : '';
      out.push(R.amt ? sketchSvg(`M ${e.x},${y - 3} L ${r2(e.x + 28 - hm.trim)},${y - 3}`, `fill="none" stroke="${stroke}" stroke-width="${sw}"${dash}`, R.amt * 0.6)
        : `<line x1="${e.x}" y1="${y - 3}" x2="${r2(e.x + 28 - hm.trim)}" y2="${y - 3}" stroke="${stroke}" stroke-width="${sw}"${dash}/>`);
      if (head) out.push(hm.svg);
    } else if (e.kind === 'text') {
      const t = textAttrs(look, { ...sp, size: String(Math.min(num(sp.size, 12), 11)) }, '', { font: 'sans', size: 11, weight: 400, color: 'ink' });
      // a chip style (a badge) shows its chip
      if (sp.chip && sp.chip !== 'none') out.push(runsSvg(look, '9', e.x, y, 'start', { font: t.font, size: t.size, weight: t.weight, color: sp.color ?? 'ink', spacing: t.spacing }, false, sp));
      else out.push(`<text x="${e.x}" y="${y}" ${t.a}>Aa</text>`);
    } else {
      const a = strokeAttrs(look, { ...sp, sw: String(Math.min(num(sp.sw, 1), 1.2)) });
      const m = /^(\d+(?:\.\d+)?)x/.exec(sp.size ?? '');
      if (sp.shape === 'dot') out.push(`<circle cx="${e.x + 7}" cy="${y - 3}" r="4.5" ${a}/>`);
      else if (sp.shape === 'diamond') out.push(`<polygon points="${e.x + 11},${y - 9} ${e.x + 22},${y - 3} ${e.x + 11},${y + 3} ${e.x},${y - 3}" ${a}/>`);
      else if (m && +m[1] <= 12) out.push(`<rect x="${e.x + 5}" y="${y - 11}" width="4" height="14" ${a}/>`);
      else out.push(`<rect x="${e.x}" y="${y - 8}" width="14" height="10" rx="${num(sp.radius, 0) >= 12 ? 5 : 2}" ${a}/>`);
    }
    out.push(`<text x="${e.x + e.sample + 6}" y="${y}" ${it.a}>${esc(e.label)}</text>`);
  }
  return out.join('\n');
}

// A table box: a header band with the title, then rows of cells. Geometry comes from the scene.
function drawTable(look: Look, s: Shape): string {
  const p = s.p, out: string[] = [], rows = s.rows ?? [], cols = s.cols ?? [], headH = s.headH ?? 0;
  const paper = col(look, look.canvas.paper ?? 'paper'), stroke = col(look, p.stroke), sw = num(p.sw, 1);
  const r = Math.min(num(p.radius, 0), s.w / 2, s.h / 2), x2 = s.x + s.w;
  out.push(...underlay(look, s));
  out.push(`<rect x="${s.x}" y="${s.y}" width="${s.w}" height="${s.h}"${r ? ` rx="${r}"` : ''} fill="${paper}"/>`);
  out.push(`<rect x="${s.x}" y="${s.y}" width="${s.w}" height="${s.h}"${r ? ` rx="${r}"` : ''} fill="${col(look, p.fill)}"/>`);
  if (headH) {
    const hy = s.y + headH;
    out.push(`<path d="M ${s.x},${hy} L ${s.x},${s.y + r} Q ${s.x},${s.y} ${s.x + r},${s.y} L ${x2 - r},${s.y} Q ${x2},${s.y} ${x2},${s.y + r} L ${x2},${hy} Z" fill="${col(look, p['head.fill'] ?? 'ink/0.06', p.fill)}"/>`);
    const t = textAttrs(look, p, 'title.', { font: 'sans', size: 12, weight: 600, color: 'ink' });
    const txt = p['title.caps'] === '1' ? s.text!.toUpperCase() : s.text!;
    const tl = txt.split('\n'), tlh = Math.round(t.size * 1.25), left = p['title.align'] === 'left';
    const tx = left ? s.x + num(p['cell.pad'], 12) : s.x + s.w / 2, anchor = left ? 'start' : 'middle';
    // a kicker takes the top of the header and the name centres in the rest (TABLE_KICKER, layoutTable)
    const kh = p.kicker ? TABLE_KICKER : 0, tBase: RunBase = { font: t.font, size: t.size, weight: t.weight, color: p['title.color'] ?? 'ink', spacing: t.spacing, italic: p['title.italic'] === '1' };
    tl.forEach((l, i) => {
      const y = r2(hy - (headH - kh) / 2 + t.size * 0.36 + (i - (tl.length - 1) / 2) * tlh);
      out.push(needsRuns(look, l) ? runsSvg(look, l, tx, y, anchor, tBase) : `<text x="${tx}" y="${y}" text-anchor="${anchor}" ${t.a}>${esc(l)}</text>`);
    });
    if (kh) out.push(tableKicker(look, s, tx, anchor));
    const tr = p['tag.tr'];
    if (tr) {
      // tag.tr=: the type marker at the right end of the header (diagram-design's TABLE chip), level with the name
      const ta = textAttrs(look, p, 'tag.', { font: 'mono', size: 7, weight: 400, color: 'muted' }), h = Math.max(12, Math.ceil(ta.size + 4));
      const w = tagWidth(look, { ...p, tag: tr }), x = x2 - num(p['cell.pad'], 12) - w, y = r2(s.y + kh + (headH - kh - h) / 2);
      out.push(`<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="2" ${tagPaint(look, p, 'tr')} stroke-width="0.8"/>`);
      out.push(`<text x="${x + w / 2}" y="${r2(y + h / 2 + ta.size * 0.36)}" text-anchor="middle" ${tagInk(look, p, 'tr', ta.a)}>${esc(tr)}</text>`);
    }
    if (rows.length) out.push(`<line x1="${s.x}" y1="${hy}" x2="${x2}" y2="${hy}" stroke="${stroke}" stroke-width="${sw}"/>`);
  }
  const first = textAttrs(look, p, 'cell.', { font: 'mono', size: 10, weight: 400, color: 'ink' });
  const rest = textAttrs(look, { ...p, 'cell.color': p['detail.color'] ?? 'muted' }, 'cell.', { font: 'mono', size: 10, weight: 400, color: 'muted' });
  const strong = textAttrs(look, { ...p, 'cell.weight': '600' }, 'cell.', { font: 'mono', size: 10, weight: 600, color: 'ink' });
  const center = p.align === 'center', rule = col(look, p.rule ?? 'ink/0.1');
  rows.forEach((row, i) => {
    if (row.kind === 'rule') { out.push(`<line x1="${s.x}" y1="${row.y}" x2="${x2}" y2="${row.y}" stroke="${stroke}" stroke-width="${sw}"/>`); return; }
    const fill = row.p.fill ?? (row.kind === 'head' ? p['head.fill'] ?? 'ink/0.06' : undefined);
    if (fill && fill !== 'none') out.push(`<rect x="${s.x + sw / 2}" y="${row.y}" width="${s.w - sw}" height="${row.h - (i === rows.length - 1 ? sw / 2 : 0)}" fill="${col(look, fill, p.fill)}"/>`);
    const prev = rows[i - 1];
    if (prev && prev.kind !== 'rule' && p.rules !== '0') out.push(`<line x1="${s.x}" y1="${row.y}" x2="${x2}" y2="${row.y}" stroke="${rule}" stroke-width="0.8"/>`);
    row.cells.forEach((cell, j) => {
      const c = cols[j]; if (!c) return;
      // one cell can have its own tint and text colour: fill.2=accent/0.2 color.2=accent (columns count from 1)
      const cf = row.p[`fill.${j + 1}`], cc = row.p[`color.${j + 1}`], g = num(p['cell.gap'], 16);
      if (cf && cf !== 'none') {
        const x0 = j === 0 ? s.x + sw / 2 : s.x + c.x - g / 2, x1 = j === cols.length - 1 ? x2 - sw / 2 : s.x + cols[j + 1].x - g / 2;
        out.push(`<rect x="${r2(x0)}" y="${row.y}" width="${r2(x1 - x0)}" height="${row.h}" fill="${col(look, cf, p.fill)}"/>`);
      }
      if (cell === '') return;
      const base = row.kind === 'head' ? strong : j === 0 ? first : rest;
      // a replacer function, never a replacement string: "$'" and "$`" in a colour from the file must stay plain text
      const a = cc ? { ...base, a: base.a.replace(/fill="[^"]*"/, () => `fill="${col(look, cc)}"`) } : base;
      const mid = center && j > 0, cx = r2(s.x + c.x + (mid ? c.w / 2 : 0)), cy = r2(row.y + row.h / 2 + a.size * 0.36);
      if (needsRuns(look, cell)) {
        // a cell with runs ({badge: PK} NN, {muted: …}) is drawn run by run, from the cell's own colour and weight
        const colour = cc || (row.kind === 'head' || j === 0 ? p['cell.color'] ?? 'ink' : p['detail.color'] ?? 'muted');
        out.push(runsSvg(look, cell, cx, cy, mid ? 'middle' : 'start', { font: a.font, size: a.size, weight: a.weight, color: colour, spacing: a.spacing, italic: p['cell.italic'] === '1' }));
      } else out.push(`<text x="${cx}" y="${cy}"${mid ? ' text-anchor="middle"' : ''} ${a.a}>${esc(cell)}</text>`);
    });
  });
  if (p.grid === '1' && rows.length) for (const c of cols.slice(1)) {
    const gx = r2(s.x + c.x - num(p['cell.gap'], 16) / 2);
    out.push(`<line x1="${gx}" y1="${s.y + headH}" x2="${gx}" y2="${s.y + s.h}" stroke="${rule}" stroke-width="0.8"/>`);
  }
  let border = `fill="none" stroke="${stroke}"`;
  if (p.stroke && p.stroke !== 'none') border += ` stroke-width="${sw}"`;
  if (p.dash && p.dash !== 'none') border += ` stroke-dasharray="${esc(p.dash)}"`;
  out.push(roughOf(p) ? sketchSvg(rectD(s.x, s.y, s.w, s.h, r), border, roughOf(p)) : `<rect x="${s.x}" y="${s.y}" width="${s.w}" height="${s.h}"${r ? ` rx="${r}"` : ''} ${border}/>`);
  out.push(...overlay(look, s));
  return out.join('\n');
}

// Where a shape's icon goes and how far it pushes the text. Shared with the checker.
export function iconBox(s: Shape): { x: number; y: number; size: number; dx: number; dy: number; block?: number; room?: number } | null {
  const p = s.p;
  if (!p.icon || p.icon === 'none') return null;
  // icon.pos=corner: a tab in the top-left corner, as a group's icon is drawn in a cloud provider's diagrams
  if (p['icon.pos'] === 'corner') return { x: s.x, y: s.y, size: num(p['icon.size'], 24), dx: 0, dy: 0 };
  const hasText = !!(s.text || p.sub) && p['title.pos'] !== 'top';
  const size = num(p['icon.size'], hasText ? 20 : Math.max(8, Math.min(s.w, s.h, 96) - (s.style === 'icon' ? 0 : 16)));
  if (!hasText) return { x: s.x + (s.w - size) / 2, y: s.y + (s.h - size) / 2, size, dx: 0, dy: 0 };
  // icon.block: the icon sits centred in a strip down the left side (icon.block.w wide, square by default) and
  // the text starts 12px after the strip
  if (p['icon.block'] && p['icon.block'] !== 'none' && (p['icon.pos'] ?? 'left') === 'left' && s.shape === 'rect') {
    const bw = num(p['icon.block.w'], s.h);
    return { x: s.x + (bw - size) / 2, y: s.y + (s.h - size) / 2, size, dx: bw / 2, dy: 0, block: bw };
  }
  if (p['icon.pos'] === 'top') {
    // icon.bg: a square or circle behind the icon, which the text keeps clear of
    const room = iconBg(p) ? num(p['icon.bg.size'], size + 24) : size;
    return { x: s.x + (s.w - size) / 2, y: 0, size, dx: 0, dy: (room + 6) / 2, room }; // y set by the caller from the text block
  }
  if (p['title.align'] === 'left' || p['title.align'] === 'right') return { x: s.x + 12, y: s.y + (s.h - size) / 2, size, dx: (size + 8) / 2, dy: 0 };
  // centred text: the icon sits right beside it, and the pair is centred in the box
  const widths = [
    ...(s.text ? s.text.split('\n') : []).map((l) => textWidth(p['title.caps'] === '1' ? l.toUpperCase() : l, num(p['title.size'], 12), p['title.font'] ?? 'sans', num(p['title.weight'], 600), num(p['title.spacing'], 0))),
    ...(p.sub ? p.sub.split('\n') : []).map((l) => textWidth(l, num(p['sub.size'], 9), p['sub.font'] ?? 'mono', 400, 0)),
  ];
  const tw = Math.max(0, ...widths), x = Math.max(s.x + 8, s.x + (s.w - (size + 8 + tw)) / 2);
  return { x, y: s.y + (s.h - size) / 2, size, dx: (size + 8) / 2, dy: 0 };
}

// A built-in icon (Phosphor) is drawn in icon.color, as an outline (the default), solid, or duotone: the
// outline over a tint, which is icon.fill when set and a light shade of icon.color otherwise. An outline
// with icon.fill gets the same tint under it. icon.width picks the outline's weight (thin, light, regular,
// bold) nearest that line thickness, in pixels at the size the icon is drawn.
// A look's own icon is an outline in a 24 box, drawn with icon.color as its line, icon.fill inside its
// closed parts, and icon.width as the line's thickness; it has no solid or duotone version.
const iconBg = (p: Props) => !!p['icon.bg'] && p['icon.bg'] !== 'none';

// icon.bg=colour: a filled square (or circle, icon.bg.shape=circle) behind the icon, icon.bg.size across (the icon
// plus 12px each side by default), as IBM draws a small node: a coloured square with a white icon, its name under it
function drawIcon(look: Look, p: Props, x: number, y: number, size: number): string {
  if (!iconBg(p)) return drawIconOnly(look, p, x, y, size);
  const b = num(p['icon.bg.size'], size + 24), cx = x + size / 2, cy = y + size / 2;
  const disc = (e: number, dx: number, dy: number, fill: string) => p['icon.bg.shape'] === 'circle'
    ? `<circle cx="${r2(cx + dx)}" cy="${r2(cy + dy)}" r="${r2(b / 2 + e)}" ${fill}/>`
    : `<rect x="${r2(cx - b / 2 - e + dx)}" y="${r2(cy - b / 2 - e + dy)}" width="${r2(b + e * 2)}" height="${r2(b + e * 2)}" ${fill}/>`;
  // icon.bg.shadow: a soft shadow under it, as shadow= lays under a shape (icon.bg.shadow.size, .dx, .dy)
  let under = '';
  if (p['icon.bg.shadow'] && p['icon.bg.shadow'] !== 'none') {
    const ss = num(p['icon.bg.shadow.size'], 8), sdx = num(p['icon.bg.shadow.dx'], 0), sdy = num(p['icon.bg.shadow.dy'], 3), sc = col(look, p['icon.bg.shadow']);
    for (let i = SHADOW_STEPS; i >= 1; i--) under += disc(r2((ss * i) / SHADOW_STEPS), sdx, sdy, `fill="${sc}" fill-opacity="${r2(1 / SHADOW_STEPS)}"`);
  }
  return under + disc(0, 0, 0, `fill="${col(look, p['icon.bg'])}"`) + drawIconOnly(look, p, x, y, size);
}

function drawIconOnly(look: Look, p: Props, x: number, y: number, size: number): string {
  const name = iconStandIn(look, p.icon) ?? p.icon, img = look.images.get(name);
  // an icon file is shown as an image, in its own colours; it is never inlined
  if (img) return isIconUri(img) ? `<image x="${r2(x)}" y="${r2(y)}" width="${r2(size)}" height="${r2(size)}" href="${esc(img)}"/>` : '';
  const ink = col(look, p['icon.color'] ?? p['title.color'] ?? 'ink');
  const ownFill = p['icon.fill'] && p['icon.fill'] !== 'none' ? col(look, p['icon.fill']) : null;
  const px = num(p['icon.width'], 0);
  if (isBuiltIn(look, name)) {
    const style = (['solid', 'duotone'].includes(p['icon.style']) ? p['icon.style'] : 'outline') as IconStyle;
    const { tint, front } = iconLayers(name, style, weightFor(px > 0 ? (px * ICON_BOX) / size : undefined));
    const under = style === 'duotone' ? ownFill ?? ink : style === 'outline' ? ownFill : null;
    const tintPaths = under ? tint.map((d) => `<path d="${esc(d)}" fill="${under}"${ownFill ? '' : ' fill-opacity="0.2"'}/>`).join('') : '';
    return `<g transform="translate(${r2(x)} ${r2(y)}) scale(${+(size / ICON_BOX).toFixed(5)})">${tintPaths}<g fill="${ink}">${front.map((d) => `<path d="${esc(d)}"/>`).join('')}</g></g>`;
  }
  const k = r2(size / 24), fill = ownFill ?? 'none';
  const sw = px > 0 ? Math.min(px, 8) / k : Math.max(1.5, 1.2 / k);
  const paths = (look.icons.get(name) ?? []).map((d) => `<path d="${esc(d)}"/>`).join('');
  return `<g transform="translate(${r2(x)} ${r2(y)}) scale(${k})" fill="${fill}" stroke="${ink}" stroke-width="${r2(sw)}" stroke-linecap="round" stroke-linejoin="round">${paths}</g>`;
}

// An icon that is the shape itself, with no box around it: fill=, stroke= and sw= style the icon,
// and its text is a caption centred underneath (captionBox in scene.ts measures it the same way).
function drawIconShape(look: Look, s: Shape): string {
  const p = s.p, size = Math.min(s.w, s.h), out: string[] = [];
  const ip: Props = { ...p, 'icon.fill': p.fill ?? p['icon.fill'] ?? 'none', 'icon.color': p.stroke ?? p['icon.color'] ?? 'ink', 'icon.width': p.sw ?? p['icon.width'] ?? '' };
  if (p.icon && p.icon !== 'none') out.push(drawIcon(look, ip, s.x + (s.w - size) / 2, s.y + (s.h - size) / 2, size));
  const cx = s.x + s.w / 2;
  let y = s.y + s.h + ICON_CAPTION_GAP;
  if (s.text) {
    const t = textAttrs(look, p, 'title.', { font: 'sans', size: 11, weight: 600, color: 'ink' }), lh = Math.round(t.size * 1.17);
    (p['title.caps'] === '1' ? s.text.toUpperCase() : s.text).split('\n').forEach((l) => { out.push(`<text x="${cx}" y="${r2(y + t.size * 0.86)}" text-anchor="middle" ${t.a}>${esc(l)}</text>`); y += lh; });
  }
  if (p.sub) {
    const t = textAttrs(look, p, 'sub.', { font: 'mono', size: 9, weight: 400, color: 'muted' }), lh = Math.round(t.size * 1.3);
    y += 2;
    p.sub.split('\n').forEach((l) => { out.push(`<text x="${cx}" y="${r2(y + t.size * 0.86)}" text-anchor="middle" ${t.a}>${esc(l)}</text>`); y += lh; });
  }
  return out.join('\n');
}

export function drawShape(look: Look, s: Shape): string {
  if (s.shape === 'legend') return drawLegend(look, s);
  if (s.shape === 'table') return drawTable(look, s);
  if (s.shape === 'chart') return drawChart(look, s);
  if (s.shape === 'icon') return [...deck(look, s), drawIconShape(look, s)].join('\n');
  const p = s.p, out: string[] = [];
  const paper = col(look, look.canvas.paper ?? 'paper');
  out.push(...underlay(look, s));
  if (!s.back && p.mask !== '0' && p.fill && p.fill !== 'none') out.push(outline(s, `fill="${paper}"`));
  const under = hatchFill(look, p) ?? dotFill(look, p) ?? undefined;
  // offset=dx,dy prints the fill out of register with the outline; blend=multiply lets inks overprint
  const off = /^(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)$/.exec(p.offset ?? ''), blend = blendOf(p);
  if (off || blend) {
    const f = off ? shifted(s, +off[1], +off[2]) : s;
    if (p.fill && p.fill !== 'none') out.push(outlinePlain(f, `fill="${col(look, p.fill)}" stroke="none"${blend}`));
    if (under) out.push(outlinePlain(f, `fill="${under}" stroke="none"${blend}`));
    out.push(outline(s, strokeAttrs(look, { ...p, fill: 'none' })));
  } else out.push(outline(s, strokeAttrs(look, p), under));
  out.push(...overlay(look, s));
  let cxm = s.x + s.w / 2, cym = s.y + s.h / 2;
  if (s.shape === 'polygon' && s.poly && s.p.open !== '1') {
    // text sits at the centre of the outline's area, so it lands in the wide part of a triangle
    let A = 0, gx = 0, gy = 0;
    s.poly.forEach((q, i) => { const n = s.poly![(i + 1) % s.poly!.length], k = q.x * n.y - n.x * q.y; A += k; gx += (q.x + n.x) * k; gy += (q.y + n.y) * k; });
    if (Math.abs(A) > 1) { cxm = r2(gx / (3 * A)); cym = r2(gy / (3 * A)); }
  }
  if (s.shape === 'arc' && Math.abs(num(p.to, 360) - num(p.from, 0)) < 360) {
    // text sits in the middle of the slice, not the middle of the whole circle
    const mid = ((num(p.from, 0) + num(p.to, 360)) / 2) * (Math.PI / 180), inner = num(p.inner, 0), k = inner > 0 ? (1 + inner) / 2 : 0.62;
    cxm = r2(cxm + (s.w / 2) * k * Math.sin(mid)); cym = r2(cym - (s.h / 2) * k * Math.cos(mid));
  }
  if (p.ghost) {
    const t = textAttrs(look, p, 'ghost.', { font: 'mono', size: 32, weight: 600, color: 'ink/0.06' });
    out.push(`<text x="${s.x + s.w - 8}" y="${s.y + s.h - 4}" text-anchor="end" ${t.a}>${esc(p.ghost)}</text>`);
  }
  const title = textAttrs(look, p, 'title.', { font: 'sans', size: 12, weight: 600, color: 'ink' });
  const card = isCard(s);
  // a kicker takes the top 20pt, so the name centres in what is left under it
  if (p.kicker && !card && p['title.pos'] !== 'top') cym += 10;
  let tb = p.tag ? tagLayout(s, look, textBlock(s, title.size), title.size, cym + (iconBox(s)?.dy ?? 0)) : null;
  // with a caption across the top (a zone's), the tag sits on the caption's row at its left end, and a
  // left-aligned caption starts after it, so the two never overlap
  const capTop = !!s.text && p['title.pos'] === 'top';
  const capOwn = p['title.dy'] !== undefined || p['title.fill'] !== undefined;
  const capH = capOwn ? Math.max(12, Math.ceil(title.size + 4)) : 12, capY = num(p['title.dy'], 0) + 4;
  if (tb && capTop) tb = { ...tb, x: 12, y: capY + Math.round((capH - tb.h) / 2) };
  // a left-aligned caption starts after the tag, and after an icon in the corner (8px beyond the tab)
  const corner = capTop && p['icon.pos'] === 'corner' && p.icon && p.icon !== 'none' ? num(p['icon.size'], 24) - 4 : 0;
  const tagRoom = (tb && capTop ? tagWidth(look, p) + 4 : 0) + corner;
  if (tb) {
    const t = textAttrs(look, p, 'tag.', { font: 'mono', size: 7, weight: 400, color: 'muted' });
    const tw = tagWidth(look, p);
    out.push(`<rect x="${s.x + tb.x}" y="${s.y + tb.y}" width="${tw}" height="${tb.h}" rx="2" ${tagPaint(look, p, '')} stroke-width="0.8"/>`);
    out.push(`<text x="${s.x + tb.x + tw / 2}" y="${r2(s.y + tb.y + tb.h / 2 + t.size * 0.36)}" text-anchor="middle" ${t.a}>${esc(p.tag)}</text>`);
  }
  out.push(...cornerTags(look, s));
  if (p.kicker && p['title.pos'] !== 'top') out.push(drawKicker(look, s, tb));
  const ib = iconBox(s);
  if (ib) { cxm += ib.dx; cym += ib.dy; }
  // icon.dx and icon.dy move the icon from where it would sit (a group's badge out onto its corner)
  const idx = num(p['icon.dx'], 0), idy = num(p['icon.dy'], 0);
  if (ib && !(ib.dy > 0)) out.push(drawIcon(look, p, ib.x + idx, ib.y + idy, ib.size));
  if (card) out.push(...drawCard(look, s, title));
  else if (s.text && p['title.pos'] === 'top') {
    const txt = p['title.caps'] === '1' ? s.text.toUpperCase() : s.text;
    // the plate is the text as drawn in the look's font plus 6px either side
    const tw = Math.ceil(measureText(look, txt, title.size, title.font, title.weight, title.spacing) + 12);
    // a caption on the top edge: centred, or at the left or right corner with title.align
    const al = p['title.align'], mid = al === 'left' ? s.x + 12 + tagRoom + tw / 2 : al === 'right' ? s.x + s.w - 12 - tw / 2 : cxm;
    // title.dy moves the caption off the edge and title.fill colours its plate (none for no plate); a look that
    // sets either gets a plate sized to its type, the others keep the 12px plate they have always had
    const own = p['title.dy'] !== undefined || p['title.fill'] !== undefined;
    const ty = s.y + num(p['title.dy'], 0), th = own ? Math.max(12, Math.ceil(title.size + 4)) : 12;
    // A plate that crosses the outline is paper, so the edge stops at the words. One that sits inside the
    // shape is the shape's own fill laid over paper, so it reads as the shape and only keeps the page's
    // dots and hatching off the text.
    if (p['title.fill'] !== 'none') {
      const rect = (fill: string) => `<rect x="${r2(mid - tw / 2)}" y="${ty + 4}" width="${tw}" height="${th}" rx="2" fill="${fill}"/>`;
      out.push(rect(col(look, p['title.fill'] ?? look.canvas.paper ?? 'paper')));
      const inside = p['title.fill'] === undefined && ty + 4 >= s.y + num(p.sw, 1) / 2 && !p.offset && !blendOf(p);
      if (inside && p.fill && p.fill !== 'none') out.push(rect(col(look, p.fill)));
    }
    out.push(`<text x="${mid}" y="${own ? r2(ty + 4 + th / 2 + title.size * 0.36) : s.y + 13}" text-anchor="middle" ${title.a}>${esc(txt)}</text>`);
  } else if (s.text || p.sub) {
    const lines = s.text ? (p['title.caps'] === '1' ? s.text.toUpperCase() : s.text).split('\n') : [];
    const lh = Math.round(title.size * 1.17);
    const sub = textAttrs(look, p, 'sub.', { font: 'mono', size: 9, weight: 400, color: 'muted' });
    const subs = p.sub ? p.sub.split('\n') : [], slh = Math.round(sub.size * 1.3);
    const block = lines.length * lh + (subs.length ? sub.size + 7 + (subs.length - 1) * slh : 0);
    // centred a little low under a corner tag, and never closer than 3px below it
    const top = tb ? tb.top : cym - block / 2;
    if (ib && ib.dy > 0) { const room = ib.room ?? ib.size; out.push(drawIcon(look, p, ib.x + idx, top - room - 6 + (room - ib.size) / 2 + idy, ib.size)); }
    const al = p['title.align'], tx = al === 'left' ? (ib?.block ? s.x + ib.block + 12 : s.x + 12 + (ib && ib.dx ? ib.size + 8 : 0)) : al === 'right' ? s.x + s.w - 12 : cxm, anchor = al === 'left' ? 'start' : al === 'right' ? 'end' : 'middle';
    // a line with runs ({muted: ...}, a chip) is laid out run by run; a plain one is one text, as it always was
    const tBase: RunBase = { font: title.font, size: title.size, weight: title.weight, color: p['title.color'] ?? 'ink', spacing: title.spacing, italic: p['title.italic'] === '1' };
    const sBase: RunBase = { font: sub.font, size: sub.size, weight: sub.weight, color: p['sub.color'] ?? 'muted', spacing: sub.spacing, italic: p['sub.italic'] === '1' };
    lines.forEach((l, i) => {
      const y = r2(top + title.size * 0.86 + i * lh);
      out.push(needsRuns(look, l) ? runsSvg(look, l, tx, y, anchor, tBase) : `<text x="${tx}" y="${y}" text-anchor="${anchor}" ${title.a}>${esc(l)}</text>`);
    });
    subs.forEach((l, i) => {
      const y = r2(top + lines.length * lh + sub.size + 3 + i * slh);
      out.push(needsRuns(look, l) ? runsSvg(look, l, tx, y, anchor, sBase) : `<text x="${tx}" y="${y}" text-anchor="${anchor}" ${sub.a}>${esc(l)}</text>`);
    });
    if (p.value) out.push(drawValue(look, s, r2(top + title.size * 0.86)));
  }
  return out.join('\n');
}

// value="..." on a box: a figure or note at the right end of the name's first line.
function drawValue(look: Look, s: Shape, y: number): string {
  const v = textAttrs(look, s.p, 'value.', { font: 'mono', size: 9, weight: 400, color: 'muted' });
  const base: RunBase = { font: v.font, size: v.size, weight: v.weight, color: s.p['value.color'] ?? 'muted', spacing: v.spacing, italic: s.p['value.italic'] === '1' };
  const x = s.x + s.w - CARD_PAD, t = s.p.value!;
  return needsRuns(look, t) ? runsSvg(look, t, x, y, 'end', base) : `<text x="${x}" y="${y}" text-anchor="end" ${v.a}>${esc(t)}</text>`;
}

// kicker="..." on a table: a small caps line at the top of the header, lined up with the name (left or centred)
function tableKicker(look: Look, s: Shape, x: number, anchor: string): string {
  const k = textAttrs(look, s.p, 'kicker.', { font: 'mono', size: 8, weight: 400, color: look.colors.has('soft') ? 'soft' : 'muted' });
  const caps = s.p['kicker.caps'] !== '0', spacing = s.p['kicker.spacing'] === undefined ? ` letter-spacing="${r2(0.12 * k.size)}"` : '';
  return `<text x="${x}" y="${r2(s.y + 8 + k.size)}" text-anchor="${anchor}" ${k.a}${spacing}>${esc(caps ? s.p.kicker!.toUpperCase() : s.p.kicker!)}</text>`;
}

// kicker="..." on a box: a small caps line at its top left (after the tag, when it has one), as diagram-design heads a card.
function drawKicker(look: Look, s: Shape, tb: { x: number; y: number; h: number } | null): string {
  const k = textAttrs(look, s.p, 'kicker.', { font: 'mono', size: 8, weight: 400, color: look.colors.has('soft') ? 'soft' : 'muted' });
  const caps = s.p['kicker.caps'] !== '0', spacing = s.p['kicker.spacing'] === undefined ? ` letter-spacing="${r2(0.12 * k.size)}"` : '';
  const x = tb ? s.x + tb.x + tagWidth(look, s.p) + 6 : s.x + CARD_PAD;
  const y = tb ? r2(s.y + tb.y + tb.h / 2 + k.size * 0.36) : s.y + 15;
  return `<text x="${x}" y="${y}" ${k.a}${spacing}>${esc(caps ? s.p.kicker!.toUpperCase() : s.p.kicker!)}</text>`;
}

// A tag's box: no fill and a faint outline, or tag.fill= / tag.border= (a coloured type chip). A corner tag can have
// its own: tag.tr.fill=, tag.tr.border= (corner is tr, bl or br; '' for the tag in the top-left corner).
function tagPaint(look: Look, p: Props, corner: string): string {
  const own = `tag.${corner}.`, k = (x: string) => (corner ? p[own + x] : undefined) ?? p['tag.' + x];
  const fill = k('fill');
  return `fill="${fill && fill !== 'none' ? col(look, fill) : 'none'}" stroke="${col(look, k('border') ?? 'muted/0.4')}"`;
}
// A corner tag's text in its own colour, tag.tr.color= (tag.color= colours every tag through its text attributes).
function tagInk(look: Look, p: Props, corner: string, a: string): string {
  const key = `tag.${corner}.color`, c = p[key];
  // a replacer function, never a replacement string: "$'" and "$`" in a colour from the file must stay plain text
  return c ? a.replace(/fill="[^"]*"/, () => `fill="${col(look, c)}"`) : a;
}

// tag.tr=, tag.bl= and tag.br=: more corner tags, at the top right and the bottom corners, drawn like the tag.
function cornerTags(look: Look, s: Shape): string[] {
  const out: string[] = [], p = s.p;
  const t = textAttrs(look, p, 'tag.', { font: 'mono', size: 7, weight: 400, color: 'muted' }), h = Math.max(12, Math.ceil(t.size + 4));
  for (const corner of ['tr', 'bl', 'br']) {
    const v = p['tag.' + corner];
    if (!v) continue;
    const w = tagWidth(look, { ...p, tag: v });
    const x = corner === 'bl' ? s.x + 8 : s.x + s.w - 8 - w, y = corner === 'tr' ? s.y + 8 : s.y + s.h - 8 - h;
    out.push(`<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="2" ${tagPaint(look, p, corner)} stroke-width="0.8"/>`);
    out.push(`<text x="${x + w / 2}" y="${r2(y + h / 2 + t.size * 0.36)}" text-anchor="middle" ${tagInk(look, p, corner, t.a)}>${esc(v)}</text>`);
  }
  return out;
}

// A card's name, second line and rows, left-aligned from its top (see layoutCard). A row is a line of text in its
// text style (style=, sans 10 by default), with an optional second "value" at the right end; --- is a hairline.
function drawCard(look: Look, s: Shape, title: ReturnType<typeof textAttrs>): string[] {
  const p = s.p, out: string[] = [], x = s.x + CARD_PAD, x2 = s.x + s.w - CARD_PAD;
  const sub = textAttrs(look, p, 'sub.', { font: 'mono', size: 9, weight: 400, color: 'muted' });
  const lines = s.text ? (p['title.caps'] === '1' ? s.text.toUpperCase() : s.text).split('\n') : [];
  const lh = Math.round(title.size * 1.17), slh = Math.round(sub.size * 1.3), top = cardTop(s);
  // runs keep the italic the plain lines take from title.italic and sub.italic
  const tBase: RunBase = { font: title.font, size: title.size, weight: title.weight, color: p['title.color'] ?? 'ink', spacing: title.spacing, italic: p['title.italic'] === '1' };
  const sBase: RunBase = { font: sub.font, size: sub.size, weight: sub.weight, color: p['sub.color'] ?? 'muted', spacing: sub.spacing, italic: p['sub.italic'] === '1' };
  lines.forEach((l, i) => out.push(runsSvgOr(look, l, x, r2(top + title.size * 0.86 + i * lh), tBase, title.a)));
  (p.sub ? p.sub.split('\n') : []).forEach((l, i) => out.push(runsSvgOr(look, l, x, r2(top + lines.length * lh + sub.size + 3 + i * slh), sBase, sub.a)));
  if (p.value && lines.length) out.push(drawValue(look, s, r2(top + title.size * 0.86)));
  for (const r of s.rows ?? []) {
    if (r.kind === 'rule') {
      const y = r2(r.y + r.h / 2);
      out.push(`<line x1="${x}" y1="${y}" x2="${x2}" y2="${y}" stroke="${col(look, p.rule ?? 'ink/0.12')}" stroke-width="0.8"/>`);
      continue;
    }
    const rp = rowStyle(look, r), a = textAttrs(look, rp, '', { font: 'sans', size: 10, weight: 400, color: 'ink' });
    const base: RunBase = { font: a.font, size: a.size, weight: a.weight, color: rp.color ?? 'ink', spacing: a.spacing, italic: rp.italic === '1' };
    const y = r2(r.y + a.size * 1.05), caps = (t: string) => (rp.caps === '1' ? t.toUpperCase() : t);
    // a list row: its number or bullet in the gutter, in list.color (muted unless given), the text after it
    const gx = x + listGutter(look, r), mark = col(look, rp['list.color'] ?? 'muted');
    if (r.mark) out.push(`<text x="${r2(gx - 6)}" y="${y}" text-anchor="end" ${a.a.replace(/fill="[^"]*"/, () => `fill="${mark}"`)}>${esc(r.mark)}</text>`);
    else if (rp.list === 'dot') out.push(`<circle cx="${r2(x + a.size * 0.3)}" cy="${r2(y - a.size * 0.33)}" r="${r2(a.size * 0.18)}" fill="${mark}"/>`);
    // a wrapped row draws its lines one under the other, each lh further down
    if (r.lines) r.lines.forEach((l, i) => out.push(runsSvgOr(look, l, gx, r2(y + i * r.lh!), base, a.a)));
    else if (r.cells[0]) out.push(runsSvgOr(look, caps(r.cells[0]), gx, y, base, a.a));
    if (r.cells[1]) {
      const v = { ...base, color: rp['value.color'] ?? 'muted', weight: 400 };
      out.push(needsRuns(look, r.cells[1]) ? runsSvg(look, r.cells[1], x2, y, 'end', v) : `<text x="${x2}" y="${y}" text-anchor="end" ${a.a.replace(/fill="[^"]*"/, () => `fill="${col(look, v.color)}"`).replace(/ font-weight="[^"]*"/, '')}>${esc(r.cells[1])}</text>`);
    }
  }
  return out;
}

// One left-aligned line: with its runs when it has any, else a plain text with the given attributes.
function runsSvgOr(look: Look, l: string, x: number, y: number, base: RunBase, attrs: string): string {
  return needsRuns(look, l) ? runsSvg(look, l, x, y, 'start', base) : `<text x="${x}" y="${y}" ${attrs}>${esc(l)}</text>`;
}

// hop=1: where a line crosses another line's straight run at right angles it bumps over it in a half circle of
// this radius (diagram-design's bridge). Both runs keep this far plus 8 clear of their ends, so a hop never meets
// a bend, a head or a box edge. The author puts it on the less important of the two lines.
// A diagram file is untrusted (the Worker draws public files) and every hop line is checked against every other
// line, so a drawing whose lines have more than HOP_POINTS points in all draws no hops, each line has at most
// HOP_MAX, and a crossing repeated by lines drawn over each other is one hop: the work and the SVG stay bounded.
const HOP = 8, HOP_POINTS = 5000, HOP_MAX = 32;
function hopsOf(c: Conn, all: Conn[]): Pt[] {
  if (c.p.hop !== '1' || c.curve) return [];
  let total = 0;
  for (const o of all) if ((total += o.pts.length) > HOP_POINTS) return [];
  const runs = (pts: Pt[]) => pts.slice(1).map((b, i) => [pts[i], b] as const).filter(([a, b]) => (a.x === b.x) !== (a.y === b.y));
  const inside = (u: number, v: number, w: number) => w > Math.min(u, v) + HOP + 8 && w < Math.max(u, v) - HOP - 8;
  const mine = runs(c.pts), out: Pt[] = [];
  for (const o of all) {
    if (o === c || o.curve) continue;
    for (const [p, q] of runs(o.pts)) for (const [a, b] of mine) {
      const flat = a.y === b.y;
      if (flat === (p.y === q.y)) continue;
      const x = flat ? p.x : a.x, y = flat ? a.y : p.y;
      if (!(flat ? inside(a.x, b.x, x) && inside(p.y, q.y, y) : inside(a.y, b.y, y) && inside(p.x, q.x, x))) continue;
      if (!out.some((h) => h.x === x && h.y === y)) out.push({ x, y });
      if (out.length >= HOP_MAX) return out;
    }
  }
  return out;
}

function pathD(pts: Pt[], radius: number, trimEnd: number, trimStart: number, hops: Pt[] = []): string {
  const P = pts.map((p) => ({ ...p }));
  const trim = (i: number, j: number, by: number) => {
    const dx = P[j].x - P[i].x, dy = P[j].y - P[i].y, len = Math.hypot(dx, dy);
    if (len > by + 1) { P[i].x += (dx / len) * by; P[i].y += (dy / len) * by; }
  };
  if (trimEnd) trim(P.length - 1, P.length - 2, trimEnd);
  if (trimStart) trim(0, 1, trimStart);
  let d = `M ${r2(P[0].x)},${r2(P[0].y)}`;
  for (let i = 1; i < P.length; i++) {
    const cur = P[i], prev = P[i - 1], next = P[i + 1];
    // the hops on this run, nearest first: a horizontal run bumps up, a vertical one to the left
    const flat = prev.y === cur.y, len = Math.hypot(cur.x - prev.x, cur.y - prev.y);
    if (hops.length && len) {
      const ux = (cur.x - prev.x) / len, uy = (cur.y - prev.y) / len;
      const on = hops.filter((h) => (flat ? h.y === prev.y && (h.x - prev.x) * ux > 0 && (cur.x - h.x) * ux > 0 : prev.x === cur.x && h.x === prev.x && (h.y - prev.y) * uy > 0 && (cur.y - h.y) * uy > 0));
      on.sort((a, b) => Math.hypot(a.x - prev.x, a.y - prev.y) - Math.hypot(b.x - prev.x, b.y - prev.y));
      for (const h of on) {
        const sweep = flat ? (ux > 0 ? 1 : 0) : uy > 0 ? 0 : 1;
        d += ` L ${r2(h.x - ux * HOP)},${r2(h.y - uy * HOP)} A ${HOP} ${HOP} 0 0 ${sweep} ${r2(h.x + ux * HOP)},${r2(h.y + uy * HOP)}`;
      }
    }
    if (!next || !radius) { d += ` L ${r2(cur.x)},${r2(cur.y)}`; continue; }
    const l1 = Math.hypot(cur.x - prev.x, cur.y - prev.y), l2 = Math.hypot(next.x - cur.x, next.y - cur.y);
    const r = Math.min(radius, l1 / 2, l2 / 2);
    const a = { x: cur.x - ((cur.x - prev.x) / l1) * r, y: cur.y - ((cur.y - prev.y) / l1) * r };
    const b = { x: cur.x + ((next.x - cur.x) / l2) * r, y: cur.y + ((next.y - cur.y) / l2) * r };
    d += ` L ${r2(a.x)},${r2(a.y)} Q ${cur.x},${cur.y} ${r2(b.x)},${r2(b.y)}`;
  }
  return d;
}

// How tall a shape's title and sub lines are together.
export function textBlock(s: Shape, titleSize: number): number {
  return textBlockOf(s.text, s.p, titleSize);
}

// Where a corner tag and the text under it sit on a shape. The tag keeps clear of the outline (further
// from a hand-drawn one, whose wobble would touch it) and is as tall as its text needs; the text block
// sits a little below centre, moved down to start 3px under the tag. A box short of room first gives up
// some margin (the tag 2px higher, the text 2px nearer the bottom); fits says whether that was enough.
export function tagLayout(s: Shape, look: Look, block: number, titleSize: number, cym: number) {
  const p = s.p, rough = p.sketch === '0' ? 0 : Math.max(0, Math.min(num(look.canvas.sketch, 0), 4));
  const x = 8 + (rough ? 2 : 0), h = Math.max(12, Math.ceil(num(p['tag.size'], 7) + 4)), glyph = titleSize * 0.14;
  // on a shape that is not a box (a cylinder's cap, an ellipse, a diamond) the tag moves down off the outline
  const below = outlineClear(s, x, tagWidth(look, p), h, 6, 3 + rough);
  const at = (y: number, pad: number) => {
    const clear = s.y + y + h + 3 - glyph, floor = s.y + s.h - pad - block;
    return { y, top: Math.min(Math.max(cym - block / 2 + 8, clear), Math.max(floor, cym - block / 2)), fits: clear <= floor + 0.5 };
  };
  const roomy = at(Math.max(8, below), 4), tight = roomy.fits ? roomy : at(Math.max(6, below), 2);
  if (!roomy.fits && !tight.fits) {
    // the centred lines level with the tag start right of it: the two never touch, so the text keeps its place
    const y = Math.max(8, below), top = Math.min(cym - block / 2 + 8, Math.max(s.y + s.h - 4 - block, cym - block / 2));
    if (besideTag(s, look, x + tagWidth(look, p), s.y + y - 2, s.y + y + h + 2, top)) return { x, h, y, top, fits: true };
  }
  return { x, h, ...(tight.fits ? tight : roomy) };
}

// Whether every line of a shape's centred text that is level with y0..y1 starts at least 2px right of
// `right` (measured from the shape's left), with the text block starting at `top`.
function besideTag(s: Shape, look: Look, right: number, y0: number, y1: number, top: number): boolean {
  const p = s.p;
  if (p['title.align'] || p.icon) return false;
  const title = textAttrs(look, p, 'title.', { font: 'sans', size: 12, weight: 600, color: 'ink' });
  const sub = textAttrs(look, p, 'sub.', { font: 'mono', size: 9, weight: 400, color: 'muted' });
  const lines = s.text ? (p['title.caps'] === '1' ? s.text.toUpperCase() : s.text).split('\n') : [];
  const lh = Math.round(title.size * 1.17), slh = Math.round(sub.size * 1.3), subs = p.sub ? p.sub.split('\n') : [];
  // each line's ink, from its cap top to just under its baseline
  const rows = [
    ...lines.map((l, i) => ({ w: textWidth(l, title.size, title.font, title.weight, title.spacing), a: top + i * lh + title.size * 0.14, b: top + i * lh + title.size * 1.05 })),
    ...subs.map((l, i) => { const base = top + lines.length * lh + sub.size + 3 + i * slh; return { w: textWidth(l, sub.size, sub.font, 400, sub.spacing), a: base - sub.size * 0.75, b: base + sub.size * 0.2 }; }),
  ];
  return rows.every((r) => r.b < y0 || r.a > y1 || s.w / 2 - r.w / 2 >= right + 2);
}

// How wide a shape's corner tag is.
export function tagWidth(look: Look, p: Props): number {
  const t = textAttrs(look, p, 'tag.', { font: 'mono', size: 7, weight: 400, color: 'muted' });
  return Math.ceil((textWidth(p.tag ?? '', t.size, t.font, 400, t.spacing) + 12) / 4) * 4;
}

// Points along a shape's outline that fall inside the box `near`, relative to the shape's top-left corner; null
// for a plain box. A diagram file is untrusted and a shape can be any size, so an edge is sampled at most
// EDGE_SAMPLES times and only the points the caller can use are kept: neither the work nor the memory grows
// with the size of the shape.
const EDGE_SAMPLES = 20000;
function outlinePts(s: Shape, near: { x0: number; x1: number; y0: number; y1: number }): Pt[] | null {
  const { w, h } = s, out: Pt[] = [];
  const line = (a: Pt, b: Pt) => {
    if (Math.max(a.x, b.x) < near.x0 || Math.min(a.x, b.x) > near.x1 || Math.max(a.y, b.y) < near.y0 || Math.min(a.y, b.y) > near.y1) return;
    const n = Math.min(EDGE_SAMPLES, Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / 2)));
    for (let i = 0; i <= n; i++) {
      const q = { x: a.x + ((b.x - a.x) * i) / n, y: a.y + ((b.y - a.y) * i) / n };
      if (q.x >= near.x0 && q.x <= near.x1 && q.y >= near.y0 && q.y <= near.y1) out.push(q);
    }
  };
  if (s.shape === 'ellipse') { for (let i = 0; i < 180; i++) { const t = (i / 180) * 2 * Math.PI; out.push({ x: w / 2 + (w / 2) * Math.cos(t), y: h / 2 + (h / 2) * Math.sin(t) }); } return out; }
  if (s.shape === 'diamond') { const c = [{ x: w / 2, y: 0 }, { x: w, y: h / 2 }, { x: w / 2, y: h }, { x: 0, y: h / 2 }]; c.forEach((a, i) => line(a, c[(i + 1) % 4])); return out; }
  if (s.shape === 'polygon' && s.poly) { const c = s.poly.map((q) => ({ x: q.x - s.x, y: q.y - s.y })); c.forEach((a, i) => line(a, c[(i + 1) % c.length])); return out; }
  if (s.shape === 'path' && s.p.path) {
    // path data in 0..1 of the box, absolute M L C Z, as looks write it
    const tok = s.p.path.match(/[MLCZ]|-?\d*\.?\d+/gi) ?? [];
    let cmd = 'M', cur: Pt = { x: 0, y: 0 }, start = cur, i = 0;
    const pt = () => ({ x: +tok[i++] * w, y: +tok[i++] * h });
    while (i < tok.length) {
      if (/[a-z]/i.test(tok[i])) { cmd = tok[i++].toUpperCase(); if (cmd === 'Z') { line(cur, start); cur = start; } continue; }
      if (cmd === 'M') { cur = start = pt(); cmd = 'L'; }
      else if (cmd === 'L') { const b = pt(); line(cur, b); cur = b; }
      else if (cmd === 'C') {
        const c1 = pt(), c2 = pt(), b = pt();
        let prev = cur;
        for (let k = 1; k <= 24; k++) { const t = k / 24, m = 1 - t; const q = { x: m * m * m * cur.x + 3 * m * m * t * c1.x + 3 * m * t * t * c2.x + t * t * t * b.x, y: m * m * m * cur.y + 3 * m * m * t * c1.y + 3 * m * t * t * c2.y + t * t * t * b.y }; line(prev, q); prev = q; }
        cur = b;
      } else i++;
    }
    return out;
  }
  return null;
}

// The smallest top offset, from `from`, at which a tag of w x h at left offset x keeps `gap` clear of
// the shape's outline (0 for a plain box, which has nothing inside to avoid).
// The search goes at most CLEAR_SEARCH pixels down: a tag that has not found room by then is not going to sit in
// its corner anyway, and the search must not grow with the height of the shape.
const CLEAR_SEARCH = 400;
function outlineClear(s: Shape, x: number, w: number, h: number, from: number, gap: number): number {
  const end = Math.min(s.h / 2, from + CLEAR_SEARCH);
  const pts = outlinePts(s, { x0: x - gap, x1: x + w + gap, y0: from - gap, y1: end + h + gap });
  if (!pts) return 0;
  for (let y = from; y < end; y++) {
    if (!pts.some((q) => q.x > x - gap && q.x < x + w + gap && q.y > y - gap && q.y < y + h + gap)) return y;
  }
  return 0;
}

// An end marker drawn at tip, pointing away from `from`. trim is how much of the line to cut back so it
// does not show through the marker.
// dims: head.len and head.width give the plain and open arrowheads other proportions (10 long, 8 or 10 wide), and
// head.r the dot's radius (3.5); a look that leaves them out draws the heads as they always were
type HeadDims = { len?: number; width?: number; r?: number };
const headDims = (p: Props): HeadDims => ({ len: p['head.len'] ? num(p['head.len'], 10) : undefined, width: p['head.width'] ? num(p['head.width'], 8) : undefined, r: p['head.r'] ? num(p['head.r'], 3.5) : undefined });
function marker(kind: string, tip: Pt, from: Pt, sw: number, stroke: string, paper: string, k = 1, ring2 = stroke, dims: HeadDims = {}): { svg: string; trim: number } {
  const dx = tip.x - from.x, dy = tip.y - from.y, len = Math.hypot(dx, dy) || 1;
  const ux = dx / len, uy = dy / len;
  // heads are one size whatever the line's weight, so a bold line and a thin one in the same diagram
  // carry the same arrow
  // a point `back` along the line from the tip and `side` across it
  const at = (back: number, side: number) => `${r2(tip.x - ux * back - uy * side)},${r2(tip.y - uy * back + ux * side)}`;
  const line = `fill="none" stroke="${stroke}" stroke-width="${sw}" stroke-linecap="round" stroke-linejoin="round"`;
  const hollow = `fill="${paper}" stroke="${stroke}" stroke-width="${sw}" stroke-linejoin="round"`;
  const bar = (b: number) => `<path d="M ${at(b, 6)} L ${at(b, -6)}" ${line}/>`;
  const ring = (b: number, r: number, a: string) => `<circle cx="${r2(tip.x - ux * b)}" cy="${r2(tip.y - uy * b)}" r="${r}" ${a}/>`;
  const crow = `<path d="M ${at(0, 6)} L ${at(12, 0)} L ${at(0, -6)}" ${line}/>`;
  if (R.amt && (kind === 'arrow' || kind === 'open')) {
    // drawn by hand an arrowhead is two quick strokes, a little larger than the clean one
    const b = 13, w = 6;
    return { svg: sketchSvg(`M ${at(b, w)} L ${at(0, 0)} L ${at(b, -w)}`, `fill="none" stroke="${stroke}" stroke-width="${sw}"`, R.amt * 0.6), trim: 0 };
  }
  switch (kind) {
    case 'none': return { svg: '', trim: 0 };
    case 'open': { const l = dims.len ?? 10, w = dims.width !== undefined ? dims.width / 2 : 5; return { svg: `<path d="M ${at(l * k, w * k)} L ${at(0, 0)} L ${at(l * k, -w * k)}" ${line}/>`, trim: 0 }; }
    // swept back, with a notch where the line goes in
    case 'stealth': return { svg: `<polygon points="${at(0, 0)} ${at(12 * k, 5 * k)} ${at(8 * k, 0)} ${at(12 * k, -5 * k)}" fill="${stroke}"/>`, trim: 8 * k };
    // two heads one behind the other
    case 'double': return { svg: `<polygon points="${at(0, 0)} ${at(10 * k, 4 * k)} ${at(10 * k, -4 * k)}" fill="${stroke}"/><polygon points="${at(7 * k, 0)} ${at(17 * k, 4 * k)} ${at(17 * k, -4 * k)}" fill="${stroke}"/>`, trim: 14 * k };
    // a harpoon: one barb, on the left of the way the line runs
    case 'half': return { svg: `<path d="M ${at(10 * k, -5 * k)} L ${at(0, 0)}" ${line}/>`, trim: 0 };
    case 'square': return { svg: `<polygon points="${at(0, 4.5 * k)} ${at(9 * k, 4.5 * k)} ${at(9 * k, -4.5 * k)} ${at(0, -4.5 * k)}" ${hollow}/>`, trim: 9 * k };
    case 'square-solid': return { svg: `<polygon points="${at(0, 4.5 * k)} ${at(9 * k, 4.5 * k)} ${at(9 * k, -4.5 * k)} ${at(0, -4.5 * k)}" fill="${stroke}" stroke="${stroke}" stroke-width="${sw}" stroke-linejoin="round"/>`, trim: 9 * k };
    // a bar across the very end: the line stops here (blocks, inhibits)
    case 'bar': return { svg: `<path d="M ${at(0, 6 * k)} L ${at(0, -6 * k)}" ${line}/>`, trim: 0 };
    // an X over the end: cancelled, destroyed
    case 'cross': return { svg: `<path d="M ${at(0, 4.5 * k)} L ${at(9 * k, -4.5 * k)} M ${at(0, -4.5 * k)} L ${at(9 * k, 4.5 * k)}" ${line}/>`, trim: 0 };
    case 'triangle': return { svg: `<polygon points="${at(0, 0)} ${at(11 * k, 6 * k)} ${at(11 * k, -6 * k)}" ${hollow}/>`, trim: 11 * k };
    // a stop on a route: a ring the line runs into, in the colour of the boxes' outline
    case 'stop': { const r = Math.max(4, sw / 2 + 3); return { svg: `<circle cx="${r2(tip.x)}" cy="${r2(tip.y)}" r="${r}" fill="${paper}" stroke="${ring2}" stroke-width="${Math.max(2, r2(sw * 0.45))}"/>`, trim: 0 }; }
    case 'diamond': return { svg: `<polygon points="${at(0, 0)} ${at(8, 4.5)} ${at(16, 0)} ${at(8, -4.5)}" ${hollow}/>`, trim: 16 };
    case 'diamond-solid': return { svg: `<polygon points="${at(0, 0)} ${at(8, 4.5)} ${at(16, 0)} ${at(8, -4.5)}" fill="${stroke}" stroke="${stroke}" stroke-width="${sw}" stroke-linejoin="round"/>`, trim: 16 };
    case 'dot': { const r = dims.r ?? 3.5; return { svg: ring(r, r, `fill="${stroke}"`), trim: r }; }
    case 'circle': return { svg: ring(4, 4, hollow), trim: 8 };
    case 'one': return { svg: bar(8), trim: 0 };
    case 'only-one': return { svg: bar(7) + bar(12), trim: 0 };
    case 'many': return { svg: crow, trim: 0 };
    case 'one-many': return { svg: crow + bar(16), trim: 0 };
    case 'zero-one': return { svg: bar(8) + ring(16, 4, hollow), trim: 0 };
    case 'zero-many': return { svg: crow + ring(17, 4, hollow), trim: 0 };
    default: { const l = dims.len ?? 10, w = dims.width !== undefined ? dims.width / 2 : 4; return { svg: `<polygon points="${at(0, 0)} ${at(l * k, w * k)} ${at(l * k, -w * k)}" fill="${stroke}"/>`, trim: 0.7 * l * k }; }
  }
}

// A line end on its own, for a picker: a short line across a w x h tile ending in `kind`, drawn as on the page and
// never sketched. At the start the marker is on the left, as a tail on a line running to the right.
export function markerPreview(kind: string, w: number, h: number, stroke: string, paper: string, start = false): string {
  const amt = R.amt;
  R.amt = 0;
  try {
    const y = h / 2, tip = { x: start ? 5 : w - 5, y }, other = { x: start ? w - 4 : 4, y };
    const m = marker(kind, tip, other, 1.4, stroke, paper);
    const cut = tip.x + (start ? m.trim : -m.trim);
    return `<path d="M ${other.x},${y} L ${cut},${y}" fill="none" stroke="${stroke}" stroke-width="1.4"/>${m.svg}`;
  } finally {
    R.amt = amt;
  }
}

// The point `dist` back along a polyline from its last point (or the first one, if it is the farthest).
function backAlong(pts: Pt[], dist: number): Pt {
  let left = dist;
  for (let i = pts.length - 1; i > 0; i--) {
    const a = pts[i], b = pts[i - 1], l = Math.hypot(a.x - b.x, a.y - b.y);
    if (l >= left) return { x: a.x + ((b.x - a.x) / l) * left, y: a.y + ((b.y - a.y) / l) * left };
    left -= l;
  }
  return pts[0];
}

// A polyline cut back by `dist` at its end, across as many steps as that takes.
function cutEnd(pts: Pt[], dist: number): Pt[] {
  if (!dist) return pts;
  let left = dist;
  for (let i = pts.length - 1; i > 0; i--) {
    const a = pts[i], b = pts[i - 1], l = Math.hypot(a.x - b.x, a.y - b.y);
    if (l > left) return [...pts.slice(0, i), { x: a.x + ((b.x - a.x) / l) * left, y: a.y + ((b.y - a.y) / l) * left }];
    left -= l;
  }
  return pts.slice(0, 2);
}

// A see-through colour, rgba(r,g,b,a) with a below 1, as the same colour solid and its alpha; null for any other.
function seeThrough(c: string): { solid: string; a: number } | null {
  if (!c.startsWith('rgba(') || !c.endsWith(')')) return null;
  const v = c.slice(5, -1).split(',').map((x) => x.trim());
  if (v.length !== 4 || v.some((x) => x === '' || isNaN(+x))) return null;
  const a = +v[3];
  return a < 1 ? { solid: `rgb(${v[0]},${v[1]},${v[2]})`, a } : null;
}

function drawConn(look: Look, c: Conn, all: Conn[] = []): string {
  // a line with fewer than two points (a route that simplified down to one) has nothing to draw
  if (c.pts.length < 2) return '';
  const p = c.p, sw = num(p.sw, 1.2), stroke = col(look, p.stroke ?? 'muted');
  const n = c.pts.length, paper = col(look, look.canvas.paper ?? 'paper');
  // a curve is many short steps: aim its ends along the last stretch of it, not the last step alone
  const hFrom = c.curve ? backAlong(c.pts, 10) : c.pts[n - 2], tFrom = c.curve ? backAlong([...c.pts].reverse(), 10) : c.pts[1];
  // head.size scales the arrowhead (a wide line needs a wide head); stop.color is the ring of a stop marker
  // a see-through line is drawn solid and faded as one layer, so where the line runs into a head, or a head's
  // strokes cross, the overlap is no darker than the rest
  const see = seeThrough(stroke), ink = see ? see.solid : stroke;
  const hk = Math.max(0.5, Math.min(num(p['head.size'], 1), 4)), ringCol = p['stop.color'] ? col(look, p['stop.color']) : ink;
  // head.color draws the ends in their own colour, solid even on a see-through line (a leader's ink dot)
  const own = p['head.color'] && p['head.color'] !== 'none' ? col(look, p['head.color']) : null, endInk = own ?? ink;
  const dims = headDims(p);
  const head = marker(c.headM, c.pts[n - 1], hFrom, sw, endInk, paper, hk, ringCol, dims), tail = marker(c.tailM, c.pts[0], tFrom, sw, endInk, paper, hk, ringCol, dims);
  const d = c.curve
    ? pathD(cutEnd([...cutEnd(c.pts, head.trim)].reverse(), tail.trim).reverse(), 0, 0, 0) // a copy: the scene's own points stay as they are
    : pathD(c.pts, c.ortho ? num(p.radius, 8) : 0, head.trim, tail.trim, roughOf(p) ? [] : hopsOf(c, all));
  const cap = p.cap === 'round' ? ' stroke-linecap="round" stroke-linejoin="round"' : '';
  const a = `fill="none" stroke="${ink}" stroke-width="${sw}"${p.dash && p.dash !== 'none' ? ` stroke-dasharray="${esc(p.dash)}"` : ''}${cap}${see ? '' : blendOf(p)}`;
  let s = roughOf(p) ? sketchSvg(d, a, roughOf(p)) : `<path d="${d}" ${a}/>`;
  // double=colour is a finer line on top, making two rails
  if (p.double && p.double !== 'none') s += `\n<path d="${d}" fill="none" stroke="${col(look, p.double)}" stroke-width="${num(p['double.sw'], r2(sw * 0.42))}"${cap}/>`;
  if (head.svg && !own) s += '\n' + head.svg;
  if (tail.svg && !own) s += '\n' + tail.svg;
  if (see) s = `<g opacity="${see.a}"${blendOf(p)}>${s}</g>`;
  if (head.svg && own) s += '\n' + head.svg;
  if (tail.svg && own) s += '\n' + tail.svg;
  // casing=colour is a wider line underneath, so routes cross cleanly
  if (p.casing && p.casing !== 'none') s = `<path d="${d}" fill="none" stroke="${col(look, p.casing)}" stroke-width="${r2(sw + 2 * num(p['casing.width'], 2.5))}"${cap}/>\n` + s;
  return s;
}

function drawLabel(look: Look, c: Conn): string {
  const l = c.label!;
  const paper = col(look, look.canvas.paper ?? 'paper');
  const p = c.p, fill = col(look, p['label.color'] ?? p.stroke ?? 'muted');
  // label.fill and label.border make the label a plate (label.radius, label.pad); without them it is a patch of paper
  const plate = (p['label.fill'] && p['label.fill'] !== 'none') || (p['label.border'] && p['label.border'] !== 'none');
  const pad = plate ? num(p['label.pad'], 3) : 0, rx = num(p['label.radius'], 2);
  const border = p['label.border'] && p['label.border'] !== 'none' ? ` stroke="${col(look, p['label.border'])}" stroke-width="${num(p['label.sw'], 1)}"` : '';
  const weight = num(p['label.weight'], 400);
  return `<rect x="${r2(l.x - pad)}" y="${r2(l.y - pad / 2)}" width="${l.w + pad * 2}" height="${l.h + pad}" rx="${Math.min(rx, (l.h + pad) / 2)}" fill="${plate && p['label.fill'] && p['label.fill'] !== 'none' ? col(look, p['label.fill']) : paper}"${border}/>\n` +
    `<text x="${r2(l.cx)}" y="${r2(l.baseline)}" text-anchor="middle" font-family="${fam(look, l.font)}" font-size="${l.size}" fill="${fill}"${weight !== 400 ? ` font-weight="${weight}"` : ''}${p['label.italic'] === '1' ? ' font-style="italic"' : ''}${l.spacing ? ` letter-spacing="${r2(l.spacing * l.size)}"` : ''}>${esc(l.text)}</text>`;
}

// label.start= and label.end=: plain text beside the ends, in the label's type and colour
function drawEnds(look: Look, c: Conn): string {
  const p = c.p, fill = col(look, p['label.color'] ?? p.stroke ?? 'muted'), weight = num(p['label.weight'], 400);
  return (c.ends ?? []).map((l) => `<text x="${r2(l.cx)}" y="${r2(l.baseline)}" text-anchor="middle" font-family="${fam(look, l.font)}" font-size="${l.size}" fill="${fill}"${weight !== 400 ? ` font-weight="${weight}"` : ''}${p['label.italic'] === '1' ? ' font-style="italic"' : ''}${l.spacing ? ` letter-spacing="${r2(l.spacing * l.size)}"` : ''}>${esc(l.text)}</text>`).join('\n');
}

export function drawText(look: Look, t: TextEl): string {
  const a = textAttrs(look, t.p, '', { font: 'sans', size: 12, weight: 400, color: 'ink' });
  // a text box (width=) draws its wrapped lines at its left edge, middle or right edge (align=)
  const boxed = !!t.lines, al = t.p.align, bw = num(t.p.width, 0);
  const ta = boxed ? (al === 'center' ? 'middle' : al === 'right' ? 'end' : 'start') : t.p.anchor;
  const anchor = ta && ta !== 'start' ? ` text-anchor="${esc(ta)}"` : '';
  const x0 = boxed ? t.ax + (al === 'center' ? bw / 2 : al === 'right' ? bw : 0) : t.ax;
  const rot = turnOf(t.p);
  const lines = t.lines ?? t.text.split('\n'), blend = blendOf(t.p), y0 = t.ay + num(t.p.dy, 0);
  // a line with runs, or a text whose style is a chip (a badge), is laid out run by run
  const base: RunBase = { font: a.font, size: a.size, weight: a.weight, color: t.p.color ?? 'ink', spacing: a.spacing, italic: t.p.italic === '1' };
  let body = lines.map((l, i) => needsRuns(look, l, t.p)
    ? runsSvg(look, l, x0, r2(y0 + i * a.size * 1.3), ta, base, !!blend, t.p)
    : `<text x="${x0}" y="${r2(y0 + i * a.size * 1.3)}"${anchor} ${a.a}${blend}>${esc(l)}</text>`).join('\n');
  if (t.p.echo && t.p.echo !== 'none') {
    // echo=colour prints the text a second time underneath, a little off (echo.dx, echo.dy)
    const dx = num(t.p['echo.dx'], 3), dy = num(t.p['echo.dy'], 3), ea = a.a.replace(/fill="[^"]*"/, () => `fill="${col(look, t.p.echo)}"`);
    // the echo is the words alone, without the runs' braces and names
    body = lines.map((l, i) => `<text x="${x0 + dx}" y="${r2(y0 + dy + i * a.size * 1.3)}"${anchor} ${ea}>${esc(plainText(look, l))}</text>`).join('\n') + '\n' + body;
  }
  return rot ? `<g transform="rotate(${r2(rot)} ${t.ax} ${t.ay})">${body}</g>` : body;
}

// A colour as numbers, laid over the page when it is see-through; null for anything that is not a plain colour.
// rgb(r,g,b) or rgba(r,g,b,a) as color() resolves a look colour: the one pattern for reading a colour's parts and its
// opacity, mirrored in the Rust port (rgba_parts), so the two renderers read the same text the same way
const RGBA = /^rgba?\(([\d.]+),\s*([\d.]+),\s*([\d.]+)(?:,\s*([\d.]+))?\)$/;
function rgbOf(look: Look, v: string | undefined, over?: [number, number, number]): [number, number, number] | null {
  const c = color(look, v);
  let m = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(c);
  if (m) {
    const h = m[1].length === 3 ? m[1].replace(/./g, (x) => x + x) : m[1];
    return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
  }
  m = RGBA.exec(c);
  if (!m) return null;
  const al = m[4] === undefined ? 1 : +m[4], o = over ?? [255, 255, 255];
  return [0, 1, 2].map((i) => +m![i + 1] * al + o[i] * (1 - al)) as [number, number, number];
}
function contrast(x: [number, number, number], y: [number, number, number]): number {
  const lum = (c: number[]) => { const [r, g, b] = c.map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
  const p = lum(x), q = lum(y);
  return (Math.max(p, q) + 0.05) / (Math.min(p, q) + 0.05);
}
const FAINT = 1.8; // below this contrast text is close to invisible: the checker's threshold too
// Text laid on a filled box (a caption over the subject, a small chip on a card) has to stay readable whatever a
// look fills that box with. So when the fill is the look's own choice for that style and the text's colour would
// sink into it, the text takes the colour the box gives its title. A fill the diagram chose itself is left alone,
// for the checker to report. The checker reads the scene through this, so it reports only what is really drawn.
/**
 * A chip with a fill of its own that hides what is under it: set, not none or transparent, and at least half opaque
 * as the look resolves the colour, read with RGBA (ink and ink/0.9 are; ink/0.06, which color() makes rgba(…,0.06),
 * is not). Any other value counts as solid, the same in both renderers.
 */
export const solidChip = (look: Look, c: string | undefined): boolean => {
  if (!c || c === 'none') return false;
  const v = color(look, c), a = RGBA.exec(v)?.[4];
  // transparent resolves to none: an outlined chip with no fill of its own
  return v !== 'none' && (a === undefined || +a >= 0.5);
};
export function legible(sc: Scene): Scene {
  const look = sc.look, paper = rgbOf(look, look.canvas.paper ?? 'paper') ?? [255, 255, 255];
  const filled = (s: Shape) => !s.rows && s.shape !== 'legend' && s.shape !== 'chart' && s.shape !== 'icon' && !!s.p.fill && s.p.fill !== 'none';
  // the last-drawn filled shape under a point, among the first upTo shapes: pages (layer=page) are drawn first, then
  // back shapes, then the rest, each in file order (a section's sheet is written after what it holds)
  const drawn = (s: Shape) => (s.back ? (s.p.layer === 'page' ? 0 : 1) : 2);
  const under = (x: number, y: number, upTo: number) => {
    let best: Shape | undefined;
    for (let k = 0; k < upTo; k++) {
      const s = sc.shapes[k];
      if (filled(s) && x >= s.x && x <= s.x + s.w && y >= s.y && y <= s.y + s.h && (!best || drawn(s) >= drawn(best))) best = s;
    }
    return best;
  };
  // the colour to use instead of c on top of shape `on`, or undefined when c reads well enough. A box whose own
  // title is light on dark (it would vanish on the page) asks more of the text on it than one that is merely tinted.
  const swap = (on: Shape | undefined, c: string) => {
    if (!on || on.back || on.p.fill !== look.styles.get(on.style)?.props.fill) return undefined;
    const bg = rgbOf(look, on.p.fill, paper), fg = bg && rgbOf(look, c, bg);
    if (!bg || !fg) return undefined;
    const tc = on.p['title.color'], trgb = tc ? rgbOf(look, tc, bg) : null, inverse = !!trgb && contrast(paper, trgb) < 2;
    const now = contrast(bg, fg);
    if (now >= (inverse ? 4.5 : FAINT)) return undefined;
    // the main text takes the box's title colour, quieter text its second-line colour
    const quiet = color(look, c) !== color(look, 'ink') ? on.p['sub.color'] : undefined;
    return [quiet, tc, 'paper', 'ink', '#ffffff'].find((v) => { const k = v ? rgbOf(look, v, bg) : null; return k && contrast(bg, k) >= 3 && contrast(bg, k) > now; });
  };
  let changed = false;
  const texts = sc.texts.map((t) => {
    if (/\/0?\.[0-3]\d*$/.test(t.p.color ?? '')) return t; // a watermark is meant to be faint
    // a solid chip (badge-solid) is the background of its own text; a see-through one (badge's ink/0.06) shows the
    // box under it, so its text is judged against that box like any other
    if (solidChip(look, t.p.chip)) return t;
    const c = swap(under(t.x + t.w / 2, t.y + t.h / 2, sc.shapes.length), t.p.color ?? 'ink');
    if (!c) return t;
    changed = true;
    return { ...t, p: { ...t.p, color: c } };
  });
  const shapes = sc.shapes.map((s, at) => {
    // a box with no fill of its own shows the box under it
    if (s.back || !s.text || s.rows || !boxy(s) || s.shape === 'icon' || s.shape === 'legend' || s.shape === 'chart' || (s.p.fill && s.p.fill !== 'none') || s.p['title.pos'] === 'top') return s;
    const c = swap(under(s.x + s.w / 2, s.y + s.h / 2, at), s.p['title.color'] ?? 'ink');
    if (!c) return s;
    changed = true;
    return { ...s, p: { ...s.p, 'title.color': c, ...(s.p.stroke && s.p.stroke !== 'none' ? { stroke: /\/[0-9.]+$/.test(c) ? c : c + '/0.6' } : {}) } };
  });
  return changed ? { ...sc, texts, shapes } : sc;
}
// A box with depth, or with cards behind it (opens=), has its foot below its outline: a line that ends on the bottom
// edge ends on the foot instead, so its arrowhead is not buried under the slab or the cards.
const footOf = (s: Shape) => Math.max(0, num(s.p.depth, 0)) + (opensOf(s) && s.shape !== 'icon' ? OPENS_DROP : 0);
function footed(c: Conn, shapes: Shape[]): Conn {
  if (c.curve || c.pts.length < 2) return c;
  const pts = c.pts.map((q) => ({ ...q }));
  let moved = false;
  for (const [i, j] of [[0, 1], [pts.length - 1, pts.length - 2]]) {
    const q = pts[i], n = pts[j];
    if (Math.abs(q.x - n.x) > 0.5 || n.y < q.y) continue; // only a line coming straight up into the edge
    for (const s of shapes) {
      const d = footOf(s);
      if (d > 0 && !s.back && !turnOf(s.p) && Math.abs(q.y - (s.y + s.h)) < 1 && q.x > s.x && q.x < s.x + s.w && n.y - q.y > d + 6) { q.y += d; moved = true; break; }
    }
  }
  // the end labels follow the ends down onto the slab's foot
  return moved ? { ...c, pts, ends: endLabels({ ...c, pts }) } : c;
}

// Text is drawn as written: no ligatures, and glyphs placed at their true widths. A browser otherwise rounds
// each glyph's advance to whole screen pixels at small sizes, so a zoomed-out diagram (the embed, the editor
// zoomed out) loses its word spaces ("DuckDBexecutes"); geometricPrecision keeps the widths measureText assumes.
const TEXT_STYLE = 'font-variant-ligatures:none;text-rendering:geometricPrecision';

// background: false leaves the page out (no paper, no dots), for an image laid over something else
// The page patterns (dots, grid, lines and the rest), each drawn in a colour that shows on the page. A pattern is a
// faint mark in the look's ink, so a page much darker than the look was made for (a light look's ink on a dark page)
// would hide it: then it is drawn in white instead, or black on a page much lighter, at the same strength. Only a
// faint mark (a colour with /opacity) is changed; a solid colour is the look's own choice, like listing paper's pale bars.
export const PAGE_MARKS = ['dots', 'grid', 'lines', 'cross', 'iso', 'diag', 'graph', 'hex', 'bars', 'feed'];
export function pageMarks(look: Look): Record<string, string | undefined> {
  const cv = { ...look.canvas }, paper = rgbOf(look, cv.paper ?? 'paper');
  if (!paper) return cv;
  for (const k of PAGE_MARKS) {
    const v = cv[k];
    if (!v || v === 'none') continue;
    const i = v.lastIndexOf('/');
    if (i <= 0) continue;
    const rgb = rgbOf(look, v.slice(0, i));
    if (!rgb || contrast(rgb, paper) >= 3) continue;
    cv[k] = (contrast([255, 255, 255], paper) >= contrast([0, 0, 0], paper) ? '#ffffff' : '#000000') + v.slice(i);
  }
  return cv;
}

export function renderBody(sc: Scene, background = true): string {
  sc = legible(sc);
  const look = sc.look, cv = pageMarks(look);
  const out: string[] = [];
  R = { amt: Math.max(0, Math.min(num(cv.sketch, 0), 4)), defs: new Map() };
  if (background) out.push(`<rect class="fd-page" x="${sc.x}" y="${sc.y}" width="${sc.w}" height="${sc.h}" fill="${col(look, cv.paper ?? 'paper')}"/>`);
  if (background && cv.dots && cv.dots !== 'none') {
    const gap = num(cv.dotgap, 22);
    out.push(`<defs><pattern id="fd-dots" width="${gap}" height="${gap}" patternUnits="userSpaceOnUse"><circle cx="1" cy="1" r="0.9" fill="${col(look, cv.dots)}"/></pattern></defs>`);
    out.push(`<rect class="fd-page" x="${sc.x}" y="${sc.y}" width="${sc.w}" height="${sc.h}" fill="url(#fd-dots)"/>`);
  }
  // The page dressing below is drawn as pattern fills, one element each: a diagram file is untrusted and can be
  // any size, so nothing here may grow with the extent of the picture.
  if (background && cv.grid && cv.grid !== 'none') {
    // grid=colour: squared paper, a fine line every gridgap, lined up with the diagram's own coordinates
    const gap = Math.max(4, num(cv.gridgap, 24));
    out.push(`<defs><pattern id="fd-grid" width="${gap}" height="${gap}" patternUnits="userSpaceOnUse"><path d="M ${gap},0 H 0 V ${gap}" fill="none" stroke="${col(look, cv.grid)}" stroke-width="1"/></pattern></defs>`);
    out.push(`<rect class="fd-page" x="${sc.x}" y="${sc.y}" width="${sc.w}" height="${sc.h}" fill="url(#fd-grid)"/>`);
  }
  if (background && cv.lines && cv.lines !== 'none') {
    // lines=colour: ruled paper, a fine line across the page every linegap
    const gap = Math.max(4, num(cv.linegap, 24));
    out.push(`<defs><pattern id="fd-lines" width="${gap}" height="${gap}" patternUnits="userSpaceOnUse"><rect y="${gap - 1}" width="${gap}" height="1" fill="${col(look, cv.lines)}"/></pattern></defs>`);
    out.push(`<rect class="fd-page" x="${sc.x}" y="${sc.y}" width="${sc.w}" height="${sc.h}" fill="url(#fd-lines)"/>`);
  }
  if (background && cv.cross && cv.cross !== 'none') {
    // cross=colour: a small + every crossgap, on the diagram's own coordinates, like a design tool's canvas
    const gap = Math.max(8, num(cv.crossgap, 24)), c = gap / 2;
    out.push(`<defs><pattern id="fd-cross" x="${-c}" y="${-c}" width="${gap}" height="${gap}" patternUnits="userSpaceOnUse"><path d="M ${c - 3},${c} H ${c + 3} M ${c},${c - 3} V ${c + 3}" fill="none" stroke="${col(look, cv.cross)}" stroke-width="1"/></pattern></defs>`);
    out.push(`<rect class="fd-page" x="${sc.x}" y="${sc.y}" width="${sc.w}" height="${sc.h}" fill="url(#fd-cross)"/>`);
  }
  if (background && cv.iso && cv.iso !== 'none') {
    // iso=colour: dots on a triangle lattice, isogap apart, for isometric sketches; every other row shifts half a gap
    const gap = Math.max(4, num(cv.isogap, 24)), h = Math.round(gap * Math.sqrt(3) * 100) / 100;
    out.push(`<defs><pattern id="fd-iso" width="${gap}" height="${h}" patternUnits="userSpaceOnUse"><circle cx="${gap / 4}" cy="${h / 4}" r="0.9" fill="${col(look, cv.iso)}"/><circle cx="${(gap * 3) / 4}" cy="${(h * 3) / 4}" r="0.9" fill="${col(look, cv.iso)}"/></pattern></defs>`);
    out.push(`<rect class="fd-page" x="${sc.x}" y="${sc.y}" width="${sc.w}" height="${sc.h}" fill="url(#fd-iso)"/>`);
  }
  if (background && cv.diag && cv.diag !== 'none') {
    // diag=colour: fine lines at 45 degrees, diaggap apart
    const gap = Math.max(4, num(cv.diaggap, 12));
    out.push(`<defs><pattern id="fd-diag" width="${gap}" height="${gap}" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="1" height="${gap}" fill="${col(look, cv.diag)}"/></pattern></defs>`);
    out.push(`<rect class="fd-page" x="${sc.x}" y="${sc.y}" width="${sc.w}" height="${sc.h}" fill="url(#fd-diag)"/>`);
  }
  if (background && cv.graph && cv.graph !== 'none') {
    // graph=colour: engineering paper, a fine line every graphgap and a heavier one every fifth
    const gap = Math.max(4, num(cv.graphgap, 10)), t = gap * 5, c = col(look, cv.graph);
    const minor = [1, 2, 3, 4].map((k) => `M ${k * gap},0 V ${t} M 0,${k * gap} H ${t}`).join(' ');
    out.push(`<defs><pattern id="fd-graph" width="${t}" height="${t}" patternUnits="userSpaceOnUse"><path d="${minor}" fill="none" stroke="${c}" stroke-width="0.5" stroke-opacity="0.6"/><path d="M 0,0.5 H ${t} M 0.5,0 V ${t}" fill="none" stroke="${c}" stroke-width="1"/></pattern></defs>`);
    out.push(`<rect class="fd-page" x="${sc.x}" y="${sc.y}" width="${sc.w}" height="${sc.h}" fill="url(#fd-graph)"/>`);
  }
  if (background && cv.hex && cv.hex !== 'none') {
    // hex=colour: a honeycomb of hexagons, hexgap the length of a side
    const s = Math.max(4, num(cv.hexgap, 14)), w = Math.round(s * Math.sqrt(3) * 100) / 100, m = w / 2;
    const d = `M ${m},0 V ${s / 2} L ${w},${s} V ${s * 2} L ${m},${s * 2.5} V ${s * 3} M ${m},${s * 2.5} L 0,${s * 2} V ${s} L ${m},${s / 2}`;
    out.push(`<defs><pattern id="fd-hex" width="${w}" height="${s * 3}" patternUnits="userSpaceOnUse"><path d="${d}" fill="none" stroke="${col(look, cv.hex)}" stroke-width="1"/></pattern></defs>`);
    out.push(`<rect class="fd-page" x="${sc.x}" y="${sc.y}" width="${sc.w}" height="${sc.h}" fill="url(#fd-hex)"/>`);
  }
  if (background && cv.bars && cv.bars !== 'none') {
    // bars=colour: the page as listing paper, a band of colour every other bargap
    const gap = Math.max(8, num(cv.bargap, 32));
    out.push(`<defs><pattern id="fd-bars" width="${gap * 2}" height="${gap * 2}" patternUnits="userSpaceOnUse"><rect width="${gap * 2}" height="${gap}" fill="${col(look, cv.bars)}"/></pattern></defs>`);
    out.push(`<rect class="fd-page" x="${sc.x}" y="${sc.y}" width="${sc.w}" height="${sc.h}" fill="url(#fd-bars)"/>`);
  }
  if (background && cv.feed && cv.feed !== 'none') {
    // feed=colour: sprocket holes down both edges, and the line where the strip tears off
    const c = col(look, cv.feed), paper = col(look, cv.paper ?? 'paper');
    const hole = (id: string, x: number) => `<pattern id="${id}" x="${x}" y="0" width="26" height="24" patternUnits="userSpaceOnUse"><circle cx="13" cy="12" r="4.2" fill="${paper}" stroke="${c}" stroke-width="1"/></pattern>`;
    out.push(`<defs>${hole('fd-feed-l', sc.x)}${hole('fd-feed-r', sc.x + sc.w - 26)}</defs>`);
    out.push(`<rect class="fd-page" x="${sc.x}" y="${sc.y}" width="26" height="${sc.h}" fill="url(#fd-feed-l)"/><rect class="fd-page" x="${sc.x + sc.w - 26}" y="${sc.y}" width="26" height="${sc.h}" fill="url(#fd-feed-r)"/>`);
    out.push(`<path class="fd-page" d="M ${sc.x + 26},${sc.y} v ${sc.h} M ${sc.x + sc.w - 26},${sc.y} v ${sc.h}" stroke="${c}" stroke-width="1" stroke-dasharray="2 3" fill="none"/>`);
  }
  // a page (layer=page: a document's sheet) under every other back shape, since it is written after what it holds
  for (const s of sc.shapes) if (s.back && s.p.layer === 'page') out.push(faded(s.p, turned(s, drawShape(look, s))));
  for (const s of sc.shapes) if (s.back && s.p.layer !== 'page') out.push(faded(s.p, turned(s, drawShape(look, s))));
  // lines go under the shapes, except those marked layer=front (an edge drawn on a face)
  const conns = sc.shapes.some((s) => footOf(s) > 0) ? sc.conns.map((c) => footed(c, sc.shapes)) : sc.conns;
  const under = conns.filter((c) => c.p.layer !== 'front'), over = conns.filter((c) => c.p.layer === 'front');
  for (const c of under) out.push(faded(c.p, drawConn(look, c, conns)));
  for (const c of under) if (c.label) out.push(faded(c.p, drawLabel(look, c)));
  for (const c of under) if (c.ends) out.push(faded(c.p, drawEnds(look, c)));
  for (const s of sc.shapes) if (!s.back) out.push(faded(s.p, turned(s, drawShape(look, s))));
  for (const c of over) out.push(faded(c.p, drawConn(look, c, conns)));
  for (const c of over) if (c.label) out.push(faded(c.p, drawLabel(look, c)));
  for (const c of over) if (c.ends) out.push(faded(c.p, drawEnds(look, c)));
  for (const t of sc.texts) out.push(faded(t.p, drawText(look, t)));
  if (background && num(cv.grain, 0) > 0) {
    // grain=0..1: the tooth of printed paper, laid over everything
    out.push(`<defs><filter id="fd-grain" x="0" y="0" width="100%" height="100%"><feTurbulence type="fractalNoise" baseFrequency="1.1" numOctaves="2" seed="4"/><feColorMatrix values="0 0 0 0 .25  0 0 0 0 .22  0 0 0 0 .2  0 0 0 .5 -.2"/></filter></defs>`);
    out.push(`<rect class="fd-page" x="${sc.x}" y="${sc.y}" width="${sc.w}" height="${sc.h}" filter="url(#fd-grain)" opacity="${Math.min(1, num(cv.grain, 0))}" pointer-events="none"/>`);
  }
  if (R.defs.size) out.splice(1, 0, `<defs>${hatchDefs()}</defs>`);
  // Text is drawn as written: no font turns `--`, `->`, `>=` or `...` into one glyph (the PNG renderer gets
  // fonts with their ligatures turned off instead, withoutLigatureFonts), and spaces are kept (keepSpaces).
  return keepSpaces([`<g style="${TEXT_STYLE}">`, ...out, '</g>'].join('\n'));
}

// SVG collapses runs of spaces and drops leading and trailing ones. A text that has any of those is marked
// xml:space="preserve" (which resvg and SVG files opened on their own honour) and white-space:pre (which a browser
// honours when the SVG sits inside a page, as on the editor canvas), so indented code and lined-up columns are drawn
// as written. Texts with a line break or tab are left alone: those come from icon files, not from the diagram.
const keepSpaces = (svg: string) =>
  svg.replace(/<text\b([^>]*)>([^<]*)<\/text>/g, (m, a: string, t: string) =>
    /^ | $| {2}/.test(t) && !/[\n\t]/.test(t) && !/xml:space|style=/.test(a) ? `<text xml:space="preserve" style="white-space:pre"${a}>${t}</text>` : m);

// A diagram's numbers are points: one unit is 1pt, 4/3 of a CSS pixel. The SVG says so in its width and height.
// A PNG is drawn at `scale` pixels per unit.
export const PT = 4 / 3;
// The editor and the VS Code preview draw a unit at 1.25pt at 100%, so a box's 12pt name reads at 20px, as text
// in Excalidraw does; an exported SVG shows the same diagram at 80% of that.
export const ZOOM_100 = PT * 1.25;

// css: optional stylesheet text (e.g. embedded @font-face rules) placed inside the SVG.
export function renderSvg(sc: Scene, css?: string, opts: { background?: boolean } = {}): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${sc.x} ${sc.y} ${sc.w} ${sc.h}" width="${sc.w}pt" height="${sc.h}pt">\n` +
    (css ? `<style>${css.replace(/&/g, '&amp;').replace(/</g, '&lt;')}</style>\n` : '') + renderBody(sc, opts.background ?? true) + '\n</svg>';
}
