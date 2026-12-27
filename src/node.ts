// File-system loaders for the command-line tool. The rest of the core is browser-safe.
import { readFileSync, readdirSync, existsSync, mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir, homedir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { fontMeta, withoutLigatures } from './fontmeta.ts';
import { dirname, resolve, join, basename } from 'node:path';
import { parseLook, emptyLook, isBundledLook, bundledLook, defaultLook, BUNDLED_LOOK_NAMES, isWebLook } from './look.ts';
import type { Look, Issue } from './look.ts';
import { buildScene, lookPath, opensOf, isDiagramPath } from './scene.ts';
import { parseStatements } from './parse.ts';
import { withIconImages, usedIconImages, MAX_ICON_BYTES, MAX_ICON_FILES } from './iconfiles.ts';
import { hasWebIcons, localIconDirs, fetchWebIcons, listWebIcons, webFaces, webFetch, fetchWebLook, hostOf, MAX_FONT_BYTES } from './webassets.ts';
import type { WebIcons, Fetch } from './webassets.ts';
import { createHash } from 'node:crypto';
import { lstatSync, realpathSync, statSync } from 'node:fs';
import { isAbsolute, relative, sep } from 'node:path';
import type { Scene } from './scene.ts';

// A look is untrusted input, and what its folders hold ends up inside exported images. So a folder a look
// names (fontdir, icondir) must be a real folder inside the look's own folder, and only real files directly
// in it are read: no absolute paths, no climbing out with "..", no symbolic links.
function lookFolder(lookFile: string, d: string): string | null {
  if (isAbsolute(d)) return null;
  try {
    const home = realpathSync(dirname(lookFile)), dir = realpathSync(resolve(home, d));
    const rel = relative(home, dir);
    return rel.startsWith('..') || isAbsolute(rel) || !lstatSync(dir).isDirectory() ? null : dir;
  } catch { return null; }
}
function plainFiles(dir: string, ext: RegExp, maxBytes: number, maxFiles: number): string[] {
  const out: string[] = [];
  for (const f of readdirSync(dir).filter((n) => ext.test(n)).sort()) {
    if (out.length >= maxFiles) break;
    const full = dir + sep + f;
    try { const st = lstatSync(full); if (st.isFile() && !st.isSymbolicLink() && st.size <= maxBytes) out.push(full); } catch { /* unreadable: skipped */ }
  }
  return out;
}

// The SVG files in the look's icon folders. Only *.svg files directly inside a folder are read.
function iconFiles(lookFile: string, look: Look): { name: string; bytes: Uint8Array }[] {
  const out: { name: string; bytes: Uint8Array }[] = [];
  for (const d of localIconDirs(look)) {
    const dir = lookFolder(lookFile, d);
    if (!dir) { look.issues.push({ line: 0, level: 'warn', msg: `icon folder not used: ${d} (icondir must be a folder inside the folder that holds the look file)` }); continue; }
    for (const full of plainFiles(dir, /\.svg$/i, MAX_ICON_BYTES, MAX_ICON_FILES - out.length)) out.push({ name: full.slice(dir.length + 1), bytes: new Uint8Array(readFileSync(full)) });
  }
  return out;
}
// ---- icon and font files a look names by web address --------------------------------------------------
// The command line fetches them before drawing (fetchWebAssets) and keeps a copy on disk, so a diagram draws the
// same offline once it has been drawn online. Nothing is ever sent but the request for the file itself.
const webCache = new Map<string, WebIcons>(); // look file -> its web icons
const webFonts = new Map<string, string[]>(); // look file -> font files fetched for it
const webLists = new Map<string, string[]>(); // look file -> the icon names its web sets have
// how many of a look's icons the preview sheet and its fetch go to
export const PREVIEW_ICONS = 200;
export function webCacheDir(): string {
  const base = process.env.XDG_CACHE_HOME || (process.platform === 'win32' ? process.env.LOCALAPPDATA : undefined) || join(homedir(), '.cache');
  return join(base, 'fastdraw', 'web');
}
// a Fetch that answers from the disk copy first; offline, a file never fetched counts as unreachable
function diskFetch(offline: boolean): Fetch {
  return async (url, maxBytes) => {
    const path = cachePath(url);
    if (existsSync(path)) return new Uint8Array(readFileSync(path));
    if (offline) throw new Error('offline');
    const bytes = await webFetch(url, maxBytes);
    if (bytes) { mkdirSync(dirname(path), { recursive: true }); writeFileSync(path, bytes); }
    return bytes;
  };
}
// the copy of a fetched file: named by its address, keeping the extension the PNG renderer goes by
const cachePath = (url: string) => join(webCacheDir(), createHash('sha256').update(url).digest('hex').slice(0, 32) + (/\.(ttf|otf|svg|look)(?=\?|$)/i.exec(url)?.[0].toLowerCase() ?? ''));

// A look a diagram names by web address (look "https://.../engraved.look") is read from its copy in the cache
// folder, which fetchWebAssets fills. Online, it is fetched again on every run, since the file at an address such
// as a branch on GitHub changes; offline, or when the address cannot be reached, the copy is used.
async function fetchLookToCache(url: string, offline: boolean): Promise<string | undefined> {
  const path = cachePath(url), had = existsSync(path);
  if (offline) return had ? undefined : `${url}: not fetched (--offline) and not fetched before`;
  try {
    const text = await fetchWebLook(url);
    if (text === null) return `there is no look file at ${url}`;
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, text);
    return undefined;
  } catch (e) {
    return had ? `${hostOf(url)} could not be reached, so the copy of ${url} fetched before is used` : `the look at ${url} could not be fetched: ${(e as Error).message}`;
  }
}
/** The copy in the cache folder of a look named by its web address (filled by fetchWebAssets). */
export const webLookFile = (url: string): string => cachePath(url);
/** Where the look a diagram at `file` names by `p` is read from: the cached copy of a web look, or a path from the diagram's folder. */
const lookFileFor = (file: string, p: string): string => (isWebLook(p) ? cachePath(p) : resolve(dirname(file), p));

