// Text edits. The diagram file is the source of truth; every visual edit is a patch to the
// statement of the element that changed, so untouched lines stay byte-identical.
import { parseStatements, stripComment, isHashComment, tokenize } from './parse.ts';
import type { Tok } from './parse.ts';

const OPS = ['->', '--', '<->'];
const SIZE = /^\d+(\.\d+)?x(\d+(\.\d+)?|auto)$/; // WxH, or Wxauto on a card
const n = (v: number) => String(Math.round(v));

function quote(v: string): string {
  return '"' + v.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\n/g, '\\n') + '"';
}

export function fmtTok(t: Tok): string {
  if (t.t === 'str') return quote(t.v);
  if (t.t === 'prop') return `${t.k}=${t.q || t.v === '' || /[\s"]/.test(t.v) ? quote(t.v) : t.v}`;
  return t.v;
}
// A table row ("|" or "|=") starts its own indented line, so tables stay readable after an edit.
const isRowStart = (t: Tok) => t.t === 'word' && (t.v === '|' || t.v === '|=');
export const fmtStmt = (toks: Tok[]) => toks.map((t, i) => (i === 0 ? '' : isRowStart(t) ? '\n  ' : ' ') + fmtTok(t)).join('');

export type RowSpec = { id?: string; kind: 'row' | 'head' | 'rule'; cells: string[]; vals?: string[]; p?: Record<string, string> };
// A row's tokens, compared by what they say: its words and texts in order, its properties in any order.
const rowKey = (g: Tok[]) => JSON.stringify([g.filter((t) => t.t !== 'prop').map((t) => [t.t, t.v]), g.filter((t) => t.t === 'prop').map((t) => `${t.k}=${t.v}`).sort()]);
// Replace all rows of a table or card statement. A row that comes back unchanged keeps its tokens as written
// (properties before the text, say), so the diff shows only the rows that changed.
export function setRows(toks: Tok[], rows: RowSpec[]): Tok[] {
  const i = toks.findIndex(isRowStart);
  const out = i >= 0 ? toks.slice(0, i) : toks;
  const old: (Tok[] | null)[] = [];
  if (i >= 0) for (const t of toks.slice(i)) { if (isRowStart(t)) old.push([t]); else old[old.length - 1]!.push(t); }
  for (const r of rows) {
    const g: Tok[] = [{ t: 'word', v: r.kind === 'head' ? '|=' : '|' }];
    if (r.kind === 'rule') g.push({ t: 'word', v: '---' });
    else {
      if (r.id) g.push({ t: 'word', v: r.id });
      for (const c of r.cells) g.push({ t: 'str', v: c });
      for (const v of r.vals ?? []) g.push({ t: 'word', v });
      for (const [k, v] of Object.entries(r.p ?? {})) g.push({ t: 'prop', k, v });
    }
    const key = rowKey(g), k = old.findIndex((o) => o !== null && rowKey(o) === key);
    if (k >= 0) { out.push(...old[k]!); old[k] = null; } else out.push(...g);
  }
  return out;
}

// The cells of a row typed as "a | b | c". One space either side of a "|" belongs to the separator; any
// more is the cell's own, so an indented cell keeps its indentation. Spaces at the end of the row go.
export function splitCells(text: string): string[] {
  const parts = text.replace(/\s+$/, '').split('|');
  return parts.map((c, i) => (i > 0 ? c.replace(/^ /, '') : c).replace(i < parts.length - 1 ? / $/ : /\s+$/, ''));
}

export type Patch = (toks: Tok[]) => Tok[] | null; // null deletes the statement

