// Runs: words inside one text drawn in another style, and chips (badges) that size themselves to their text.
//
//   "Rejected{muted: · invalid, with reason}"    the part in braces in the look's muted colour
//   "{status: 9} Rejected"                       a chip: the text style `status` has chip=, so it draws a box
//   "The **Web app** sends *async* `POST /x`"     Markdown: bold, italic and code (mono) runs, below
//
// The name before the colon is a text style of the look, a colour of the look (muted and soft are also regular
// weight), or bold, mono, sans or serif. One space after the colon is not part of the run. A doubled opening brace
// writes a run's shape as plain text: "{{bold: true}" draws {bold: true}. Text with no known name in braces, and
// "{{name}}" templates (no colon), draw as written. Any
// other name is not a run: the braces stay as written, so text that already had braces in it draws as before.
// A run takes the style's font, size, weight, colour, letter-spacing and caps; whatever it leaves out comes from
// the text around it. Each run is placed at its measured width (the look's fonts, as measureText measures them), so
// a renderer that draws them must place them the same way: the Rust renderer mirrors this file.
import type { Look, Props } from './look.ts';
import { color, fontFamily } from './look.ts';
import { measureText } from './scene.ts';

export type Run = { t: string; p?: Props; esc?: boolean }; // esc: an escaped run, drawn as plain text
export type RunBase = { font: string; size: number; weight: number; color: string; spacing: number; italic?: boolean };

const RUN = /\{([A-Za-z][\w-]*): ?([^{}]*)\}/g;
const FONTS = ['mono', 'sans', 'serif'];

// The properties a run name stands for, or null when the name is not one a run can have. A name all in capitals
// ({MUTED: …}, which caps= makes of {muted: …}) is read as the look's lower-case name when it has no name of its own;
// a name in mixed case ({Card: 4242}, a payload's key) is not, so it stays as written.
export function runProps(look: Look, name: string): Props | null {
  const lower = name.toLowerCase();
  return propsOf(look, name) ?? (name !== lower && name === name.toUpperCase() ? propsOf(look, lower) : null);
}
function propsOf(look: Look, name: string): Props | null {
  const st = look.styles.get(name);
  // a text style is a whole look of its own: what it leaves out is the plain text's, not the words around it
  if (st && st.kind === 'text') return { weight: '400', spacing: '0', ...st.props };
  // the look's quiet colours are also regular weight, as diagram-design sets the aside after a bold name
  // paper and card are what pages and boxes are filled with: words in them would vanish, so they are no run name
  if (look.colors.has(name) && name !== 'paper' && name !== 'card') return name === 'muted' || name === 'soft' ? { color: name, weight: '400' } : { color: name };
  if (name === 'bold') return { weight: '600' };
  if (FONTS.includes(name)) return { font: name };
  return null;
}

// ---- Markdown: **bold**, *italic*, ***bold italic*** and `code` -------------------------------------------------
// Marks work in the plain words of a text and inside a run's braces, never across a brace or a line, and they do not
// nest: the words between two marks are drawn as written. A star opens before a word (no letter or digit just before
// it, no space just after) and closes after one (no space or slash just before it, no letter or digit just after);
// a star with punctuation on both sides does neither. A closing mark pairs with the nearest opening mark of its kind
// since the last span, as in CommonMark. So 0..*, src/*.ts, a * b, 2*3*4, COUNT(*) and f(**kwargs) stay as they
// are. Outside code a backslash before * or ` draws it as written and is itself dropped, so an escape means the
// same on every wrapped line; in a .fdraw string it is written twice ("\\*"). Inside code all is drawn as written. Positions count code points, so the
// Rust renderer, which counts chars, finds the same marks.
export type MdSpan = { open: number; close: number; n: number; code: boolean }; // n: the mark's length; close: where the closing mark starts

const isWordChar = (ch: string | undefined) => ch !== undefined && /[\p{Alphabetic}\p{N}]/u.test(ch);
const isSpace = (ch: string | undefined) => ch === ' ' || ch === '\t';
const isPunct = (ch: string | undefined) => ch !== undefined && !isSpace(ch) && !isWordChar(ch);

