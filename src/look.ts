import { parseStatements } from './parse.ts';
import { DEFAULT_LOOK } from './defaultLook.ts';
import { ICONS } from './icons.ts';
import { BUNDLED_LOOKS } from './bundledLooks.ts';

export type Kind = 'shape' | 'line' | 'text';
export type Props = Record<string, string>;
export type Style = { name: string; kind: Kind; props: Props };
export type Issue = { line: number; level: 'error' | 'warn' | 'hint'; msg: string; file?: string };
export type Look = {
  colors: Map<string, string>;
  fonts: Map<string, string>;
  fontDirs: string[]; // folders of TTF/OTF files, relative to the look file
  canvas: Props;
  styles: Map<string, Style>;
  icons: Map<string, string[]>; // name -> SVG path data, drawn as outlines in a 24x24 box
  iconDirs: string[]; // folders of SVG icon files, relative to the look file, or https:// addresses (see webassets.ts)
  iconUrls: Map<string, string>; // name -> https:// address of one SVG file (icon name "https://...")
  // icons builtin=hidden: the built-in icons stay drawable but are not offered (icon picker, preview, sizes, icons)
  hideBuiltIns: boolean;
  iconSetNames: Map<string, string[]>; // icondir address -> the icon names it has, as the look lists them (names="...")
  // the icon names the look's web sets have, from their file listings and names=; filled in by whoever fetched them
  listedIcons?: string[];
  fontUrls: Map<string, string>; // family -> https:// address of its files, with {weight} and {style} (font sans "Inter" "https://...")
  images: Map<string, string>; // name -> data URI of an icon file, filled in by whoever can read the folders
  // true once the icon folders themselves were read; until then an icon missing from images may just not have
  // come along (a shared link, a page that cannot reach the folder) and a built-in one is drawn in its place
  iconFolderRead: boolean;
  guidance: string[];
  dark?: string; // the look that draws the same diagrams on a dark page: a bundled look's name, or a .look path relative to this look's file
  issues: Issue[];
};

const BUILTIN: Style[] = [
  { name: 'rect', kind: 'shape', props: { shape: 'rect', fill: 'none', stroke: 'ink', sw: '1' } },
  { name: 'ellipse', kind: 'shape', props: { shape: 'ellipse', fill: 'none', stroke: 'ink', sw: '1' } },
  { name: 'diamond', kind: 'shape', props: { shape: 'diamond', fill: 'none', stroke: 'ink', sw: '1' } },
  { name: 'polygon', kind: 'shape', props: { shape: 'polygon', fill: 'none', stroke: 'ink', sw: '1', size: 'automatic', use: 'any outline from exact corners: polygon at x,y points=60,0;120,100;0,100 (measured from at). open=1 leaves it unclosed, smooth=1 rounds it' } },
  { name: 'freehand', kind: 'shape', props: { shape: 'polygon', open: '1', smooth: '1', fill: 'none', stroke: 'ink', sw: '2', cap: 'round', overlap: 'ok', mask: '0', size: 'automatic', use: 'a stroke drawn by hand in the editor: freehand at x,y points=0,12;18,2;40,9 (measured from at), a smooth open line through the points. Not for diagrams written as text: use lines, arrows and polygons there' } },
  { name: 'arc', kind: 'shape', props: { shape: 'arc', fill: 'none', stroke: 'ink', sw: '1', use: 'a slice of a circle: arc at x,y WxH from=0 to=90 (degrees clockwise from the top). inner=0.6 makes it a ring segment, open=1 draws only the curved edge' } },
  { name: 'icon', kind: 'shape', props: { shape: 'icon', mask: '0', size: '24x24', use: 'an icon on its own, with no box: icon at x,y icon=database. fill=, stroke= and sw= style the icon itself; its text is a caption underneath (give WxH for another size)' } },
  { name: 'text', kind: 'text', props: { font: 'sans', size: '12', color: 'ink' } },
  { name: 'arrow', kind: 'line', props: { stroke: 'muted', sw: '1.2', head: 'arrow', route: 'ortho', radius: '8' } },
  { name: 'line', kind: 'line', props: { stroke: 'muted', sw: '1', head: 'none', route: 'straight' } },
  { name: 'relation', kind: 'line', props: { stroke: 'ink', sw: '1.2', head: 'none', route: 'ortho', radius: '6', use: 'a relationship between two tables or classes; write it with -- and choose the ends with head= and tail=' } },
  {
    name: 'table', kind: 'shape',
    props: {
      shape: 'table', fill: 'paper', stroke: 'ink', sw: '1', size: 'automatic',
      use: 'a box with a header and rows; add a line per row: | id "cell" "cell". An arrow can end on a row: other -> table.id',
    },
  },
  {
    name: 'chart', kind: 'shape',
    props: {
      shape: 'chart', fill: 'none', stroke: 'ink/0.5', sw: '1', mask: '0',
      use: 'axes with your numbers drawn for you: chart at x,y WxH x="Q1,Q2,Q3" y=0..100, then a line per series: | bars "Revenue" 42 61 75',
    },
  },
  {
    name: 'legend', kind: 'shape',
    props: {
      shape: 'legend', fill: 'none', stroke: 'none', mask: '0', rule: 'ink/0.12', title: 'Legend', size: 'automatic',
      use: 'a whole legend in one statement: legend at x,y focal="what it means" primary="what it means" ...',
      'title.font': 'mono', 'title.size': '8', 'title.color': 'muted', 'title.spacing': '0.18', 'title.caps': '1',
      'item.font': 'sans', 'item.size': '8.5', 'item.color': 'muted',
    },
  },
];