// Apply patches keyed by the 1-based first line of a statement.
export function patchSource(src: string, patches: Map<number, Patch>): string {
  const lines = src.split('\n');
  const stmts = parseStatements(src).filter((s) => patches.has(s.line)).sort((a, b) => b.line - a.line);
  for (const st of stmts) {
    const next = patches.get(st.line)!(st.toks.map((t) => ({ ...t })));
    if (next === null) { lines.splice(st.line - 1, st.end - st.line + 1); continue; }
    // a file written with Windows line ends keeps them on the lines written again; the last line of a file that
    // does not end in a line break keeps having none
    const old = lines.slice(st.line - 1, st.end);
    const endsFile = st.end === lines.length && !old[old.length - 1].endsWith('\r');
    // a one-line statement that ends the file has no line end of its own: the line above it says the file's
    const eol = lines[st.line - 1].endsWith('\r') || (endsFile && st.line === st.end && lines[st.line - 2]?.endsWith('\r')) ? '\r' : '';
    if (endsFile && eol) old[old.length - 1] += eol; // it lacks one only for ending the file: a row added after it needs it
    const out = keepComments(old, fmtStmt(next).split('\n'), eol);
    if (endsFile && out.length) out[out.length - 1] = out[out.length - 1].replace(/\r$/, '');
    lines.splice(st.line - 1, st.end - st.line + 1, ...out);
  }
  return lines.join('\n');
}

// A statement written over several lines (a table's rows) is rewritten whole, so the comments in it are carried
// over: each written line keeps the comment after it and the comment or blank lines under it. A line goes with
// the written line it still reads as (in its own place first), else with the one in its place when no line was added or taken out (the
// row whose cell changed), and the first with the first (the statement itself). A line taken out takes its own
// comment with it; the lines under it stay, under the line above. Lines are compared by their tokens, and a line
// whose tokens did not change is put back as it was written: columns lined up with spaces, escapes and line end
// and all. `eol` (\r in a file with Windows line ends) goes on the lines written again.
function keepComments(old: string[], fresh: string[], eol: string): string[] {
  type Unit = { code: string; raw: string; comment: string; after: string[] };
  const units: Unit[] = [];
  for (const raw of old) {
    const code = isHashComment(raw.trim()) ? '' : stripComment(raw);
    if (code.trim()) units.push({ code: fmtStmt(tokenize(code)), raw, comment: raw.slice(code.length).trim(), after: [] });
    else units[units.length - 1]?.after.push(raw);
  }
  const owner = new Array<number>(fresh.length).fill(-1), used = new Set<number>();
  // a line that reads the same in the same place is the same line, even when another reads like it too
  fresh.forEach((l, j) => { if (units[j]?.code === l.trim()) { owner[j] = j; used.add(j); } });
  fresh.forEach((l, j) => {
    if (owner[j] >= 0) return;
    const i = units.findIndex((u, k) => !used.has(k) && u.code === l.trim());
    if (i >= 0) { owner[j] = i; used.add(i); }
  });
  fresh.forEach((_, j) => {
    const i = j === 0 || units.length === fresh.length ? j : -1;
    if (owner[j] < 0 && i >= 0 && !used.has(i)) { owner[j] = i; used.add(i); }
  });
  // the lines under a row that went: under the nearest row above it that stayed
  const under = new Map<number, string[]>();
  units.forEach((u, i) => {
    if (used.has(i) || !u.after.length) return;
    let k = i - 1;
    while (k >= 0 && !used.has(k)) k--;
    const j = k >= 0 ? owner.indexOf(k) : 0;
    under.set(j, [...(under.get(j) ?? []), ...u.after]);
  });
  return fresh.flatMap((l, j) => {
    const u = owner[j] >= 0 ? units[owner[j]] : undefined;
    return [u?.code === l.trim() ? u.raw : l + (u?.comment ? ' ' + u.comment : '') + eol, ...(u?.after ?? []), ...(under.get(j) ?? [])];
  });
}

export function appendStatements(src: string, stmts: string[]): string {
  const body = src.replace(/\s+$/, '');
  return (body ? body + '\n' : '') + stmts.join('\n') + '\n';
}

