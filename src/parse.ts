// Tokenizer shared by diagram files and look files.
// A statement is one line plus any following indented lines.
// Comments: a line starting with "# " (or a bare "#"), or anything after "//".

// q: a property whose value was written in quotes, so an edit can write it back the same way
export type Tok = { t: 'str' | 'word' | 'prop'; v: string; k?: string; q?: boolean };
export type Stmt = { line: number; end: number; toks: Tok[] };

export function stripComment(s: string): string {
  let inQ = false;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (c === '\\' && inQ) { i++; continue; }
    if (c === '"') inQ = !inQ;
    else if (!inQ && c === '/' && s[i + 1] === '/') return s.slice(0, i);
  }
  return s;
}

export function tokenize(s: string): Tok[] {
  const out: Tok[] = [];
  let i = 0;
  const n = s.length;
  while (i < n) {
    while (i < n && /\s/.test(s[i])) i++;
    if (i >= n) break;
    const startsQuoted = s[i] === '"';
    const start = i;
    let buf = '';
    let inQ = false;
    while (i < n && (inQ || !/\s/.test(s[i]))) {
      const c = s[i];
      if (c === '"') inQ = !inQ;
      else if (c === '\\' && inQ && i + 1 < n) { i++; buf += s[i] === 'n' ? '\n' : s[i]; }
      else buf += c;
      i++;
    }
    if (startsQuoted) { out.push({ t: 'str', v: buf }); continue; }
    const m = /^([A-Za-z][\w./#-]*)=([\s\S]*)$/.exec(buf); // "/" and "#" so a legend key can carry a tint or a hex colour: swatch.muted/0.2=  swatch.#4a7c59=
    if (m) out.push(s[start + m[1].length + 1] === '"' ? { t: 'prop', k: m[1], v: m[2], q: true } : { t: 'prop', k: m[1], v: m[2] });
    else out.push({ t: 'word', v: buf });
  }
  return out;
}

// A whole line that is a comment written with # (and a space, so a colour like #fff never reads as one).
export const isHashComment = (trimmed: string) => trimmed === '#' || trimmed.startsWith('# ');

export function parseStatements(src: string): Stmt[] {
  const stmts: Stmt[] = [];
  const lines = src.split(/\r?\n/);
  lines.forEach((raw, idx) => {
    const trimmed = raw.trim();
    if (!trimmed) return;
    if (isHashComment(trimmed)) return;
    const text = stripComment(raw);
    if (!text.trim()) return;
    const toks = tokenize(text);
    if (/^\s/.test(raw) && stmts.length) { const last = stmts[stmts.length - 1]; last.toks.push(...toks); last.end = idx + 1; }
    else stmts.push({ line: idx + 1, end: idx + 1, toks });
  });
  return stmts;
}