// The marked spans of c[from, to), in order. Code first, as in CommonMark: each backtick closes the one before it,
// and the words inside are drawn as written. Then the stars between code spans, in one pass: a star that can close
// pairs with the last opening star of its length since the last span, and every earlier opening star is forgotten,
// since spans do not nest. So a line of marks that never close takes no longer than any other (a file is untrusted
// on the Worker).
export function mdSpans(c: string[], from = 0, to = c.length): MdSpan[] {
  const escaped = (i: number) => c[i] === '\\' && i + 1 < to && (c[i + 1] === '*' || c[i + 1] === '`');
  const code: MdSpan[] = [];
  let tick = -1;
  for (let i = from; i < to; i++) {
    // inside code a backslash is a backslash, as in CommonMark: `C:\Apps\` closes
    if (tick < 0 && escaped(i)) { i++; continue; }
    if (c[i] !== '`') continue;
    if (tick < 0) { tick = i; continue; }
    // an empty pair (``) is drawn as written
    if (i !== tick + 1) code.push({ open: tick, close: i, n: 1, code: true });
    tick = -1;
  }
  const out: MdSpan[] = [];
  let a = from;
  for (const span of [...code, undefined]) {
    stars(c, a, span ? span.open : to, from, to, out);
    if (span) { out.push(span); a = span.close + 1; }
  }
  return out;
}

// The star spans of c[from, to), which has no code in it, added to out. A star next to a code span sees the backtick
// beside it, so *.txt (*`.log`) stays as written; lo and hi bound the whole stretch.
function stars(c: string[], from: number, to: number, lo: number, hi: number, out: MdSpan[]) {
  const opened = new Map<number, number>(); // a star's length -> where the last one that can open is
  for (let i = from; i < to;) {
    if (c[i] === '\\' && i + 1 < to && (c[i + 1] === '*' || c[i + 1] === '`')) { i += 2; continue; }
    if (c[i] !== '*') { i++; continue; }
    let k = i;
    while (k < to && c[k] === '*') k++;
    const n = k - i, before = i > lo ? c[i - 1] : undefined, after = k < hi ? c[k] : undefined;
    // between two punctuation marks a star stays a star: COUNT(*), .*/, app-[0-9]*.log
    const both = isPunct(before) && isPunct(after);
    const open = n <= 3 && !both && !isWordChar(before) && after !== undefined && !isSpace(after);
    const close = n <= 3 && !both && before !== undefined && !isSpace(before) && before !== '/' && !isWordChar(after);
    const o = opened.get(n);
    if (close && o !== undefined) {
      opened.clear();
      // an empty pair (****) is drawn as written
      if (i !== o + n) out.push({ open: o, close: i, n, code: false });
    } else if (open) opened.set(n, i);
    i = k;
  }
}

const MD_PROPS: Record<number, Props> = { 1: { italic: '1' }, 2: { weight: '600' }, 3: { weight: '600', italic: '1' } };
const unescapeMd = (s: string) => s.replace(/\\([*`])/g, '$1');

// A stretch with its Markdown marks made into runs. base: the run's own properties, under the marks'.
function mdRuns(s: string, base?: Props): Run[] {
  if (!/[*`]/.test(s)) return [base ? { t: s, p: base } : { t: s }];
  const c = Array.from(s), out: Run[] = [];
  const plain = (a: number, b: number) => {
    if (b <= a) return;
    const raw = c.slice(a, b).join(''), t = unescapeMd(raw);
    out.push(base ? { t, p: base } : t !== raw ? { t, esc: true } : { t });
  };
  let last = 0;
  for (const span of mdSpans(c)) {
    plain(last, span.open);
    const inner = c.slice(span.open + span.n, span.close).join('');
    out.push({ t: span.code ? inner : unescapeMd(inner), p: { ...base, ...(span.code ? { font: 'mono' } : MD_PROPS[span.n]) } });
    last = span.close + span.n;
  }
  plain(last, c.length);
  return out;
}