// Move a statement to the end of the file (drawn last within its group) or to just after the header.
export function moveStatement(src: string, line: number, where: 'front' | 'back'): string {
  const all = parseStatements(src);
  const st = all.find((s) => s.line === line);
  if (!st) return src;
  const lines = src.split('\n');
  const chunk = lines.splice(st.line - 1, st.end - st.line + 1);
  if (where === 'front') {
    const body = lines.join('\n').replace(/\s+$/, '');
    return body + '\n' + chunk.join('\n') + '\n';
  }
  const header = all.filter((s) => s !== st && s.toks[0].t === 'word' && (s.toks[0].v === 'look' || s.toks[0].v === 'canvas'));
  let at = header.length ? Math.max(...header.map((s) => s.end)) : 0;
  if (at >= st.line) at -= chunk.length;
  lines.splice(at, 0, ...chunk);
  return lines.join('\n');
}

// Move statements one past another: each move takes the statement starting at `line` and puts it just
// after (`where: 'after'`) or just before its `anchor` statement. Lines are those of `src`, before any
// move, and the moves apply in order, so moving several statements is one call.
export function moveStatementsPast(src: string, moves: { line: number; anchor: number; where: 'after' | 'before' }[]): string {
  const lines = src.split('\n');
  const stmts = parseStatements(src);
  // the file as segments: one per statement, one per line between statements (comments, blanks)
  const segs: { line: number; text: string[] }[] = [];
  let i = 1;
  for (const st of [...stmts].sort((a, b) => a.line - b.line)) {
    for (; i < st.line; i++) segs.push({ line: -1, text: [lines[i - 1]] });
    segs.push({ line: st.line, text: lines.slice(st.line - 1, st.end) });
    i = st.end + 1;
  }
  for (; i <= lines.length; i++) segs.push({ line: -1, text: [lines[i - 1]] });
  for (const m of moves) {
    const from = segs.findIndex((s) => s.line === m.line);
    if (from < 0 || m.line === m.anchor) continue;
    const [seg] = segs.splice(from, 1);
    const to = segs.findIndex((s) => s.line === m.anchor);
    if (to < 0) { segs.splice(from, 0, seg); continue; }
    segs.splice(m.where === 'after' ? to + 1 : to, 0, seg);
  }
  return segs.flatMap((s) => s.text).join('\n');
}

// ---- token helpers --------------------------------------------------------
const hasId = (toks: Tok[]) => toks[0]?.t === 'word' && toks[0].v.endsWith(':') && toks[0].v.length > 1;
const opIndex = (toks: Tok[]) => toks.findIndex((t) => t.t === 'word' && OPS.includes(t.v));
export const isConnector = (toks: Tok[]) => opIndex(toks) >= 0;
// Index after which positional parts (text, at, size) are inserted for an element statement.
function bodyStart(toks: Tok[]): number { return (hasId(toks) ? 1 : 0) + 1; }

// base: the y an anchored position (at 40,below+24) counts from, as the scene found it. Given one, an anchored
// position stays anchored and only its number changes; without one it is written as a plain number.
export function setAt(toks: Tok[], x: number, y: number, base?: number): Tok[] {
  const i = toks.findIndex((t) => t.t === 'word' && t.v === 'at');
  const rel = i >= 0 ? /^[^,]+,(below|[A-Za-z_][\w-]*\.(?:top|bottom))(?:[+-]\d+(?:\.\d+)?)?$/.exec(toks[i + 1]?.v ?? '') : null;
  if (rel && base !== undefined) {
    const d = Math.round((y - base) * 100) / 100;
    toks[i + 1] = { t: 'word', v: `${Math.round(x * 100) / 100},${rel[1]}${d ? (d > 0 ? '+' : '-') + Math.abs(d) : ''}` };
    return toks;
  }
  if (i >= 0 && toks[i + 1]) { toks[i + 1] = { t: 'word', v: `${n(x)},${n(y)}` }; return toks; }
  let at = bodyStart(toks);
  if (toks[at]?.t === 'str') at++;
  toks.splice(at, 0, { t: 'word', v: 'at' }, { t: 'word', v: `${n(x)},${n(y)}` });
  return toks;
}

// An anchor written as REF or REF+N / REF-N (below+24, fig1.top+24): the same anchor with its number set to n.
export function withAnchorNumber(raw: string, n: number): string {
  const ref = raw.replace(/[+-]\d+(?:\.\d+)?$/, '');
  const d = Math.round(n * 100) / 100;
  return d ? `${ref}${d > 0 ? '+' : '-'}${Math.abs(d)}` : ref;
}