export function emptyLook(): Look {
  const look: Look = {
    colors: new Map([['ink', '#222222'], ['muted', '#666666'], ['paper', '#ffffff'], ['card', '#ffffff']]),
    fonts: new Map([['sans', 'Helvetica'], ['mono', 'monospace'], ['serif', 'serif']]),
    fontDirs: [],
    canvas: {},
    styles: new Map(),
    icons: new Map(Object.entries(ICONS)),
    iconDirs: [],
    iconUrls: new Map(),
    hideBuiltIns: false,
    iconSetNames: new Map(),
    fontUrls: new Map(),
    images: new Map(),
    iconFolderRead: false,
    guidance: [],
    issues: [],
  };
  for (const s of BUILTIN) look.styles.set(s.name, { ...s, props: { ...s.props } });
  return look;
}

// An address a look may fetch an icon or font file from: https only, no control characters, and nothing that
// could break out of the quotes it is written into.
export const isWebUrl = (s: string): boolean => /^https:\/\/[^\s\x00-\x1f\x7f"'<>\\`]+$/i.test(s) && s.length <= 500;
const hasScheme = (s: string) => /^[a-z][a-z0-9+.-]*:/i.test(s);

export function parseLook(src: string, path = 'look'): Look {
  const look = emptyLook();
  for (const st of parseStatements(src)) {
    const [head, ...rest] = st.toks;
    const err = (msg: string) => look.issues.push({ line: st.line, level: 'error', msg, file: path });
    if (head.t !== 'word') { err('a look statement must start with canvas, color, font, fontdir, style, icon, icons, icondir, guidance or dark'); continue; }
    if (head.v === 'dark') {
      // dark night | dark "./team-night.look": the look `fastdraw render --dark` uses for the dark image
      const v = rest[0]?.v;
      if (!v || rest.length > 1 || !(Object.hasOwn(BUNDLED_LOOKS, v) || /\.look$/i.test(v))) err(`dark needs one look: the name of a look that ships with FastDraw or a path to a .look file, e.g. dark night or dark "./team-night.look" (named looks: ${Object.keys(BUNDLED_LOOKS).join(', ')})`);
      else look.dark = v;
      continue;
    }
    if (head.v === 'icondir') {
      if (!rest[0]) err('icondir needs a folder of SVG files, e.g. icondir "./icons"');
      else if (hasScheme(rest[0].v) && !isWebUrl(rest[0].v)) err(`icondir takes a folder next to the look or an https:// address, e.g. icondir "https://cdn.jsdelivr.net/npm/simple-icons@16.38.0/icons/{name}.svg"; "${rest[0].v}" is neither`);
      else {
        look.iconDirs.push(rest[0].v);
        // names="pod deploy svc": the icons a set on the web has, for a host whose files cannot be listed
        const names = rest.slice(1).find((t) => t.t === 'prop' && t.k === 'names')?.v;
        if (names !== undefined) {
          const list = names.split(/\s+/).filter(Boolean);
          if (!isWebUrl(rest[0].v)) err(`names= lists the icons of an icondir address; a folder's icons are its files ("${rest[0].v}")`);
          else if (!list.length || list.some((n) => !/^[a-z0-9-]{1,80}$/.test(n)) || list.length > 3000) err('icondir names= lists icon names in small letters separated by spaces, e.g. names="pod deploy svc"');
          else look.iconSetNames.set(rest[0].v, list);
        }
      }
      continue;
    }
    if (head.v === 'icon') {
      // icon name "path data" ["more path data" ...]: outlines in a 24x24 box
      const name = rest[0]?.t === 'word' ? rest[0].v : undefined, paths = rest.slice(1).filter((t) => t.t === 'str').map((t) => t.v);
      if (!name || !/^[a-z][a-z0-9-]*$/.test(name)) err('icon needs a name in small letters, e.g. icon queue "M4 6h16 M4 12h16 M4 18h16"');
      else if (paths.length === 1 && hasScheme(paths[0]!)) {
        // icon name "https://.../file.svg": one icon file on the web
        if (isWebUrl(paths[0]!)) look.iconUrls.set(name, paths[0]!);
        else err(`icon ${name} takes the https:// address of an SVG file, e.g. icon ${name} "https://cdn.jsdelivr.net/npm/aws-icons@3.3.0/icons/architecture-service/AWSLambda.svg"`);
      } else if (!paths.length || paths.some((d) => !/^[MmLlHhVvCcSsQqTtAaZz0-9eE\s,.+-]+$/.test(d) || d.length > 4000) || paths.length > 12) err(`icon ${name} needs its outline as SVG path data in quotes, drawn in a 24x24 box, e.g. "M4 6h16 M4 12h16"`);
      else look.icons.set(name, paths);
      continue;
    }
    if (head.v === 'icons') {
      // icons builtin=hidden: a vendor look offers only its own icons; diagrams that use a built-in one still draw
      const v = rest.length === 1 && rest[0]!.t === 'prop' && rest[0]!.k === 'builtin' ? rest[0]!.v : undefined;
      if (v === 'hidden' || v === 'shown') look.hideBuiltIns = v === 'hidden';
      else err('icons takes builtin=hidden (the built-in icons are not offered in the icon picker, the preview or the icon lists; diagrams that use one still draw) or builtin=shown');
      continue;
    }
    if (head.v === 'fontdir') {
      if (!rest[0]) err('fontdir needs a folder, e.g. fontdir "./fonts"'); else look.fontDirs.push(rest[0].v);
      continue;
    }
    if (head.v === 'canvas') {
      for (const t of rest) if (t.t === 'prop') look.canvas[t.k!] = t.v;
    } else if (head.v === 'color' || head.v === 'font') {
      if (rest.length < 2) { err(`${head.v} needs a name and a value`); continue; }
      (head.v === 'color' ? look.colors : look.fonts).set(rest[0].v, rest[1].v);
      // font sans "Inter" "https://.../latin-{weight}-{style}.ttf": where the family's files are on the web
      const at = head.v === 'font' ? rest[2]?.v : undefined;
      if (at !== undefined) {
        if (isWebUrl(at)) look.fontUrls.set(rest[1].v, at);
        else err(`font ${rest[0].v} "${rest[1].v}" takes the https:// address of its files as the third value, with {weight} and {style} where they differ, e.g. "https://cdn.jsdelivr.net/fontsource/fonts/inter@5.3.0/latin-{weight}-{style}.ttf"`);
      }
    } else if (head.v === 'guidance') {
      for (const t of rest) if (t.t === 'str') look.guidance.push(t.v);
    } else if (head.v === 'style') {
      const name = rest[0]?.v;
      if (!name) { err('style needs a name'); continue; }
      let kind: Kind | undefined;
      let props: Props = {};
      for (let i = 1; i < rest.length; i++) {
        const t = rest[i];
        if (t.t === 'prop') { props[t.k!] = t.v; continue; }
        if (t.v === 'extends') {
          const base = look.styles.get(rest[++i]?.v);
          if (!base) { err(`style "${name}" extends an unknown style "${rest[i]?.v}" (define the base first)`); continue; }
          kind = kind ?? base.kind;
          props = { ...base.props, ...props };
        } else if (t.v === 'line' || t.v === 'text' || t.v === 'shape') kind = t.v;
        else err(`unexpected word "${t.v}" in style "${name}"`);
      }
      look.styles.set(name, { name, kind: kind ?? 'shape', props });
    } else err(`unknown look statement "${head.v}"`);
  }
  return look;
}

function hexToRgb(hex: string): [number, number, number] | null {
  let h = hex.slice(1);
  if (h.length === 3) h = h.split('').map((c) => c + c).join('');
  if (!/^[0-9a-fA-F]{6}$/.test(h)) return null;
  return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
}

type RGB = [number, number, number];
type Lab = [number, number, number];
const lin = (v: number) => { v /= 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
const unlin = (v: number) => 255 * (v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055);
function toOklab(c: RGB): Lab {
  const [r, g, b] = c.map(lin);
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s];
}
// sRGB from OKLab, unclamped: a channel outside 0..255 means the colour is out of gamut
function fromOklab([L, A, B]: Lab): RGB {
  const l = (L + 0.3963377774 * A + 0.2158037573 * B) ** 3, m = (L - 0.1055613458 * A - 0.0638541728 * B) ** 3, s = (L - 0.0894841775 * A - 1.291485548 * B) ** 3;
  return [unlin(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s), unlin(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s), unlin(-0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s)];
}
const inGamut = (c: RGB) => c.every((v) => v >= -0.5 && v <= 255.5);

// Whether a look mixes colour/alpha tints so they keep their hue. canvas tint=hue or tint=alpha says so; without
// it, a dark page keeps the hue and a light page uses a plain alpha blend. On a dark page a plain blend of a warm
// colour over a cool one cancels out: amber/0.1 over navy is a flat grey.
export function tintKeepsHue(look: Look): boolean {
  if (look.canvas.tint === 'hue') return true;
  if (look.canvas.tint === 'alpha') return false;
  const paper = resolveBase(look, look.canvas.paper ?? 'paper');
  const rgb = paper.startsWith('#') ? hexToRgb(paper) : null;
  return !!rgb && toOklab(rgb)[0] < 0.5;
}

function resolveBase(look: Look, v: string): string {
  const base = look.colors.get(v) ?? v;
  return look.colors.get(base) ?? base;
}

// The tint `rgb` at `alpha` laid over `over`, mixed in OKLCH so it keeps the tint's hue: lightness moves from the
// backdrop's towards the tint's, chroma is the tint's share, the hue is the tint's. Written back as rgba whose plain alpha blend over
// `over` gives exactly that colour, so it stays see-through like any other tint. Grey tints are left as they are.
function hueTint(rgb: RGB, alpha: number, over: RGB): string | null {
  const t = toOklab(rgb), b = toOklab(over);
  const ct = Math.hypot(t[1], t[2]), cb = Math.hypot(b[1], b[2]);
  if (ct < 0.05 || alpha <= 0 || alpha >= 1) return null;
  // Colour is seen less the darker it is, so on a dark backdrop the tint's share of chroma is raised (up to 3x on
  // a page as dark as Night's) to read as strongly as the same tint does on a light page; otherwise rose and amber
  // at 0.1 are both the same brown. Lightness moves half as much again, which gives cyans and greens (narrow in
  // gamut when dark) room for that chroma and leaves text on the tint as readable. A light backdrop is unchanged.
  const dark = Math.min(1, Math.max(0, (0.5 - b[0]) / 0.25)), boost = 1 + 2 * dark;
  const L = b[0] + (t[0] - b[0]) * alpha * (1 + 0.5 * dark), h = Math.atan2(t[2], t[1]);
  // the backdrop's own colour counts only as far as it leans the tint's way, so a warm tint on a navy page is as
  // strong as it would be on a grey one, and an indigo tint on navy comes out as a plain blend would
  const lean = cb ? Math.max(0, (b[1] * t[1] + b[2] * t[2]) / (cb * ct)) : 0;
  // never more chroma than the tint colour itself has
  let C = Math.min(ct, ct * alpha * boost + cb * lean * (1 - alpha)), target = fromOklab([L, C * Math.cos(h), C * Math.sin(h)]);
  while (!inGamut(target) && C > 0.001) { C *= 0.95; target = fromOklab([L, C * Math.cos(h), C * Math.sin(h)]); }
  target = target.map((v) => Math.min(255, Math.max(0, v))) as RGB;
  // the least opacity at or above the author's whose colour, blended over the backdrop, can reach the target
  let a = alpha;
  for (let i = 0; i < 3; i++) {
    const d = target[i] - over[i];
    if (d > 0) a = Math.max(a, d / (255 - over[i] || 1));
    if (d < 0) a = Math.max(a, -d / (over[i] || 1));
  }
  a = Math.min(1, Math.ceil(a * 1000) / 1000);
  const c = target.map((v, i) => Math.round(Math.min(255, Math.max(0, over[i] + (v - over[i]) / a))));
  return `rgba(${c[0]},${c[1]},${c[2]},${a})`;
}

// Accepts: none, #hex, a colour name from the look, and any of those followed by /alpha.
// `over` is what the colour will be laid on (a colour as a look writes it); the page when not given. It matters
// only for tints on a look whose tints keep their hue.
export function color(look: Look, v: string | undefined, over?: string): string {
  if (!v || v === 'none' || v === 'transparent') return 'none';
  let alpha: number | undefined;
  const m = /^(.*)\/([0-9.]+)$/.exec(v);
  if (m && !v.startsWith('rgb')) { v = m[1]; alpha = parseFloat(m[2]); }
  const base = resolveBase(look, v);
  if (alpha === undefined) return base;
  const rgb = base.startsWith('#') ? hexToRgb(base) : null;
  if (!rgb) return base;
  if (tintKeepsHue(look)) {
    const under = backdrop(look, over) ?? backdrop(look, look.canvas.paper ?? 'paper');
    const mixed = under && hueTint(rgb, alpha, under);
    if (mixed) return mixed;
  }
  return `rgba(${rgb[0]},${rgb[1]},${rgb[2]},${alpha})`;
}

// An opaque colour to mix a tint against; a see-through one is laid over the page first.
function backdrop(look: Look, v: string | undefined): RGB | null {
  if (!v || v === 'none') return null;
  const m = /^(.*)\/([0-9.]+)$/.exec(v);
  const rgb = (c: string) => { const b = resolveBase(look, c); return b.startsWith('#') ? hexToRgb(b) : null; };
  if (!m) return rgb(v);
  const top = rgb(m[1]), page = rgb(look.canvas.paper ?? 'paper'), a = parseFloat(m[2]);
  if (!top || !page) return top;
  return [0, 1, 2].map((i) => top[i] * a + page[i] * (1 - a)) as RGB;
}

export function isColor(look: Look, v: string): boolean {
  if (v === 'none' || v === 'transparent' || v.startsWith('rgb')) return true;
  const base = v.replace(/\/[0-9.]+$/, '');
  if (look.colors.has(base)) return true;
  return base.startsWith('#') && hexToRgb(base) !== null;
}

// The font families that ship with FastDraw (fonts/), drawn the same everywhere: the editor, embedded
// diagrams, fastdraw.dev images and the command line. A look may name any other family and bring its files
// with `fontdir`; where those files cannot be read (a shared link, a docs page, fastdraw.dev), the text falls
// back to the shipped family for its role, not to whatever the browser has.
export const SHIPPED_FAMILIES = ['Geist', 'Geist Mono', 'Newsreader', 'Libre Franklin', 'Instrument Serif', 'Libre Caslon Display', 'Sketch Hand'];
const SYSTEM_FAMILIES = ['sans-serif', 'serif', 'monospace', 'helvetica'];
export const isShippedFamily = (fam: string) => [...SHIPPED_FAMILIES, ...SYSTEM_FAMILIES].some((f) => f.toLowerCase() === fam.toLowerCase());
/** The shipped family that stands in for `fam` (used for `role`) when its files are not there. */
export const fallbackFamily = (role: string, fam: string) => (role === 'mono' || /mono/i.test(fam) ? 'Geist Mono' : role === 'serif' ? 'Newsreader' : 'Geist');

export function fontFamily(look: Look, v: string | undefined): string {
  const name = v ?? 'sans';
  const fam = look.fonts.get(name) ?? name;
  const generic = name === 'mono' ? 'monospace' : name === 'serif' ? 'serif' : 'sans-serif';
  return isShippedFamily(fam) ? `'${fam}', ${generic}` : `'${fam}', '${fallbackFamily(name, fam)}', ${generic}`;
}

let cachedDefault: Look | undefined;
// The built-in look, used when a diagram names no look of its own.
// The looks that ship inside FastDraw, by the name a diagram gives them: `look sketch`. A name is a
// bare word; anything with a slash or ending in .look is a file path.
export const BUNDLED_LOOK_NAMES = Object.keys(BUNDLED_LOOKS);
// Names that shipped once and now mean another look: `reference` was diagram-design's palette, which is the
// built-in look since 2026-12-04 (null), and `reference-dark` its dark version, which is Night. Every route that
// asks whether a name ships (the Worker, the embed, --dark, the editor) takes them as shipped, so a diagram that
// names them draws as before; no menu offers them, and their source is the look they stand for.
const LOOK_ALIASES: Record<string, string | null> = { reference: null, 'reference-dark': 'night' };
const isAlias = (p: string) => Object.hasOwn(LOOK_ALIASES, p);
export const isBundledLook = (p: string | undefined): p is string => !!p && (Object.hasOwn(BUNDLED_LOOKS, p) || isAlias(p));

// Looks that shipped with FastDraw once and now live in their own repository, read from GitHub like any other.
export const LOOKS_REPO = 'coccor/fastdraw-looks';
export const MOVED_LOOKS = ['engraved', 'headline', 'keys', 'listing', 'offset', 'transit'];
/** The address a diagram names a moved look by: look "https://raw.githubusercontent.com/coccor/fastdraw-looks/main/engraved.look". */
export const movedLookUrl = (name: string): string | undefined =>
  MOVED_LOOKS.includes(name) ? `https://raw.githubusercontent.com/${LOOKS_REPO}/main/${name}.look` : undefined;
/** A look named by its web address: an https address of a .look file. */
export const isWebLook = (p: string | undefined): boolean => !!p && isWebUrl(p) && /^[^?#]*\.look(?:[?#]|$)/i.test(p);
const bundledCache = new Map<string, Look>();
export function bundledLook(name: string): Look | null {
  if (isAlias(name)) return LOOK_ALIASES[name] === null ? defaultLook() : bundledLook(LOOK_ALIASES[name]!);
  if (!isBundledLook(name)) return null;
  let l = bundledCache.get(name);
  if (!l) bundledCache.set(name, (l = parseLook(BUNDLED_LOOKS[name]!, `${name} look`)));
  return l;
}
export const bundledLookSource = (name: string): string | null => (Object.hasOwn(BUNDLED_LOOKS, name) ? BUNDLED_LOOKS[name]! : null);

// ---- light and dark ---------------------------------------------------------
// Every look that ships comes in a light and a dark version: the light one names the dark one in its `dark`
// line (the built-in look names night, shade names shade-dark). A diagram names the light version; the
// editor and an embedded diagram draw it in the version for their theme, and the look menu offers only
// the light names. A dark version names itself, so `fastdraw render --dark` keeps it.
export type Theme = 'light' | 'dark';
/** A look as a diagram's look line names it: a bundled name, a path or an address; null is the built-in look. */
export type LookName = string | null;

let lightOfCache: Map<string, LookName> | undefined;
// dark version -> the light look whose dark line names it, for the looks that ship
function lightOf(): Map<string, LookName> {
  if (!lightOfCache) {
    lightOfCache = new Map();
    const d = defaultLook().dark;
    if (d && isBundledLook(d)) lightOfCache.set(d, null);
    for (const n of BUNDLED_LOOK_NAMES) {
      const dn = bundledLook(n)!.dark;
      if (dn && dn !== n && isBundledLook(dn) && !lightOfCache.has(dn)) lightOfCache.set(dn, n);
    }
  }
  return lightOfCache;
}

/** Whether a bundled look is the dark version of another (night, shade-dark), so the look menu leaves it out. */
export const isDarkVersion = (name: LookName): boolean => !!name && lightOf().has(name);

/** The light look a diagram's look belongs to: the built-in look for night, shade for shade-dark, else itself. */
export function lightLookName(name: LookName): LookName {
  if (name && isAlias(name)) name = LOOK_ALIASES[name]!;
  return name && lightOf().has(name) ? lightOf().get(name)! : name;
}

/**
 * The look to draw a diagram in for `theme`, as a look line would name it (null: the built-in look).
 * Dark: what the light look's `dark` line names, a bundled name or a path relative to that look's file.
 * Light: the light look a shipped dark version belongs to. Otherwise the diagram's own look.
 * own: the diagram's look when it is a file or an address (its `dark` line is read from it).
 */
export function lookForTheme(name: LookName, theme: Theme, own: Pick<Look, 'dark'> | null = null): LookName {
  const light = lightLookName(name);
  if (theme === 'light') return light;
  const base = light === null ? defaultLook() : isBundledLook(light) ? bundledLook(light) : light === name ? own : null;
  return base?.dark ?? name;
}

/** Where a look named by path inside a look at `from` (an address) is: dark "./x-dark.look" next to it. */
export function lookNear(ref: string, from: string): string {
  try { return new URL(ref, from).href; } catch { return ref; }
}

/** The looks the menu offers, light names only: the built-in look and every bundled look that is not a dark version. */
export const menuLookNames = (): LookName[] => [null, ...BUNDLED_LOOK_NAMES.filter((n) => !isDarkVersion(n))];

export function defaultLook(): Look {
  cachedDefault ??= parseLook(DEFAULT_LOOK, 'default look');
  return cachedDefault;
}

// The looks above are parsed once and kept, with the icons that existed then; after more icons are
// registered (extendedIcons.ts) they are parsed again so they offer them too.
export function resetLookCaches(): void {
  cachedDefault = undefined;
  bundledCache.clear();
}