// The text split into its runs: plain stretches have no p. A brace with a name that is no run stays as written, and
// Markdown does not reach into it or across it.
export function splitRuns(look: Look, text: string): Run[] {
  const out: Run[] = [];
  let last = 0;
  // a loop, not push(...): a long line has more runs than a call has room for arguments
  const add = (rs: Run[]) => { for (const r of rs) out.push(r); };
  const plain = (to: number) => { if (to > last) add(mdRuns(text.slice(last, to))); };
  for (const m of text.matchAll(RUN)) {
    const at = m.index!, p = runProps(look, m[1]);
    if (p && at > 0 && text[at - 1] === '{') {
      // {{name: words}: the doubled brace is the escape, and the run's shape is drawn as written with one brace
      plain(at - 1);
      out.push({ t: m[0], esc: true });
    } else if (p) {
      plain(at);
      add(p.chip && p.chip !== 'none' ? [{ t: m[2], p }] : mdRuns(m[2], p));
    } else {
      plain(at);
      out.push({ t: m[0] });
    }
    last = at + m[0].length;
  }
  plain(text.length);
  // plain stretches next to each other are one: the words before an escaped run join it, as they always have
  const merged: Run[] = [];
  for (const r of out) {
    const prev = merged[merged.length - 1];
    if (prev && !prev.p && !r.p && !prev.esc) merged[merged.length - 1] = r.esc ? { t: prev.t + r.t, esc: true } : { t: prev.t + r.t };
    else merged.push(r);
  }
  // a text of more runs than any line can show is drawn as written: a share link inflates to a megabyte of text,
  // and half a million runs would be tens of megabytes of SVG on the Worker
  return merged.length > MAX_RUNS ? [{ t: text }] : merged;
}
export const MAX_RUNS = 1000;