// Fetch what the diagrams' looks name by web address: the icons each diagram uses, and the TTF and OTF files of
// the look's fonts (the PNG renderer reads only those). Returns a note per host that could not be reached.
// `files` are diagrams, or .look files (preview-look, sizes, icons), for which the icons the look names one by one
// are fetched.
// `looks` are web looks named outside the diagrams (render --look https://...).
export async function fetchWebAssets(files: string[], offline = false, looks: string[] = []): Promise<string[]> {
  const get = diskFetch(offline), notes = new Set<string>();
  const webLooks = new Set(looks.filter(isWebLook));
  // a look named in place of the diagrams' own (render --look x.look): its fonts and icons are what will be drawn
  const over = looks.find((l) => isWebLook(l) || /\.look$/i.test(l));
  const overPath = over && !isWebLook(over) ? resolve(over) : over;
  for (const file of files) {
    if (/\.look$/i.test(file) || over) continue;
    try { const p = lookPath(readFileSync(file, 'utf8')); if (p && isWebLook(p)) webLooks.add(p); } catch { /* unreadable: loadScene says so */ }
  }
  for (const url of webLooks) { const n = await fetchLookToCache(url, offline); if (n) notes.add(n); }
  const wanted = new Map<string, { look: Look; names: Set<string> }>();
  for (const file of files) {
    if (/\.look$/i.test(file)) {
      let text: string;
      try { text = readFileSync(file, 'utf8'); } catch { continue; }
      const look = parseLook(text, file);
      if (!hasWebIcons(look) && !look.fontUrls.size) continue;
      // what the look's sets have, for the preview, sizes and icons; the preview draws the first ones
      const listed = await listWebIcons(look, get);
      webLists.set(resolve(file), listed);
      wanted.set(resolve(file), { look, names: new Set([...look.iconUrls.keys(), ...listed].slice(0, PREVIEW_ICONS)) });
      continue;
    }
    let src: string;
    try { src = readFileSync(file, 'utf8'); } catch { continue; }
    const p = overPath ?? lookPath(src), r = readLook(file, p);
    if (r.text === null) continue;
    const lookFile = lookFileFor(file, p!), look = parseLook(r.text, p);
    if (!hasWebIcons(look) && !look.fontUrls.size) continue;
    const w = wanted.get(lookFile) ?? { look, names: new Set<string>() };
    for (const m of src.matchAll(/\bicon="?([\w-]+)/g)) w.names.add(m[1]!);
    // and those the look's styles set themselves (a group's tab, the icon a style gives every box of it)
    for (const st of look.styles.values()) if (st.props.icon && st.props.icon !== 'none') w.names.add(st.props.icon);
    wanted.set(lookFile, w);
  }
  for (const [lookFile, { look, names }] of wanted) {
    if (hasWebIcons(look)) {
      const got = await fetchWebIcons(look, names, get);
      webCache.set(lookFile, got);
      for (const h of got.unreachable) notes.add(offline ? `${h}: not fetched (--offline) and not fetched before, so the closest built-in icons are drawn instead` : `${h} could not be reached, so the closest built-in icons are drawn instead`);
    }
    const fonts: string[] = [];
    for (const f of webFaces(look)) {
      if (!/\.(ttf|otf)(\?|$)/i.test(f.url)) continue;
      try { if (await get(f.url, MAX_FONT_BYTES)) fonts.push(cachePath(f.url)); } catch { notes.add(`${hostOf(f.url)}: the font ${f.family} could not be fetched, so text is drawn in a fallback font`); }
    }
    webFonts.set(lookFile, fonts);
  }
  return [...notes];
}

// Icons the look names by web address come from the cache `fetchWebAssets` filled; without it they are not
// read, and the built-in icon closest to each is drawn instead.
const withIcons = (lookFile: string, look: Look): Look => {
  if (!look.iconDirs.length && !look.iconUrls.size) return look;
  const web = webCache.get(resolve(lookFile)), listed = webLists.get(resolve(lookFile));
  const out = withIconImages(look, iconFiles(lookFile, look), web?.uris ?? {}, web ? web.done : !hasWebIcons(look));
  return listed ? { ...out, listedIcons: listed } : out;
};

export function loadLook(path: string): Look {
  try { return withIcons(path, parseLook(readFileSync(path, 'utf8'), path)); }
  catch {
    const look = emptyLook();
    look.issues.push({ line: 0, level: 'error', msg: `look file not found: ${path}` });
    return look;
  }
}

const isFont = (f: string) => /\.(ttf|otf)$/i.test(f);
const listFonts = (dir: string) => (existsSync(dir) ? readdirSync(dir).filter(isFont).map((f) => resolve(dir, f)) : []);
export const bundledFontDir = resolve(dirname(fileURLToPath(import.meta.url)), '..', 'fonts');
export const bundledFonts = () => listFonts(bundledFontDir);

// The given font files as copies that have their ligatures turned off, so the PNG shows `--`, `->` and `>=`
// as typed, as the SVG does with font-variant-ligatures: none. resvg only takes font paths, so the copies go
// to a private temporary folder. Each file is patched once per process and the copy reused for every image
// drawn after it; the folder is removed when the process exits. A file with nothing to turn off is used as is.
const patched = new Map<string, string>();
let patchDir: string | undefined;
export function withoutLigatureFonts(files: string[]): string[] {
  return files.map((f) => {
    const key = resolve(f);
    let out = patched.get(key);
    if (out === undefined) {
      const copy = withoutLigatures(new Uint8Array(readFileSync(f)));
      out = f;
      if (copy) {
        if (!patchDir) {
          const dir = mkdtempSync(join(tmpdir(), 'fastdraw-fonts-'));
          patchDir = dir;
          process.on('exit', () => rmSync(dir, { recursive: true, force: true }));
          // Ctrl-C and kill end the process without 'exit'; turn them into an exit so the folder still goes
          for (const sig of ['SIGINT', 'SIGTERM'] as const) process.once(sig, () => process.exit(sig === 'SIGINT' ? 130 : 143));
        }
        out = join(patchDir, `${patched.size}-${basename(f)}`);
        writeFileSync(out, copy);
      }
      patched.set(key, out);
    }
    return out;
  });
}

// The font files a look brings with its `fontdir` lines, and a note for every family the look
// names that neither those folders nor the bundled fonts provide.
export function lookFonts(lookFile: string | undefined, look: Look): { files: string[]; missing: string[] } {
  const files = lookFile ? look.fontDirs.flatMap((d) => { const dir = lookFolder(lookFile, d); return dir ? plainFiles(dir, /\.(ttf|otf)$/i, 20_000_000, 200) : []; }) : [];
  if (lookFile) files.push(...(webFonts.get(resolve(lookFile)) ?? []).filter((f) => existsSync(f)));
  const have = new Set<string>();
  for (const f of [...bundledFonts(), ...files]) { const m = fontMeta(new Uint8Array(readFileSync(f))); if (m) have.add(m.family.toLowerCase()); }
  const generic = new Set(['sans-serif', 'serif', 'monospace', 'helvetica', 'system-ui']);
  const missing = [...new Set(look.fonts.values())].filter((fam) => !have.has(fam.toLowerCase()) && !generic.has(fam.toLowerCase()));
  return { files, missing };
}

// A diagram file is untrusted input, and its look path is read from disk and embedded in exports.
// Only files named *.look are ever read, so a diagram cannot pull in some other file.
function readLook(file: string, p: string | undefined): { text: string | null; refused: boolean } {
  if (!p) return { text: null, refused: false };
  if (isWebLook(p)) { try { return { text: readFileSync(cachePath(p), 'utf8'), refused: false }; } catch { return { text: null, refused: false }; } }
  if (!p.toLowerCase().endsWith('.look')) return { text: null, refused: true };
  try { return { text: readFileSync(resolve(dirname(file), p), 'utf8'), refused: false }; }
  catch { return { text: null, refused: false }; }
}

// srcIn: the diagram's text when it is not the file's as it is on disk (drawn with another look)
export function loadScene(file: string, srcIn?: string): Scene {
  let src = srcIn ?? '';
  try { if (srcIn === undefined) src = readFileSync(file, 'utf8'); }
  catch {
    const sc = buildScene('', null, file);
    sc.issues.unshift({ line: 0, level: 'error', msg: `cannot read ${file}` });
    return sc;
  }
  const p = lookPath(src);
  const r = readLook(file, p);
  const sc = buildScene(src, r.text === null ? null : withIcons(lookFileFor(file, p!), parseLook(r.text, p)), file);
  const fonts = lookFonts(r.text === null ? undefined : lookFileFor(file, p!), sc.look);
  sc.fontFiles = fonts.files;
  for (const fam of fonts.missing) {
    const at = sc.look.fontUrls.get(fam);
    sc.issues.push({ line: 1, level: 'warn', msg: at
      ? `the look names the font "${fam}" at ${at}, but no TTF or OTF file of it was fetched from there, so text will be drawn in a fallback font`
      : `the look names the font "${fam}", but no TTF or OTF file for it was found, so text will be drawn in a fallback font; put its files in a folder next to the look and add  fontdir "./fonts"  to the look` });
  }
  if (r.refused) for (const i of sc.issues) if (i.msg.startsWith('look file not found')) i.msg = `the look path must end in .look; "${p}" was not read`;
  return sc;
}

// The diagram and look texts as they are on disk, for embedding in exports. A look that does
// not parse cleanly is left out.
export function readSources(file: string, sc?: Scene, src?: string): { diagram: string; look: string | null; icons?: Record<string, string> } {
  const diagram = src ?? readFileSync(file, 'utf8');
  const p = lookPath(diagram);
  const { text } = readLook(file, p);
  const clean = text !== null && parseLook(text, p).issues.every((i) => i.level !== 'error');
  const icons = sc ? usedIconImages(sc.look, sc.shapes.map((s) => s.p.icon).filter(Boolean)) : {};
  return { diagram, look: clean ? text : null, ...(Object.keys(icons).length ? { icons } : {}) };
}

// The look file a diagram points to, if it names one that may be read.
export function lookFileOf(diagramFile: string): string | undefined {
  try {
    const p = lookPath(readFileSync(diagramFile, 'utf8'));
    return p && isWebLook(p) ? cachePath(p) : p && p.toLowerCase().endsWith('.look') ? resolve(dirname(diagramFile), p) : undefined;
  } catch { return undefined; }
}

// A look named on the command line, in a diagram or in a look's `dark` line: one that ships with
// FastDraw by its name, a .look file by its full path, or a look on the web by its address (read from the copy
// fetchWebAssets keeps in `file`). No look at all is the built-in one.
export type LookRef = { name: string } | { file: string } | { url: string; file: string };

// --look <name|path|address>: a bundled look's name, a path to a .look file from the current folder, or the
// https address of one.
export function lookArg(v: string): LookRef | string {
  if (isBundledLook(v)) return { name: v };
  if (isWebLook(v)) return { url: v, file: cachePath(v) };
  if (!/\.look$/i.test(v)) return `no look named ${v}; named looks: ${BUNDLED_LOOK_NAMES.join(', ')}, or give a path to a .look file or its https address`;
  return existsSync(v) ? { file: resolve(v) } : `look file not found: ${v}`;
}

// The look a diagram's text names, with a path read from the diagram's folder. undefined: the built-in look.
export function lookOfDiagram(file: string, src: string): LookRef | undefined {
  const p = lookPath(src);
  if (p === undefined) return undefined;
  return isBundledLook(p) ? { name: p } : isWebLook(p) ? { url: p, file: cachePath(p) } : { file: resolve(dirname(file), p) };
}

// The files on disk the editor reads for one diagram: the diagram, the .look file it names by path and that
// look's dark look when it is a file too, and the font and SVG icon files in those looks' fontdir and icondir
// folders, found the way drawing finds them. Bundled looks and web addresses need nothing from disk.
// within: a folder to stay in; a look outside it (with links resolved) is not read at all. Only plain files
// are read, so a named pipe or device cannot stall the caller.
export function diagramFiles(file: string, within?: string): string[] {
  const full = resolve(file);
  const out = [full];
  const readable = (f: string) => {
    try {
      if (!statSync(f).isFile()) return false;
      if (!within) return true;
      const real = realpathSync(f), w = realpathSync(within);
      return real.startsWith(w + sep);
    } catch { return false; }
  };
  let src = '';
  if (!readable(full)) return out;
  try { src = readFileSync(full, 'utf8'); } catch { return out; }
  const looks: string[] = [];
  const p = lookPath(src);
  if (p && !isWebLook(p) && !isBundledLook(p) && /\.look$/i.test(p)) looks.push(resolve(dirname(full), p));
  for (let i = 0; i < looks.length && i < 2; i++) {
    const lookFile = looks[i];
    let look: Look;
    if (!readable(lookFile)) continue;
    try { look = parseLook(readFileSync(lookFile, 'utf8'), lookFile); } catch { continue; }
    out.push(lookFile);
    for (const d of look.fontDirs) { const dir = lookFolder(lookFile, d); if (dir) out.push(...plainFiles(dir, /\.(ttf|otf)$/i, 20_000_000, 200)); }
    let icons = 0;
    for (const d of localIconDirs(look)) {
      const dir = lookFolder(lookFile, d);
      if (dir) { const f = plainFiles(dir, /\.svg$/i, MAX_ICON_BYTES, MAX_ICON_FILES - icons); icons += f.length; out.push(...f); }
    }
    if (look.dark && /\.look$/i.test(look.dark) && !isWebLook(look.dark)) looks.push(resolve(dirname(lookFile), look.dark));
  }
  return out;
}

// The diagrams a diagram's boxes open (opens=), and the ones those open, by their full path, each once and without
// the diagram itself. A file is untrusted, so only files inside `within` (with links resolved) and inside its own
// project count: the git repository it is in, or without one its own folder. A diagram downloaded and opened from the
// home folder cannot reach another project's. A path through a hidden part is not followed; one through a
// link on disk is, though the server never lends it (docs/BACKLOG.md). At most MAX_LINKED, and none over
// MAX_DIAGRAM: each is read here, and again by the editor.
const MAX_LINKED = 200;
export const MAX_DIAGRAM = 2 * 1024 * 1024; // also the largest file the server writes
export function linkedDiagrams(file: string, within: string): string[] {
  const real = (p: string) => { try { return realpathSync(p); } catch { return null; } };
  const outer = real(within), first = resolve(file), found = new Set([first]), own = real(dirname(first));
  if (outer === null || own === null || (own !== outer && !own.startsWith(outer.endsWith(sep) ? outer : outer + sep))) return [];
  let root = own;
  while (root !== outer && !existsSync(join(root, '.git'))) root = dirname(root);
  if (!existsSync(join(root, '.git'))) root = own;
  for (const f of found) {
    // from the text alone: which shapes there are depends on the look, which may not be readable. So opens= counts on
    // any statement, also one it does nothing on (a text): the file names that diagram either way
    let links: string[];
    try { links = parseStatements(readFileSync(f, 'utf8')).flatMap((s) => s.toks.filter((t) => t.t === 'prop' && t.k === 'opens' && isDiagramPath(t.v)).map((t) => t.v)); } catch { continue; }
    for (const to of links) {
      const full = resolve(dirname(f), to), at = real(full);
      if (relative(own, full).split(sep).some((p) => p.startsWith('.') && p !== '..')) continue;
      if (!at || found.size > MAX_LINKED || !at.startsWith(root.endsWith(sep) ? root : root + sep)) continue;
      try { const st = statSync(at); if (st.isFile() && st.size <= MAX_DIAGRAM) found.add(full); } catch { /* gone since */ }
    }
  }
  found.delete(first);
  return [...found];
}

// Boxes whose diagram (opens=) is not there: check looks at one scene and cannot see the disk.
export function missingLinks(file: string, sc: Scene): Issue[] {
  return sc.shapes.flatMap((s): Issue[] => {
    const to = opensOf(s);
    return to && !existsSync(resolve(dirname(file), to)) ? [{ line: s.line, level: 'warn', msg: `opens="${to}" on ${s.id}: there is no such file` }] : [];
  });
}

// The folder to lend the editor for a diagram, and the diagram's path in it: the diagram's own folder, or
// the nearest one above it that also holds the look file the diagram names by path (look "../../looks/
// team.look") and the diagrams its boxes open, so the editor can read them. It is never widened past `bound` (the workspace, or the
// folder the command runs in), and not at all when the diagram or its look is outside `bound`.
export function openRoot(file: string, src: string, bound?: string): { root: string; open: string } {
  // real paths, so a linked folder is judged by where it leads, not by its name inside `bound`
  const real = (p: string) => { try { return realpathSync(p); } catch { return resolve(p); } };
  const full = real(file);
  bound = bound === undefined ? undefined : real(bound);
  let root = dirname(full);
  const holds = (dir: string, p: string) => p === dir || p.startsWith(dir.endsWith(sep) ? dir : dir + sep);
  const ref = lookOfDiagram(full, src);
  if (bound && ref && 'file' in ref && !('url' in ref)) {
    const b = bound, lookDir = dirname(real(ref.file));
    if (holds(b, root) && holds(b, lookDir)) while (!holds(root, lookDir)) root = dirname(root);
  }
  if (bound && holds(bound, root)) for (const f of linkedDiagrams(full, bound)) while (!holds(root, dirname(real(f)))) root = dirname(root);
  return { root, open: relative(root, full).split(sep).join('/') };
}

// How a diagram at `file` names the look: a bare name, or a path from the diagram's folder.
export function lookRefText(ref: LookRef, file: string): string {
  if ('name' in ref) return ref.name;
  if ('url' in ref) return ref.url;
  const rel = relative(dirname(resolve(file)), ref.file).split(sep).join('/');
  return rel.startsWith('.') || isAbsolute(rel) ? rel : './' + rel;
}

// The look that draws the dark image for a look: what its `dark` line names (relative to the look's
// own file). The built-in look's is Night. A string is the reason there is none.
export function darkLookOf(ref: LookRef | undefined): LookRef | string {
  const how = 'add a line to the look naming its dark version, like  dark night  or  dark "./team-night.look"';
  let look = defaultLook(), name = 'the built-in look', from: string | undefined;
  if (ref && 'name' in ref) { look = bundledLook(ref.name)!; name = `the ${ref.name} look`; }
  else if (ref) {
    if (!/\.look$/i.test(ref.file)) return `the look path must end in .look; ${ref.file} was not read`;
    if (!existsSync(ref.file)) return 'url' in ref ? `the look at ${ref.url} could not be fetched` : `look file not found: ${ref.file}`;
    look = parseLook(readFileSync(ref.file, 'utf8'), ref.file); name = 'url' in ref ? ref.url : basename(ref.file); from = 'url' in ref ? undefined : ref.file;
  }
  const d = look.dark;
  if (!d) return ref && 'name' in ref
    ? `${name} has no dark version; draw the dark image with --look and a dark look instead`
    : `${name} has no dark version: ${how}`;
  if (isBundledLook(d)) return { name: d };
  if (!from) return `${name} names a dark look by path (${d}), which only a look file on this computer can do`;
  const file = resolve(dirname(from), d);
  return existsSync(file) ? { file } : `the dark look of ${name} was not found: ${d}`;
}
