// Draws a chart element: axes, ticks and grid lines, and the series given as rows.
// The element's box is the plot area; tick labels and titles are drawn just outside it.
import type { Look } from './look.ts';
import type { Shape, Row } from './scene.ts';
import { textWidth } from './scene.ts';
import { col, esc, num, r2, textAttrs } from './render.ts';

const PALETTE = ['accent', 'link', 'ink/0.55', 'soft', 'accent/0.5', 'link/0.5'];

// A step of 1, 2, 2.5 or 5 times a power of ten that gives at most `max` steps across the span.
export function niceStep(span: number, max = 6): number {
  if (!(span > 0)) return 1;
  const raw = span / max, pow = Math.pow(10, Math.floor(Math.log10(raw)));
  for (const m of [1, 2, 2.5, 5, 10]) if (m * pow >= raw) return m * pow;
  return 10 * pow;
}
// A tick step from the file is only used if it is a real positive number that gives a sane number of ticks;
// diagram files are untrusted, and step=0 would otherwise never finish.
const safeStep = (v: string | undefined, span: number): number => {
  const s = Number(v);
  return v !== undefined && Number.isFinite(s) && s > 0 && span / s <= 200 ? s : niceStep(span);
};
// Tick values across lo..hi. Counted, never "add the step until past the end": with very large numbers adding
// a small step changes nothing and such a loop would not finish.
function ticks(lo: number, hi: number, step: number): number[] {
  const k0 = Math.ceil(lo / step - 1e-9), k1 = Math.floor(hi / step + 1e-9), out: number[] = [];
  if (!Number.isFinite(k0) || !Number.isFinite(k1)) return out;
  for (let k = k0; k <= k1 && out.length <= 200; k++) out.push(k * step);
  return out;
}
const fmt = (v: number) => String(Math.round(v * 1000) / 1000);
const range = (v: string | undefined): [number, number] | null => {
  const m = /^(-?[\d.]+)\.\.(-?[\d.]+)$/.exec(v ?? '');
  return m && Math.abs(+m[1]) < 1e15 && Math.abs(+m[2]) < 1e15 && +m[2] > +m[1] ? [+m[1], +m[2]] : null; // must run upwards
};

const pairs = (v: string) => (v === '_' ? [] : v.split(',').map(Number)); // _ leaves a gap