// The words as a reader sees them: the runs' text without the braces and names (chips keep their text).
export function plainText(look: Look, text: string): string {
  if (!/[{*`]/.test(text)) return text;
  return splitRuns(look, text).map((r) => (r.p?.caps === '1' ? r.t.toUpperCase() : r.t)).join('');
}

const num = (v: string | undefined, d: number) => (v === undefined || v === '' || isNaN(+v) ? d : +v);
const r2 = (n: number) => Math.round(n * 100) / 100;
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

type Placed = { t: string; x: number; w: number; font: string; size: number; weight: number; color: string; spacing: number; italic: boolean; chip?: { x: number; w: number; h: number; fill: string; border: string; sw: number; rx: number } };

// A run's own look, with the text around it filling in what the run leaves out.
function styled(r: Run, base: RunBase) {
  const p = r.p ?? {};
  const size = num(p.size, base.size);
  return {
    t: p.caps === '1' ? r.t.toUpperCase() : r.t,
    font: p.font ?? base.font, size, weight: num(p.weight, base.weight),
    color: p.color ?? base.color, spacing: p.spacing !== undefined ? num(p.spacing, 0) : base.spacing,
    italic: p.italic !== undefined ? p.italic === '1' : !!base.italic, chip: p.chip && p.chip !== 'none' ? p : undefined,
  };
}

// Lays the runs out from x = 0: each run's start and width, a chip's box, and the total width.
export function layoutRuns(look: Look, runs: Run[], base: RunBase): { placed: Placed[]; w: number } {
  const placed: Placed[] = [];
  let x = 0;
  runs.forEach((r, i) => {
    const s = styled(r, base);
    if (!s.t && !s.chip) return;
    const tw = measureText(look, s.t, s.size, s.font, s.weight, s.spacing);
    if (s.chip) {
      const c = s.chip, pad = num(c['chip.pad'], 4), gap = num(c['chip.gap'], 6);
      const w = Math.max(num(c['chip.min'], 0), Math.ceil(tw + pad * 2)), h = num(c['chip.h'], Math.ceil(s.size + 4.5));
      // a chip keeps a gap from the words before and after it; spaces at its edge in the text are part of that gap
      // (after another chip, that chip's gap is already there)
      if (i > 0 && placed.length && !placed[placed.length - 1].chip) x += gap;
      placed.push({ ...s, x: r2(x + (w - tw) / 2), w: tw, chip: { x: r2(x), w, h, fill: c.chip, border: c['chip.border'] ?? 'none', sw: num(c['chip.sw'], 0.8), rx: num(c['chip.radius'], 2) } });
      x += w;
      if (i < runs.length - 1) x += gap;
      return;
    }
    // spaces next to a chip are its gap, so they are not measured twice
    let t = s.t;
    const prevChip = placed.length && placed[placed.length - 1].chip, nextChip = runs[i + 1]?.p?.chip && runs[i + 1].p!.chip !== 'none';
    if (prevChip) t = t.replace(/^ +/, '');
    if (nextChip) t = t.replace(/ +$/, '');
    if (!t) return;
    const w = measureText(look, t, s.size, s.font, s.weight, s.spacing);
    placed.push({ ...s, chip: undefined, t, x: r2(x), w });
    x += w;
  });
  return { placed, w: r2(x) };
}

// Whether a line of text needs the run drawing: it has a run, or its own style is a chip.
export function needsRuns(look: Look, text: string, own?: Props): boolean {
  if (own?.chip && own.chip !== 'none') return true;
  return /[{*`]/.test(text) && splitRuns(look, text).some((r) => r.p || r.esc);
}

// How wide a line is when drawn with its runs.
export function runsWidth(look: Look, text: string, base: RunBase, own?: Props): number {
  return layoutRuns(look, linesRuns(look, text, own), base).w;
}

function linesRuns(look: Look, text: string, own?: Props): Run[] {
  return own?.chip && own.chip !== 'none' ? [{ t: text, p: own }] : splitRuns(look, text);
}

// One line drawn with its runs. Without chips it is one <text> whose spans follow each other as the font sets them
// (kerning and all), anchored like a plain text. With chips, each chip is a box at its measured place, its text is
// centred in it and the words after it start at its measured end; the rest follow on.
// anchor is where x is: the start, middle or end of the whole line, as for a plain text. multiply (a text's
// blend=multiply) goes into the one style attribute: a second style= would make the SVG invalid XML.
export function runsSvg(look: Look, text: string, x: number, y: number, anchor: string | undefined, base: RunBase, multiply = false, own?: Props): string {
  const { placed, w } = layoutRuns(look, linesRuns(look, text, own), base);
  const attrs = (r: Placed) => {
    let a = `font-family="${esc(fontFamily(look, r.font))}" font-size="${r.size}" fill="${esc(color(look, r.color))}"`;
    if (r.weight !== 400) a += ` font-weight="${r.weight}"`;
    if (r.italic) a += ' font-style="italic"';
    if (r.spacing) a += ` letter-spacing="${r2(r.spacing * r.size)}"`;
    return a;
  };
  const open = `<text xml:space="preserve" style="white-space:pre${multiply ? ';mix-blend-mode:multiply' : ''}"`;
  if (!placed.some((r) => r.chip)) {
    const ta = anchor === 'middle' || anchor === 'end' ? ` text-anchor="${anchor}"` : '';
    return `${open} x="${r2(x)}" y="${r2(y)}"${ta}>${placed.map((r) => `<tspan ${attrs(r)}>${esc(r.t)}</tspan>`).join('')}</text>`;
  }
  const x0 = anchor === 'middle' ? x - w / 2 : anchor === 'end' ? x - w : x;
  const out: string[] = [];
  for (const r of placed) {
    if (!r.chip) continue;
    const c = r.chip, top = r2(y - r.size * 0.35 - c.h / 2);
    const border = c.border !== 'none' ? ` stroke="${esc(color(look, c.border))}" stroke-width="${c.sw}"` : '';
    out.push(`<rect x="${r2(x0 + c.x)}" y="${top}" width="${c.w}" height="${c.h}" rx="${c.rx}" fill="${esc(color(look, c.fill))}"${border}/>`);
  }
  const spans = placed.map((r, i) => {
    const fixed = i === 0 || r.chip || placed[i - 1].chip;
    return `<tspan${fixed ? ` x="${r2(x0 + r.x)}"` : ''} ${attrs(r)}>${esc(r.t)}</tspan>`;
  }).join('');
  out.push(`${open} y="${r2(y)}">${spans}</text>`);
  return out.join('\n');
}