// h 'auto' writes Wxauto: a card whose height follows its rows
export function setSize(toks: Tok[], w: number, h: number | 'auto'): Tok[] {
  const v = `${n(w)}x${h === 'auto' ? 'auto' : n(h)}`;
  // the size word is the size drawn when there is one (buildScene reads size= only without it)
  const i = toks.findIndex((t, k) => t.t === 'word' && SIZE.test(t.v) && k >= bodyStart(toks));
  if (i >= 0) { toks[i] = { t: 'word', v }; return toks; }
  // else size=WxH is the same size written as a property: change it there (a row's size= is its font size; leave it)
  const r0 = toks.findIndex(isRowStart), lim = r0 >= 0 ? r0 : toks.length;
  const p = toks.findIndex((t, k) => k < lim && t.t === 'prop' && t.k === 'size' && SIZE.test(t.v));
  if (p >= 0) { toks[p] = { ...toks[p], v }; return toks; }
  const a = toks.findIndex((t) => t.t === 'word' && t.v === 'at');
  let at = a >= 0 ? a + 2 : bodyStart(toks) + (toks[bodyStart(toks)]?.t === 'str' ? 1 : 0);
  toks.splice(at, 0, { t: 'word', v });
  return toks;
}

export function setText(toks: Tok[], text: string): Tok[] {
  const r0 = toks.findIndex(isRowStart), lim = r0 >= 0 ? r0 : toks.length;
  const i = toks.findIndex((t, n) => n < lim && t.t === 'str');
  if (i >= 0) { if (text === '') toks.splice(i, 1); else toks[i] = { t: 'str', v: text }; return toks; }
  if (text === '') return toks;
  const op = opIndex(toks);
  toks.splice(op >= 0 ? op + 2 : bodyStart(toks), 0, { t: 'str', v: text });
  return toks;
}

export function setProp(toks: Tok[], k: string, v: string | null): Tok[] {
  const r0 = toks.findIndex(isRowStart), lim = r0 >= 0 ? r0 : toks.length; // a table's own properties come before its rows
  const i = toks.findIndex((t, n) => n < lim && t.t === 'prop' && t.k === k);
  if (v === null) { if (i >= 0) toks.splice(i, 1); return toks; }
  if (i >= 0) toks[i] = { t: 'prop', k, v, q: toks[i].q }; // written back quoted if it was
  else { const r = toks.findIndex(isRowStart); toks.splice(r >= 0 ? r : toks.length, 0, { t: 'prop', k, v }); }
  return toks;
}

// The style word of an element statement (the word after the id).
export function setKind(toks: Tok[], name: string): Tok[] {
  toks[bodyStart(toks) - 1] = { t: 'word', v: name };
  return toks;
}

export function setEnd(toks: Tok[], which: 'a' | 'b', raw: string): Tok[] {
  const op = opIndex(toks);
  if (op >= 0) toks[which === 'a' ? op - 1 : op + 1] = { t: 'word', v: raw };
  return toks;
}
export function setOp(toks: Tok[], op: string): Tok[] {
  const i = opIndex(toks);
  if (i >= 0) toks[i] = { t: 'word', v: op };
  return toks;
}

// A fresh id that no statement uses yet: base, base2, base3, ... A taken base
// that already ends in a number counts on from that number, so a copy of rect3
// is rect4 (or the next free rectN after it), not rect32.
export function freshId(src: string, base: string): string {
  const used = new Set<string>();
  for (const s of parseStatements(src)) if (hasId(s.toks)) used.add(s.toks[0].v.slice(0, -1));
  const b = base.replace(/[^A-Za-z0-9_]/g, '') || 'el';
  if (!used.has(b)) return b;
  const m = /^(.*?[^\d])(\d+)$/.exec(b);
  const stem = m ? m[1] : b;
  for (let i = m ? Number(m[2]) + 1 : 2; ; i++) if (!used.has(`${stem}${i}`)) return `${stem}${i}`;
}