// The scales of a chart and where its bars and points go: shared by the renderer and the checker.
function plot(s: Shape) {
  const p = s.p, rows = (s.rows ?? []).filter((r) => r.id && r.vals.length);
  const { x, y, w, h } = s;
  // ---- scales --------------------------------------------------------------
  const xr = range(p.x), cats = !xr && p.x ? p.x.split(',').map((c) => c.trim()) : [];
  const n = xr ? 0 : rows.reduce((a, r) => Math.max(a, r.vals.length), Math.max(cats.length, 1)); // no spread: a long list overflows it
  const finite = (v: number) => Number.isFinite(v);
  const stacked = p.stack === '1';
  // stack=1 on an area row, on a category axis, stacks it on the stacked areas before it, and baseline=center on the
  // chart sets every category's stack about the middle (a streamgraph). A gap (_) counts as nothing in a stack. (On the
  // chart, stack=1 stacks the bars only, as it always has: an area drawn over stacked bars keeps its own values.)
  const areas = !xr ? rows.filter((r) => r.id === 'area' && r.p.stack === '1') : [];
  const inStack = new Set(areas);
  const center = areas.length > 0 && p.baseline === 'center';
  const av = (r: Row, i: number) => { const v = pairs(r.vals[i] ?? '_')[0]; return Number.isFinite(v) && Math.abs(v) < 1e15 ? v : 0; };
  // each stacked area's lower and upper value in each category, the first from the bottom of the stack
  // summed over each row's own values, in row order (a missing value adds nothing), so the cost is the values', not
  // categories x rows
  const total: number[] = new Array(areas.length ? n : 0).fill(0);
  for (const r of areas) for (let i = 0; i < r.vals.length; i++) total[i] += av(r, i);
  const floor = total.map((t) => (center ? -t / 2 : 0)), low = [...floor], high = [...floor];
  const layers = new Map(areas.map((r) => [r, Array.from({ length: r.vals.length }, (_, i) => {
    const v = av(r, i), lo = floor[i], hi = lo + v;
    floor[i] = hi; low[i] = Math.min(low[i], hi); high[i] = Math.max(high[i], hi);
    return { lo, hi, v, gap: r.vals[i] === '_' };
  })]));
  // a stacked area's own values are not where it is drawn: the stack's sums are, the lowest and highest in each category
  const ys = rows.flatMap((r) => (inStack.has(r) ? [] : r.vals.flatMap((v) => (r.id === 'bars' || (r.id === 'dots' && !xr) ? pairs(v) : pairs(v).slice(-1)))));
  if (stacked) {
    const sums: number[] = new Array(n).fill(0);
    for (const r of rows) if (r.id === 'bars') for (let i = 0; i < r.vals.length; i++) sums[i] += +r.vals[i] || 0;
    for (const v of sums) ys.push(v);
  }
  for (let i = 0; i < total.length; i++) ys.push(low[i], high[i]);
  for (let i = ys.length - 1; i >= 0; i--) if (!finite(ys[i]) || Math.abs(ys[i]) >= 1e15) ys.splice(i, 1);
  const yr = range(p.y);
  let y0 = yr ? yr[0] : ys.reduce((a, b) => Math.min(a, b), 0), y1 = yr ? yr[1] : ys.reduce((a, b) => Math.max(a, b), 0);
  if (!(y1 > y0)) y1 = y0 + 1;
  const step = safeStep(p.step, y1 - y0);
  if (!yr) { y0 = Math.floor(y0 / step) * step; y1 = Math.ceil(y1 / step) * step; if (y1 === y0) y1 = y0 + step; }
  const Y = (v: number) => r2(y + h - ((v - y0) / (y1 - y0)) * h);
  const bw = n ? w / n : 0;
  const X = (i: number) => r2(x + bw * (i + 0.5)); // middle of category i
  const XV = (v: number) => (xr ? r2(x + ((v - xr[0]) / (xr[1] - xr[0])) * w) : 0);
  const base = Y(Math.min(Math.max(0, y0), y1));
  const bars = rows.filter((r) => r.id === 'bars');
  const group = bw * num(p['bar.width'], 0.64), each = stacked || !bars.length ? group : group / bars.length;
  const tops: number[] = [];
  // every bar: its series (k-th bars row), category i, box, and the values it was drawn from
  const barBoxes = bars.flatMap((r, k) => r.vals.flatMap((raw, i) => {
    const q = pairs(raw);
    if (!q.length) return [];
    let lo = q.length === 2 ? q[0] : 0, hi = q.length === 2 ? q[1] : q[0];
    if (stacked && q.length === 1) { lo = tops[i] ?? 0; hi = lo + q[0]; tops[i] = hi; }
    const top = Math.min(Y(lo), Y(hi)), bh = Math.abs(Y(lo) - Y(hi));
    const bx = r2(X(i) - group / 2 + (stacked ? 0 : k * each) + (each > 6 ? 1 : 0)), ww = r2(each - (each > 6 ? 2 : 0));
    return [{ r, i, q, lo, hi, top, bh, bx, ww }];
  }));
  // every point of a line, area or dots series; a stacked area's point also has its lower edge (lo), the top of the
  // areas under it, which it is filled down to (the axis, as an unstacked area, at the bottom of the stack), and a gap
  // in it is a point of the fill only, with no value or dot
  const points = rows.filter((r) => r.id !== 'bars').map((r) => {
    const layer = layers.get(r);
    if (layer) return { r, pts: layer.map(({ lo, hi, v, gap }, i) => ({ x: X(i), y: Y(hi), v, r: 0, i, lo: lo === 0 ? base : Y(lo) as number | undefined, gap })) };
    return { r, pts: r.vals.map((raw, i) => ({ raw, i })).filter((e) => e.raw !== '_').map(({ raw, i }) => { const q = pairs(raw); return q.length >= 2 && xr ? { x: XV(q[0]), y: Y(q[1]), v: q[1], r: q[2] ?? 0, i, lo: undefined as number | undefined, gap: false } : { x: X(i), y: Y(q[0]), v: q[0], r: q[1] ?? 0, i, lo: undefined as number | undefined, gap: false }; }) };
  });
  return { p, rows, x, y, w, h, xr, cats, n, y0, y1, step, Y, X, XV, bw, base, stacked, barBoxes, points };
}

// The marks of a chart that cover what lies under them: its bars, and its dots (a dots series, or dots=1 on a line).
export function chartMarks(s: Shape): { x: number; y: number; w: number; h: number }[] {
  const { barBoxes, points } = plot(s);
  const marks = barBoxes.map((b) => ({ x: b.bx, y: b.top, w: b.ww, h: Math.max(b.bh, 0.5) }));
  for (const { r, pts } of points) {
    if (r.id !== 'dots' && r.p.dots !== '1') continue;
    for (const q of pts) { if (q.gap) continue; const rad = r.id === 'dots' ? num(r.p.r, q.r || 4) : 3; marks.push({ x: q.x - rad, y: q.y - rad, w: 2 * rad, h: 2 * rad }); }
  }
  return marks;
}

export function drawChart(look: Look, s: Shape): string {
  const { p, rows, x, y, w, h, xr, cats, n, y0, y1, step, Y, X, XV, bw, base, stacked, barBoxes, points } = plot(s);
  const out: string[] = [];
  // ---- grid, axes and tick labels -----------------------------------------
  const tick = textAttrs(look, p, 'tick.', { font: 'mono', size: 9, weight: 400, color: 'muted' });
  const axis = col(look, p.stroke ?? 'ink/0.5'), grid = col(look, p['grid.color'] ?? 'ink/0.08'), sw = num(p.sw, 1);
  const unit = p.unit ?? '', pre = p.prefix ?? '';
  if (p.fill && p.fill !== 'none') out.push(`<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${col(look, p.fill)}"/>`);
  for (const v of ticks(y0, y1, step)) {
    const gy = Y(v);
    if (p.grid !== '0' && p.grid !== 'x' && Math.abs(gy - (y + h)) > 0.5) out.push(`<line x1="${x}" y1="${gy}" x2="${x + w}" y2="${gy}" stroke="${grid}" stroke-width="1"/>`);
    if (p.yaxis !== '0') out.push(`<text x="${x - 8}" y="${r2(gy + tick.size * 0.35)}" text-anchor="end" ${tick.a}>${esc(pre + fmt(v) + unit)}</text>`);
  }
  if (xr) {
    const xs = safeStep(p.xstep, xr[1] - xr[0]);
    for (const v of ticks(xr[0], xr[1], xs)) {
      if ((p.grid === 'both' || p.grid === 'x') && v > xr[0]) out.push(`<line x1="${XV(v)}" y1="${y}" x2="${XV(v)}" y2="${y + h}" stroke="${grid}" stroke-width="1"/>`);
      out.push(`<text x="${XV(v)}" y="${y + h + 8 + tick.size}" text-anchor="middle" ${tick.a}>${esc(fmt(v) + (p.xunit ?? ''))}</text>`);
    }
  } else cats.forEach((c, i) => {
    if (p.grid === 'x' && i > 0) out.push(`<line x1="${r2(x + bw * i)}" y1="${y}" x2="${r2(x + bw * i)}" y2="${y + h}" stroke="${grid}" stroke-width="1"/>`);
    out.push(`<text x="${X(i)}" y="${y + h + 8 + tick.size}" text-anchor="middle" ${tick.a}>${esc(c)}</text>`);
  });
  // ---- series ---------------------------------------------------------------
  const lab = textAttrs(look, p, 'value.', { font: 'mono', size: 9, weight: 400, color: 'ink' });
  const labels = p.labels === '1';
  const value = (cx: number, cy: number, v: number, plus = false) => labels && out.push(`<text x="${cx}" y="${r2(cy)}" text-anchor="middle" ${lab.a}>${esc((plus ? '+' : '') + pre + fmt(v) + unit)}</text>`);
  // series="a,b,c": the look's colours for the series in order, in place of the built-in list
  const palette = p.series ? p.series.split(/[\s,]+/).filter(Boolean) : [];
  const pal = palette.length ? palette : PALETTE;
  const colour = (r: (typeof rows)[number], k: 'fill' | 'stroke') => r.p[k] ?? r.p.fill ?? r.p.stroke ?? pal[rows.indexOf(r) % pal.length];
  const rad = num(p['bar.radius'], 2);
  // bar.tint=0.15: a bar is a light tint of its colour with an outline in the colour itself
  const tint = p['bar.tint'] ? num(p['bar.tint'], 0) : 0;
  for (const { r, i, q, lo, hi, top, bh, bx, ww } of barBoxes) {
    // fill.3=accent colours the third bar of the series on its own
    const own = r.p.stroke && r.p.fill ? ` stroke="${col(look, r.p.stroke)}" stroke-width="${num(r.p.sw, 1)}"` : '';
    // a colour that already has its own opacity, or a row with its own outline, is drawn as given
    const c = r.p[`fill.${i + 1}`] ?? colour(r, 'fill'), tinted = tint > 0 && !own && !/\/[\d.]+$/.test(c);
    const outline = tinted ? ` stroke="${col(look, c)}" stroke-width="1"` : own;
    out.push(`<rect x="${bx}" y="${top}" width="${ww}" height="${r2(Math.max(bh, 0.5))}"${rad && bh > rad * 2 && !stacked ? ` rx="${rad}"` : ''} fill="${col(look, tinted ? `${c}/${tint}` : c)}"${outline}/>`);
    // a floating step that does not start at zero is a change: say so with a sign
    value(r2(bx + ww / 2), hi >= lo ? top - 4 : top + bh + lab.size + 2, q.length === 2 ? hi - lo : q[0], q.length === 2 && lo !== 0 && hi > lo);
  }
  for (const { r, pts } of points) {
    const stroke = col(look, colour(r, 'stroke')), lw = num(r.p.sw, 2);
    if (!pts.length) continue;
    const d = pts.map((q) => `${q.x},${q.y}`).join(' ');
    // an area is filled down to the axis, or in a stack down to the area under it
    const shape = pts[0].lo === undefined ? `${pts[0].x},${base} ${d} ${pts[pts.length - 1].x},${base}` : `${d} ${[...pts].reverse().map((q) => `${q.x},${q.lo}`).join(' ')}`;
    if (r.id === 'area') out.push(`<polygon points="${shape}" fill="${col(look, r.p.fill ?? colour(r, 'stroke') + (/\/[\d.]+$/.test(colour(r, 'stroke')) ? '' : '/0.1'))}"/>`);
    if (r.id !== 'dots') out.push(`<polyline points="${d}" fill="none" stroke="${stroke}" stroke-width="${lw}" stroke-linejoin="round" stroke-linecap="round"${r.p.dash ? ` stroke-dasharray="${esc(r.p.dash)}"` : ''}/>`);
    if (r.id === 'dots' || r.p.dots === '1') for (const q of pts) if (!q.gap) out.push(`<circle cx="${q.x}" cy="${q.y}" r="${r.id === 'dots' ? num(r.p.r, q.r || 4) : 3}" fill="${r.id === 'dots' ? col(look, r.p[`fill.${q.i + 1}`] ?? r.p.fill ?? colour(r, 'stroke')) : col(look, look.canvas.paper ?? 'paper')}" stroke="${r.id === 'dots' && !(r.p.fill && r.p.stroke) ? 'none' : stroke}" stroke-width="${r.id === 'dots' ? num(r.p.sw, 1.2) : lw}"${r.id === 'dots' && r.p.opacity ? ` fill-opacity="${num(r.p.opacity, 1)}"` : ''}/>`);
    for (const q of pts) if (!q.gap) value(q.x, q.y - 8, q.v);
  }
  // ---- axis lines, titles and the key ----------------------------------------
  out.push(`<path d="M ${x},${y} L ${x},${y + h} L ${x + w},${y + h}" fill="none" stroke="${axis}" stroke-width="${sw}"/>`);
  if (y0 < 0 && y1 > 0 && p.zero !== '0') out.push(`<line x1="${x}" y1="${base}" x2="${x + w}" y2="${base}" stroke="${axis}" stroke-width="${sw}"/>`);
  const ttl = textAttrs(look, p, 'axis.', { font: 'sans', size: 10, weight: 400, color: 'muted' });
  if (p.xtitle) out.push(`<text x="${x + w / 2}" y="${y + h + 36}" text-anchor="middle" ${ttl.a}>${esc(p.xtitle)}</text>`);
  if (p.ytitle) out.push(`<text x="${x}" y="${y - 12}" ${ttl.a}>${esc(p.ytitle)}</text>`);
  const named = rows.filter((r) => r.cells[0]);
  if (named.length > 1 && p.key !== '0') {
    let kx = x + w;
    for (const r of [...named].reverse()) {
      const tw = textWidth(r.cells[0], ttl.size, ttl.font, 400, 0);
      kx -= tw;
      out.push(`<text x="${r2(kx)}" y="${y - 12}" ${ttl.a}>${esc(r.cells[0])}</text>`);
      kx -= 14;
      out.push(`<rect x="${r2(kx)}" y="${y - 20}" width="10" height="10" rx="2" fill="${col(look, colour(r, r.id === 'bars' ? 'fill' : 'stroke'))}"/>`);
      kx -= 16;
    }
  }
  if (s.text) { const t = textAttrs(look, p, 'title.', { font: 'sans', size: 12, weight: 600, color: 'ink' }); out.push(`<text x="${x}" y="${y - (p.ytitle || (named.length > 1 && p.key !== '0') ? 32 : 12)}" ${t.a}>${esc(s.text)}</text>`); }
  return out.join('\n');
}
