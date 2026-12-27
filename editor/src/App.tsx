import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { parseLook, color, isBundledLook, isWebLook, fallbackFamily, bundledLook, defaultLook, lookForTheme, lookNear, type Look, type Theme as LookTheme } from '../../src/look.ts';
import { buildScene, lookPath, captionBox, opensOf, OPENS_DROP, textWidth as measure, turnOf, turnPt, MARGIN, isCard, CARD_PAD } from '../../src/scene.ts';
import type { Scene, Pt, Box, Conn, Shape } from '../../src/scene.ts';
import type { RowSpec } from '../../src/edit.ts';
import { parseStatements } from '../../src/parse.ts';
import { check } from '../../src/check.ts';
import { importMermaid, looksLikeMermaid, mermaidBlocks, MermaidError } from '../../src/mermaid.ts';
import { renderBody, col, pageMarks, PT, ZOOM_100 } from '../../src/render.ts';
import * as ops from './ops.ts';
import * as files from './files.ts';
import * as ws from './workspace.ts';
import * as served from './served.ts';
import { Panel, TextField, Swatches } from './Panel.tsx';
import { TilePopover } from './TilePopover.tsx';
import { Gallery } from './Gallery.tsx';
import { Sidebar, useSidebar } from './Sidebar.tsx';
import { LookPicker, lookLabel } from './LookPicker.tsx';
import type { LookChoice, FileLook, WebLook } from './LookPicker.tsx';
import { TemplateDialog } from './Templates.tsx';
import { TEMPLATES } from './templates.ts';
import {
  ArrowDown, ArrowDownToLine, ArrowUp, ArrowUpToLine, Check, ChevronRight, CornerRightDown, Ellipsis, ExternalLink, FilePlus, LayoutTemplate, Circle, ClipboardPaste, Copy, Diamond, Download, FileText, FolderOpen, Hand, X, ImageDown, Link2, Lock, LockOpen,
  Group, ListTree, Maximize, Menu, Minus, MousePointer2, MoveHorizontal, MoveUpRight, Pencil, Plus, Redo2, Smile, Square, Trash2, TriangleAlert, Type, Undo2, Ungroup, ZoomIn,
} from 'lucide-react';
import { IconDialog, IconGlyph } from './IconPicker.tsx';
import { rememberIcon } from './recentIcons.ts';
import type { IconStyle } from '../../src/iconStyle.ts';
import demoArch from '../../examples/test/architecture.fdraw?raw';
import demoFlow from '../../examples/test/flowchart.fdraw?raw';
import demoSeq from '../../examples/test/sequence.fdraw?raw';
import { setLookFonts, setWebFonts, BUNDLED_FAMILIES } from './fonts.ts';
import { hasWebIcons, localIconDirs, fetchWebIcons, listWebIcons, fetchWebLook, hostOf, type WebIcons } from '../../src/webassets.ts';
import { extractSvg, extractPng } from '../../src/embed.ts';
import { ExportDialog } from './ExportDialog.tsx';
import { useEscape } from './useEscape.ts';
import { ThemeToggle } from './ThemeToggle.tsx';
import { useTheme } from './theme.ts';
import { withIconImages, usedIconImages, MAX_ICON_BYTES, MAX_ICON_FILES } from '../../src/iconfiles.ts';
import { useExtendedIcons } from './useExtendedIcons.ts';
import { ICONS as BUILT_IN_ICONS } from '../../src/icons.ts';
import { decodeShared, sharedInHash, editorLink, LONG_LINK } from './embed/share.ts';
import { addReceived } from './received.ts';
import { LOCAL, SITE, HOSTED_EDITOR, setOpenOnSite } from './edition.ts';
import { LocalLook } from './LocalLook.tsx';
import { DiagramTree, useTree } from './DiagramTree.tsx';

type Drag =
  | { type: 'pan'; sx: number; sy: number; vx: number; vy: number }
  | { type: 'move'; start: Pt; ids: string[]; base: string; scene: Scene; moved: boolean }
  | { type: 'resize'; id: string; corner: string; base: string; scene: Scene; dx: number; dy: number }
  // c: the middle the element turns about; a0: the pointer's angle from it when pressed; t0: the turn it had then
  | { type: 'rotate'; id: string; base: string; scene: Scene; c: Pt; a0: number; t0: number }
  // zone: the back-layer shape (a zone) pressed inside, picked if the press ends without a drag
  | { type: 'marquee'; start: Pt; add: boolean; zone?: string; t: number } // t: when it was pressed, for a click in a zone
  | { type: 'draw'; style: string; start: Pt; base: string }
  | { type: 'free'; pts: Pt[] }
  | { type: 'conn'; op: string; from: string; start: Pt; style?: string }
  | { type: 'end'; id: string; which: 'a' | 'b'; base: string; scene: Scene }
  | { type: 'seg'; id: string; index: number; base: string; scene: Scene }
  | { type: 'vertex'; id: string; index: number; base: string; scene: Scene }
  | { type: 'label'; id: string; base: string; scene: Scene; dx: number; dy: number };
// The name of an element written without an id: its kind and its line (src/scene.ts).
const LINE_NAMED = /^_[a-z]+(\d+)$/;
// The resize cursor for a handle (n, ne, e, ...) on a box turned by `turn` degrees: the arrow nearest the way it moves.
const CURSORS = ['ns-resize', 'nesw-resize', 'ew-resize', 'nwse-resize'];
const HANDLE_ANGLE: Record<string, number> = { n: 0, ne: 45, e: 90, se: 135, s: 180, sw: 225, w: 270, nw: 315 };
function resizeCursor(handle: string, turn: number): string {
  return CURSORS[((Math.round(((HANDLE_ANGLE[handle] ?? 0) + turn) / 45) % 4) + 4) % 4];
}
type Ghost = { kind: 'box'; box: Box; dashed?: boolean } | { kind: 'line'; a: Pt; b: Pt } | null;
// entry: on a legend, the key of the one entry being edited (a style name, swatch.colour, ...) or 'title'
// had: for a table cell, how many cells its row had when the edit began (the scene redraws with the typing)
type Editing = { id: string; value: string; box: Box; entry?: string; had?: number } | null;
// turn: the label is drawn turned by a degrees about cx,cy (a turned shape or text), and so is the field
type EdLook = { family: string; size: number; weight: string; style: string; color: string; spacing: string; transform: string; anchor: string; ax: number; top: number; pitch: number; wrap: number; turn?: { a: number; cx: number; cy: number } };
// pending: handles kept from before a reload, used once the browser lets the page write them again
type Io = { file?: files.Handle; look?: files.Handle; fileMod: number; lookMod: number; written: string; folder?: files.Folder; path?: string; pending?: { file: files.Handle; look?: files.Handle };
  // why the last edit is not in the file: its write failed, or the file had changed outside the editor (save)
  unsaved?: { message: string; outside: boolean };
  loads?: number; // changes loaded from disk over the editor's text, counted, so a save made before one stops (save)
};
type History = { past: string[]; future: string[] };
// One open diagram. The active one lives in the component's state; the others wait in `docs`.
type Doc = { id: string; name: string; src: string; lookSrc: string | null; carried: Record<string, string>; view: ws.View; io: Io; hist: History; folderFiles: string[]; trail?: ws.Crumb[] };
const IN_BROWSER = 'saved in this browser';

const snap = (v: number) => Math.round(v / 4) * 4;
// an open outline is a line, not an area: it is picked by its stroke and nothing attaches to its box
const isStroke = (s: Shape) => !!s.poly && s.p.open === '1';
const polyPoints = (pts: Pt[]) => pts.map((p) => `${p.x},${p.y}`).join(' ');

let measurer: CanvasRenderingContext2D | null = null;
const textWidth = (s: string, font: string) => {
  measurer ??= document.createElement('canvas').getContext('2d');
  if (!measurer) return s.length * 8;
  measurer.font = font;
  return measurer.measureText(s).width;
};
// Where and how the in-place text field sits: over the drawn label, in its type.
function inplaceStyle(l: EdLook, value: string, view: { x: number; y: number; k: number }): React.CSSProperties {
  const k = view.k, size = l.size * k, font = `${l.style} ${l.weight} ${size}px ${l.family}`;
  const caps = l.transform === 'uppercase';
  const longest = Math.max(...value.split('\n').map((s) => textWidth(caps ? s.toUpperCase() : s, font)));
  const w = l.wrap ? l.wrap * k : longest + 3; // the diagram redraws as you type, so only the caret needs room
  const left = l.anchor === 'middle' ? l.ax * k - w / 2 : l.anchor === 'end' ? l.ax * k - w : l.ax * k;
  return {
    left: view.x + left, top: view.y + l.top * k, width: w,
    font, lineHeight: `${l.pitch * k}px`, color: l.color, letterSpacing: l.spacing, textTransform: l.transform as React.CSSProperties['textTransform'],
    textAlign: l.anchor === 'middle' ? 'center' : l.anchor === 'end' ? 'right' : 'left',
    ...(l.turn && { transform: `rotate(${l.turn.a}deg)`, transformOrigin: `${l.turn.cx * k - left}px ${(l.turn.cy - l.top) * k}px` }),
  };
}
const BLANK = '\n';
const MOD = /Mac|iP(hone|ad)/.test(navigator.platform) ? '⌘' : 'Ctrl';
// what a box that opens a diagram is called on the way to it: its words, on one line
const crumbName = (s: Shape) => (s.text ?? '').replace(/\s+/g, ' ').trim() || s.id;
// the zoom's limits, 10% to 400%, in CSS pixels per unit; fitting a diagram stops at twice an exported SVG's size
// (160%), so a small one is not blown up
const ZOOM_MIN = 0.1 * ZOOM_100, ZOOM_MAX = 4 * ZOOM_100, FIT_MAX = 2 * PT;

// The part of the window a diagram can use: the window less what floats over the canvas. The style panel and the
// sidebar (open, or as its rail) take a strip off their side; everything else (the menu button, the toolbar and its
// banners, the bars along the bottom) takes a band off the top or the bottom. `panel: false` leaves the style panel
// out, for a diagram being opened: opening clears the selection, which closes the panel. An open menu is left out: making a
// fit closes it (fit and fitWidth below), so the drawing should not shrink to keep clear of it. The problem list stays open
// until its badge is pressed, so it counts.
function freeArea(panel = true) {
  const vw = window.innerWidth, vh = window.innerHeight, pad = 24;
  let l = 0, r = vw, t = 0, b = vh;
  for (const el of document.querySelectorAll<HTMLElement>('.topleft > *, .topcenter > *, .topright > *, .bottomleft > *, .bottomcenter > *, .bottomright > *, .trail')) {
    const q = el.getBoundingClientRect();
    if (!q.width || !q.height || (!panel && el.matches('.panel')) || el.matches('.dropdown')) continue;
    if (el.matches('.panel, .sidebar, .siderail')) { if (q.left + q.width / 2 < vw / 2) l = Math.max(l, q.right); else r = Math.min(r, q.left); }
    // by the corner it is in: a tall problem list in a short window still sits at the bottom. The panel's corner
    // moves to the bottom on a narrow screen, so what else is in it goes by where its middle is
    else if (el.parentElement?.matches('.bottomleft, .bottomcenter, .bottomright')) b = Math.min(b, q.top);
    else if (el.parentElement?.matches('.topleft, .topcenter')) t = Math.max(t, q.bottom);
    else if (q.top + q.height / 2 < vh / 2) t = Math.max(t, q.bottom);
    else b = Math.min(b, q.top);
  }
  return { x: l + pad, y: t + pad, w: Math.max(1, r - l - 2 * pad), h: Math.max(1, b - t - 2 * pad) };
}

// The view that shows the whole drawing as large as the free area allows (up to 160%), centred in it.
// The picture's margin is left out: the canvas runs on past it. A blank canvas is shown at 100%.
function fitView(sc: Scene, panel = true) {
  const a = freeArea(panel), blank = !sc.shapes.length && !sc.texts.length && !sc.conns.length;
  const d = { x: sc.x + MARGIN, y: sc.y + MARGIN, w: Math.max(1, sc.w - 2 * MARGIN), h: Math.max(1, sc.h - 2 * MARGIN) };
  const k = blank ? ZOOM_100 : Math.min(FIT_MAX, Math.max(ZOOM_MIN, Math.min(a.w / d.w, a.h / d.h)));
  return { x: Math.round(a.x + (a.w - d.w * k) / 2 - d.x * k), y: Math.round(a.y + (a.h - d.h * k) / 2 - d.y * k), k };
}
// The view that fills the free area's width with the drawing (up to 160%), for a tall page read top to bottom. A
// drawing taller than the area keeps what is in the middle of the area there, and is not let go past its top or
// bottom edge; one that fits is centred. A blank canvas is shown at 100%, as fitView shows it.
function fitWidthView(sc: Scene, v: { x: number; y: number; k: number }, panel = true) {
  if (!sc.shapes.length && !sc.texts.length && !sc.conns.length) return fitView(sc, panel);
  const a = freeArea(panel);
  const d = { x: sc.x + MARGIN, y: sc.y + MARGIN, w: Math.max(1, sc.w - 2 * MARGIN), h: Math.max(1, sc.h - 2 * MARGIN) };
  const k = Math.min(FIT_MAX, Math.max(ZOOM_MIN, a.w / d.w));
  const x = a.x + (a.w - d.w * k) / 2 - d.x * k;
  if (d.h * k <= a.h) return { x: Math.round(x), y: Math.round(a.y + (a.h - d.h * k) / 2 - d.y * k), k };
  const mid = (a.y + a.h / 2 - v.y) / v.k;
  const y = Math.min(a.y - d.y * k, Math.max(a.y + a.h - (d.y + d.h) * k, a.y + a.h / 2 - mid * k));
  return { x: Math.round(x), y: Math.round(y), k };
}
const DEMOS: [string, string][] = [['Architecture', demoArch], ['Flowchart', demoFlow], ['Sequence', demoSeq]];
const ICONS: Record<string, React.ReactNode> = {
  hand: <Hand size={17} />, select: <MousePointer2 size={17} />, rect: <Square size={17} />, ellipse: <Circle size={17} />, diamond: <Diamond size={17} />,
  arrow: <MoveUpRight size={17} />, line: <Minus size={17} />, freehand: <Pencil size={17} />, text: <Type size={17} />,
};
const TOOLS: [string, string, string][] = [
  ['hand', 'Hand (pan)', 'H'], ['select', 'Select', 'V'], ['rect', 'Rectangle', 'R'], ['ellipse', 'Ellipse', 'O'], ['diamond', 'Diamond', 'D'],
  ['arrow', 'Arrow', 'A'], ['line', 'Line', 'L'], ['freehand', 'Draw', 'P'], ['text', 'Text', 'T'],
];

// Background colours offered besides the look's own: plain white and a few light, cool tints, and for a look
// drawn on a dark page (Night), near-black and a few deep tints, all darker than Night's cards so they still lift.
const LIGHT_PAPERS = ['#ffffff', '#f4f5f7', '#eef2f7', '#edf6f0', '#f3effa'];
const DARK_PAPERS = ['#0d0f14', '#16181d', '#0b1622', '#0c1a15', '#15102a'];

// Whether a page colour is dark: its text and lines are light, so it wants dark pages offered first.
function isDarkPage(hex: string): boolean {
  const m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})/i.exec(hex);
  if (!m) return false;
  const [r, g, b] = m.slice(1).map((h) => parseInt(h, 16) / 255).map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b! < 0.18;
}

// The page dressing a look asks for (dots, a grid, ruled lines, crosses, isometric dots, hatching, graph paper, hexagons,
// listing bars, sprocket feed), stretched over the whole visible view
// instead of the diagram's box. The patterns themselves come from renderBody's <defs>, so they match the export.
function PageLayers({ sc, view }: { sc: Scene; view: { x: number; y: number; k: number } }) {
  const cv = sc.look.canvas, on = (v: string | undefined) => !!v && v !== 'none';
  const x = -view.x / view.k, y = -view.y / view.k, w = window.innerWidth / view.k, h = window.innerHeight / view.k;
  const r = sc.x + sc.w - 26;
  // no wrapping <g>: the diagram body stays the canvas's first group
  return (
    <>
      {on(cv.dots) && <rect x={x} y={y} width={w} height={h} fill="url(#fd-dots)" pointerEvents="none" />}
      {on(cv.grid) && <rect x={x} y={y} width={w} height={h} fill="url(#fd-grid)" pointerEvents="none" />}
      {on(cv.lines) && <rect x={x} y={y} width={w} height={h} fill="url(#fd-lines)" pointerEvents="none" />}
      {on(cv.cross) && <rect x={x} y={y} width={w} height={h} fill="url(#fd-cross)" pointerEvents="none" />}
      {on(cv.iso) && <rect x={x} y={y} width={w} height={h} fill="url(#fd-iso)" pointerEvents="none" />}
      {on(cv.diag) && <rect x={x} y={y} width={w} height={h} fill="url(#fd-diag)" pointerEvents="none" />}
      {on(cv.graph) && <rect x={x} y={y} width={w} height={h} fill="url(#fd-graph)" pointerEvents="none" />}
      {on(cv.hex) && <rect x={x} y={y} width={w} height={h} fill="url(#fd-hex)" pointerEvents="none" />}
      {on(cv.bars) && <rect x={x} y={y} width={w} height={h} fill="url(#fd-bars)" pointerEvents="none" />}
      {on(cv.feed) && <>
        <rect x={sc.x} y={y} width={26} height={h} fill="url(#fd-feed-l)" pointerEvents="none" />
        <rect x={r} y={y} width={26} height={h} fill="url(#fd-feed-r)" pointerEvents="none" />
        <path d={`M ${sc.x + 26},${y} v ${h} M ${r},${y} v ${h}`} stroke={col(sc.look, pageMarks(sc.look).feed)} strokeWidth={1} strokeDasharray="2 3" fill="none" pointerEvents="none" />
      </>}
    </>
  );
}

// The page patterns the Background menu offers, each with the colour it starts in when the look has none of its own.
// A diagram shows one at a time: picking one turns the others off.
const PAGE_PATTERNS: { key: string; gap: string; label: string; start: string; about: string }[] = [
  { key: 'dots', gap: 'dotgap', label: 'Dots', start: 'ink/0.1', about: 'A dot at every grid point, a light guide for placing things.' },
  { key: 'grid', gap: 'gridgap', label: 'Grid', start: 'ink/0.07', about: 'Squares, like graph or blueprint paper.' },
  { key: 'lines', gap: 'linegap', label: 'Ruled lines', start: 'ink/0.08', about: 'Lines across the page, like a notebook.' },
  { key: 'cross', gap: 'crossgap', label: 'Crosses', start: 'ink/0.16', about: "A small + at every grid point, like a design tool's canvas." },
  { key: 'iso', gap: 'isogap', label: 'Isometric dots', start: 'ink/0.14', about: 'Dots on a triangle lattice, for isometric drawings.' },
  { key: 'bars', gap: 'bargap', label: 'Stripes', start: 'ink/0.035', about: 'Wide bands, like printer listing paper.' },
  { key: 'diag', gap: 'diaggap', label: 'Diagonal lines', start: 'ink/0.06', about: 'Fine lines at 45 degrees over the whole page.' },
  { key: 'graph', gap: 'graphgap', label: 'Graph paper', start: 'ink/0.09', about: 'A fine grid with a heavier line every fifth square.' },
  { key: 'hex', gap: 'hexgap', label: 'Hexagons', start: 'ink/0.08', about: 'A honeycomb of hexagons, for maps and boards.' },
];
const isOn = (v: string | undefined) => !!v && v !== 'none';

// A small picture of a page pattern on the page's colour. The marks are drawn darker than on the page so they read
// at this size; the gap is shrunk to fit a few repeats in the tile.
function PatternTile({ kind, paper, ink, at = '', size = 22 }: { kind: string; paper: string; ink: string; at?: string; size?: number }) {
  const id = `fdp${at}-${kind}`, g = 6, h = 10.39;
  const tile: Record<string, React.ReactNode> = {
    dots: <pattern id={id} width={g} height={g} patternUnits="userSpaceOnUse"><circle cx={1.5} cy={1.5} r={0.8} fill={ink} /></pattern>,
    grid: <pattern id={id} width={g} height={g} patternUnits="userSpaceOnUse"><path d={`M ${g},0 H 0 V ${g}`} fill="none" stroke={ink} strokeWidth={1} /></pattern>,
    lines: <pattern id={id} width={g} height={g} patternUnits="userSpaceOnUse"><rect y={g - 1} width={g} height={1} fill={ink} /></pattern>,
    cross: <pattern id={id} x={-4} y={-4} width={8} height={8} patternUnits="userSpaceOnUse"><path d="M 2.5,4 H 5.5 M 4,2.5 V 5.5" fill="none" stroke={ink} strokeWidth={1} /></pattern>,
    iso: <pattern id={id} width={g} height={h} patternUnits="userSpaceOnUse"><circle cx={g / 4} cy={h / 4} r={0.9} fill={ink} /><circle cx={(g * 3) / 4} cy={(h * 3) / 4} r={0.9} fill={ink} /></pattern>,
    bars: <pattern id={id} width={g * 2} height={g * 2} patternUnits="userSpaceOnUse"><rect width={g * 2} height={g} fill={ink} opacity={0.35} /></pattern>,
    diag: <pattern id={id} width={5} height={5} patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width={0.9} height={5} fill={ink} /></pattern>,
    graph: <pattern id={id} width={15} height={15} patternUnits="userSpaceOnUse"><path d="M 3,0 V 15 M 6,0 V 15 M 9,0 V 15 M 12,0 V 15 M 0,3 H 15 M 0,6 H 15 M 0,9 H 15 M 0,12 H 15" fill="none" stroke={ink} strokeWidth={0.5} strokeOpacity={0.5} /><path d="M 0,0.5 H 15 M 0.5,0 V 15" fill="none" stroke={ink} strokeWidth={1} /></pattern>,
    hex: <pattern id={id} width={8.66} height={15} patternUnits="userSpaceOnUse"><path d="M 4.33,0 V 2.5 L 8.66,5 V 10 L 4.33,12.5 V 15 M 4.33,12.5 L 0,10 V 5 L 4.33,2.5" fill="none" stroke={ink} strokeWidth={0.8} /></pattern>,
  };
  return (
    <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden="true">
      {tile[kind] && <defs>{tile[kind]}</defs>}
      <rect width={size} height={size} fill={paper} />
      {tile[kind] && <rect width={size} height={size} fill={`url(#${id})`} />}
    </svg>
  );
}

const PATTERN_KEYS = 'qwertasdfg';

// The page's colour and pattern. Choices are written to the diagram's canvas line (paper=, dots=, grid= and so on),
// so they override the look for this diagram only; picking what the look already has drops the override.
function BackgroundMenu({ scene, set }: { scene: Scene; set: (bg: Record<string, string | null>) => void }) {
  const base = scene.baseCanvas ?? {}, cv = scene.look.canvas;
  const basePaper = base.paper ?? 'paper', paper = cv.paper ?? 'paper';
  const current = PAGE_PATTERNS.find((p) => isOn(cv[p.key]))?.key ?? 'none';
  const overridden = ['paper', ...PAGE_PATTERNS.flatMap((p) => [p.key, p.gap])].some((k) => cv[k] !== base[k]);
  // the tiles draw their marks as the page will: in white when the look's ink would not show on this page
  const paperHex = color(scene.look, paper), inkHex = color(scene.look, pageMarks({ ...scene.look, canvas: { ...cv, dots: 'ink/0.55' } }).dots);
  // the quick picks match the look's own page (light tints on a light look, dark ones on a dark look, where the
  // look's text is light); the other set is still in the colour popover
  const baseHex = color(scene.look, basePaper).toLowerCase();
  const papers = [basePaper, ...(isDarkPage(baseHex) ? [...DARK_PAPERS, ...LIGHT_PAPERS] : [...LIGHT_PAPERS, ...DARK_PAPERS]).filter((p) => p !== baseHex)];
  // the chosen pattern is the look's own (no override) or its starting colour; every other one is off
  const pick = (kind: string) => set(Object.fromEntries(PAGE_PATTERNS.map((p) => [p.key,
    p.key === kind ? (isOn(base[p.key]) ? null : p.start) : isOn(base[p.key]) ? 'none' : null])));
  const reset = () => set(Object.fromEntries(['paper', ...PAGE_PATTERNS.flatMap((p) => [p.key, p.gap])].map((k) => [k, null])));
  // laid out like the colour row above: five quick picks, a divider, then a button that opens the rest
  const choices = [{ key: 'none', label: 'None', about: 'A plain page in the background colour.' }, ...PAGE_PATTERNS];
  const quick = choices.slice(0, 5), more = choices.slice(5);
  const [open, setOpen] = useState(false);
  const moreBtn = useRef<HTMLButtonElement>(null);
  const moreOn = more.some((p) => p.key === current);
  const tile = (p: { key: string; label: string }) => (
    <button key={p.key} role="radio" aria-checked={current === p.key} aria-label={p.label} title={p.label}
      className={'pattern' + (current === p.key ? ' on' : '')} onClick={() => pick(p.key)}>
      <PatternTile kind={p.key} paper={paperHex} ink={inkHex} />
    </button>
  );
  return (
    <div className="canvasbg">
      <span>Background</span>
      <Swatches sc={scene} values={papers} current={paper}
        onPick={(v) => set({ paper: v === basePaper ? null : v })} custom="Custom background colour" />
      <span>Pattern</span>
      <div className="swatches" role="radiogroup" aria-label="Background pattern">
        {quick.map(tile)}
        <span className="divider" />
        {/* shows the current pattern when it is one of the hidden ones, as the colour button shows a custom colour */}
        <button ref={moreBtn} className={'pattern more' + (moreOn ? ' on' : '')} aria-label="More patterns" aria-expanded={open}
          title={moreOn ? `${choices.find((p) => p.key === current)!.label} (more patterns)` : 'More patterns'} onClick={() => setOpen(!open)}>
          {moreOn ? <PatternTile kind={current} paper={paperHex} ink={inkHex} at="m" /> : <Ellipsis size={14} />}
        </button>
      </div>
      {open && moreBtn.current && <TilePopover anchor={moreBtn.current} label="Background patterns" groups={[{ title: 'Patterns', choices }]}
        current={current} keys={PATTERN_KEYS} tile={(k) => <PatternTile kind={k} paper={paperHex} ink={inkHex} at="p" size={34} />}
        onPick={pick} onClose={() => setOpen(false)} />}
      {overridden && <button className="link" onClick={reset}>Use the look's background</button>}
    </div>
  );
}

export function App() {
  const [src, setSrcState] = useState<string | null>(null);
  const [draft, setDraft] = useState<string | null>(null);
  const [lookSrc, setLookSrc] = useState<string | null>(null);
  // looks the diagram names by web address (look "https://.../x.look"), by address: kept apart from lookSrc, the
  // look file read from disk, so undoing from one to the other draws each with its own look
  const [webLooks, setWebLooks] = useState<Record<string, string>>({});
  const [webLookNote, setWebLookNote] = useState('');
  const [name, setName] = useState('');
  const [sel, setSel] = useState<string[]>([]);
  const [tool, setTool] = useState('select');
  // k is CSS pixels per diagram unit; 100% is k = ZOOM_100 (1.25pt per unit)
  const [view, setView] = useState({ x: 60, y: 90, k: ZOOM_100 });
  const [ghost, setGhost] = useState<Ghost>(null);
  const [ink, setInk] = useState<Pt[] | null>(null); // the stroke being drawn by hand
  const [guides, setGuides] = useState<{ x?: number; y?: number }>({});
  const [editing, setEditing] = useState<Editing>(null);
  const [edLook, setEdLook] = useState<EdLook | null>(null);
  const bodyRef = useRef<SVGGElement>(null);
  const edRef = useRef<HTMLTextAreaElement>(null);
  const [status, setStatus] = useState('');
  const [showIssues, setShowIssues] = useState(false);
  const [pasteOpen, setPasteOpen] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const [templatesOpen, setTemplatesOpen] = useState(false);
  // The Icon tool in the top bar: its dialog picks the icon, then each click on the canvas places that icon.
  const [iconToolOpen, setIconToolOpen] = useState(false);
  // the icon the tool places: none until one is picked (then it places `server`); the button shows it once there is one
  const [pickedIcon, setPickedIcon] = useState<{ name: string; style: IconStyle } | null>(null);
  const iconToPlace = useRef<{ name: string; style: IconStyle }>({ name: 'server', style: 'outline' });
  iconToPlace.current = pickedIcon ?? { name: 'server', style: 'outline' };
  const [folderFiles, setFolderFiles] = useState<string[]>([]);
  const [trail, setTrail] = useState<ws.Crumb[] | undefined>(undefined); // the way here through boxes that open (opens=)
  const [, force] = useState(0);
  const [locked, setLocked] = useState(false);
  const [hover, setHover] = useState<string | null>(null);
  const [ctx, setCtx] = useState<{ x: number; y: number } | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [zoomOpen, setZoomOpen] = useState(false);
  // each menu closes on a press anywhere outside it and its button: the toolbar, a tab, the panel, the canvas. The
  // bars stop a press from reaching the app, so this listens before them. The main menu's colour and pattern pop-ups
  // are drawn outside it and count as inside
  const ctxOpen = !!ctx;
  useEffect(() => {
    if (!zoomOpen && !menuOpen && !ctxOpen) return;
    const off = (e: PointerEvent) => {
      const t = e.target as Element | null;
      if (!t?.closest?.('.zoommenu, .pct')) setZoomOpen(false);
      if (!t?.closest?.('.topleft > .dropdown, .menubtn, .colorpop')) setMenuOpen(false);
      if (!t?.closest?.('.dropdown.ctx')) setCtx(null);
    };
    document.addEventListener('pointerdown', off, true);
    return () => document.removeEventListener('pointerdown', off, true);
  }, [zoomOpen, menuOpen, ctxOpen]);
  // a dialog opened from the keyboard (I, Ctrl+Shift+E) closes the menus too, so none is left under it for the Tab key
  // to reach: one opened by a press has closed them already
  useEffect(() => {
    if (pasteOpen || exportOpen || templatesOpen || iconToolOpen) { setMenuOpen(false); setZoomOpen(false); setCtx(null); }
  }, [pasteOpen, exportOpen, templatesOpen, iconToolOpen]);
  // the right sidebar (components, looks), and the look being tried on the canvas (undefined: none, null: the built-in look)
  const side = useSidebar();
  const lookOpen = !side.collapsed && side.tab === 'look';
  const sideRef = useRef(side); sideRef.current = side;
  const pickerFile = useRef<FileLook>(null);
  const [lookPreview, setLookPreview] = useState<LookChoice | undefined>(undefined);
  const lockedRef = useRef(false); lockedRef.current = locked;
  const doneDrawing = () => { if (!lockedRef.current) setTool('select'); };

  const [docId, setDocId] = useState<string | null>(null);
  const [tabs, setTabs] = useState<string[]>([]);
  const [ready, setReady] = useState(false);
  const [renaming, setRenaming] = useState<string | null>(null);
  const docs = useRef(new Map<string, Doc>());
  const hist = useRef<History>({ past: [], future: [] });
  const io = useRef<Io>({ fileMod: 0, lookMod: 0, written: '' });
  const drag = useRef<Drag | null>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const srcRef = useRef<string | null>(null);
  const space = useRef(false);
  // Per diagram: the save waiting its 250 ms (one each, so one diagram's edit never cancels another's), and the last
  // save started, which the next one waits for: one diagram's saves run one at a time, each from what the last left.
  const waiting = useRef(new WeakMap<Io, { timer: number; run: () => Promise<void> }>());
  const saving = useRef(new WeakMap<Io, Promise<void>>()); // never rejects: write catches its own errors
  // Make a diagram's waiting save now and wait for its saves to end, so what its file lacks is known (askClose).
  const flush = useCallback(async (s: Io) => {
    const w = waiting.current.get(s);
    if (w) { window.clearTimeout(w.timer); await w.run(); } else await saving.current.get(s);
  }, []);
  const clip = useRef<string[]>([]);
  // the last click on an element, for a double-click: t is the event's own time (timeStamp), when the press happened,
  // not when it was handled; a slow redraw after the first press would otherwise push the second past the limit
  const lastClick = useRef<{ id: string; t: number }>({ id: '', t: 0 });
  const pendingEdit = useRef<{ id: string; p: Pt } | null>(null);
  srcRef.current = src;
  // read by the browser tests
  useEffect(() => { (window as unknown as { __fastdraw: unknown }).__fastdraw = { source: () => srcRef.current }; }, []);

  // a look read from a file counts only while the diagram's look line is a path to one; a bundled
  // name (look sketch) or no line at all is drawn without it
  const lookLine = lookPath(src ?? '');
  const fileLookOn = !!lookLine && !isBundledLook(lookLine);
  const webLookOn = isWebLook(lookLine);
  // a web look's text: as fetched, or until then what an opened image or link carried
  const lookText = webLookOn ? webLooks[lookLine!] ?? lookSrc : lookSrc;
  // The rest of Phosphor's icons are fetched when a diagram uses one (or the icon dialog opens); looks and the
  // scene are built again when they arrive.
  const iconsReady = useExtendedIcons(useMemo(() => [...(src ?? '').matchAll(/\bicon="?([\w-]+)/g)].some((m) => !BUILT_IN_ICONS[m[1]!]), [src]));
  const parsedLook = useMemo(() => (lookText != null && fileLookOn ? parseLook(lookText) : null), [lookText, fileLookOn, iconsReady]);
  // a look named by web address is fetched when the diagram names it (each address once per page)
  useEffect(() => {
    setWebLookNote('');
    if (!webLookOn || webLooks[lookLine!] !== undefined) return;
    let stale = false;
    const url = lookLine!;
    fetchWebLook(url).then(
      (text) => { if (stale) return; if (text === null) setWebLookNote(`There is no look file at ${url}.`); else setWebLooks((w) => ({ ...w, [url]: text })); },
      (e) => { if (!stale) setWebLookNote(`The look could not be fetched from ${hostOf(url)} (${(e as Error).message}).`); });
    return () => { stale = true; };
  }, [webLookOn, lookLine, webLooks]);
  // looks the picker fetched from GitHub, to try on and to apply
  const pickerWeb = useRef(new Map<string, WebLook>());
  const onWebLookLoaded = useCallback((url: string, w: WebLook) => { pickerWeb.current.set(url, w); }, []);
  // Icon files: read from the look's icon folders when a folder is open, or carried inside an opened image.
  const [iconFiles, setIconFiles] = useState<{ name: string; bytes: Uint8Array }[]>([]);
  const [carriedIcons, setCarriedIcons] = useState<Record<string, string>>({});
  const [iconNote, setIconNote] = useState('');
  // Icons the look names by web address, fetched for the names the diagram uses (each address once per page).
  const [webIcons, setWebIcons] = useState<WebIcons>({ uris: {}, done: false, unreachable: [] });
  // the icons the diagram names, and those the look's styles set themselves (a group's tab, a style's own icon)
  const usedIcons = useMemo(() => [...new Set([
    ...[...(src ?? '').matchAll(/\bicon="?([\w-]+)/g)].map((m) => m[1]!),
    ...(parsedLook ? [...parsedLook.styles.values()].map((st) => st.props.icon).filter((n): n is string => !!n && n !== 'none') : []),
  ])].sort().join(' '), [src, parsedLook]);
  useEffect(() => {
    if (!parsedLook || !hasWebIcons(parsedLook)) { setWebIcons({ uris: {}, done: false, unreachable: [] }); return; }
    let stale = false;
    fetchWebIcons(parsedLook, usedIcons.split(' ').filter(Boolean)).then((w) => { if (!stale) setWebIcons(w); });
    return () => { stale = true; };
  }, [parsedLook, usedIcons]);
  // what the look's web sets have, for the icon picker (jsDelivr's file lists and the look's names=)
  const [listedIcons, setListedIcons] = useState<string[]>([]);
  useEffect(() => {
    if (!parsedLook || !hasWebIcons(parsedLook)) { setListedIcons([]); return; }
    let stale = false;
    listWebIcons(parsedLook).then((n) => { if (!stale) setListedIcons(n); });
    return () => { stale = true; };
  }, [parsedLook]);
  // the active diagram as it stands now, kept current on every render
  const live = useRef<Doc | null>(null);
  const fitOnShow = useRef<string | null>(null); // a diagram just opened, fitted again once its tab and bars are drawn
  const tree = useTree(io.current.folder, io.current.path, src ?? '');
  live.current = docId && src !== null ? { id: docId, name, src: srcRef.current ?? src, lookSrc, carried: carriedIcons, view, io: io.current, hist: hist.current, folderFiles, trail } : null;
  const look = useMemo(() => {
    if (!parsedLook) return parsedLook;
    const web = hasWebIcons(parsedLook);
    if (!iconFiles.length && !Object.keys(carriedIcons).length && !web) return parsedLook;
    // every icon folder and address was read, so an icon missing from them is a mistake, not one left behind
    const read = (!localIconDirs(parsedLook).length || iconFiles.length > 0) && (!web || webIcons.done);
    const out = withIconImages(parsedLook, iconFiles, { ...carriedIcons, ...webIcons.uris }, read);
    return listedIcons.length ? { ...out, listedIcons } : out;
  }, [parsedLook, iconFiles, carriedIcons, webIcons, listedIcons]);
  // The diagram names the light version of its look; the canvas draws the version for the app's theme (the
  // built-in look in Night when it is dark, shade in shade-dark). Only the picture changes: the file keeps its
  // look line, and editing works on the diagram as it is.
  const theme = useTheme();
  const themedName = lookForTheme(lookLine ?? null, theme, look);
  const themedOwn = themedName === (lookLine ?? null);
  // a dark version a look file names by path (dark "./team-night.look") is read next to that look: from the web
  // for a look named by address, from the open folder for a look file; each place is read once
  const darkRef = !themedOwn && themedName !== null && !isBundledLook(themedName) ? themedName : null;
  const darkKey = darkRef === null ? null : webLookOn ? lookNear(darkRef, lookLine!)
    : io.current.folder && io.current.path && lookLine ? files.dirOf(files.dirOf(io.current.path) + lookLine) + darkRef : null;
  const [darkTexts, setDarkTexts] = useState<Record<string, string | null>>({});
  useEffect(() => {
    if (darkKey === null || darkTexts[darkKey] !== undefined) return;
    let stale = false;
    const key = darkKey, folder = io.current.folder;
    const read = webLookOn ? fetchWebLook(key)
      : folder ? files.resolveIn(folder.root, key).then(async (h) => (h ? (await files.readHandle(h)).text : null)) : Promise.resolve(null);
    read.then((t) => { if (!stale) setDarkTexts((d) => ({ ...d, [key]: t })); }, () => { if (!stale) setDarkTexts((d) => ({ ...d, [key]: null })); });
    return () => { stale = true; };
  }, [darkKey, darkTexts, webLookOn]);
  // the look the canvas draws in, when it is not the diagram's own (undefined: draw the diagram's own look)
  const themedLook = useMemo((): Look | undefined => {
    if (themedOwn) return undefined;
    if (themedName === null) return defaultLook();
    if (isBundledLook(themedName)) return bundledLook(themedName)!;
    const t = darkKey === null ? null : darkTexts[darkKey];
    return t ? withIconImages(parseLook(t), iconFiles, { ...carriedIcons, ...webIcons.uris }, false) : undefined;
  }, [themedOwn, themedName, darkKey, darkTexts, iconFiles, carriedIcons, webIcons, iconsReady]);
  const webIconNote = webIcons.unreachable.length ? `The look's icons could not be fetched from ${webIcons.unreachable.join(' and ')}, so the closest built-in icons are drawn instead.` : '';
  useEffect(() => {
    let stale = false;
    (async () => {
      const s = io.current, dirs = parsedLook ? localIconDirs(parsedLook) : [];
      // a look on the web has no folder here: its icondir and fontdir lines name addresses, never local folders
      const lp = srcRef.current && !isWebLook(lookPath(srcRef.current)) ? lookPath(srcRef.current) : undefined;
      const base = s.path && lp ? files.dirOf(files.dirOf(s.path) + lp) : '';
      const found = s.folder && lp ? (await Promise.all(dirs.map((d) => files.readFontDir(s.folder!.root, base + d, /\.svg$/i, MAX_ICON_BYTES, MAX_ICON_FILES)))).flat() : [];
      if (stale) return;
      setIconFiles(found);
      setIconNote(!dirs.length || found.length || Object.keys(carriedIcons).length ? '' : s.folder
        ? `No SVG files found in the look's icon folder (${dirs.join(', ')}).`
        : `This look brings its own icons from a folder (${dirs.join(', ')}). Open the folder that holds the diagram so they can be loaded.`);
    })();
    return () => { stale = true; };
  }, [parsedLook, name, carriedIcons, docId]);
  // Load the fonts the look brings (possible when a folder is open), and say so when it can't be done.
  const [fontNote, setFontNote] = useState('');
  useEffect(() => {
    let stale = false;
    (async () => {
      const s = io.current;
      const dirs = look?.fontDirs ?? [];
      // a look on the web has no folder here: its icondir and fontdir lines name addresses, never local folders
      const lp = srcRef.current && !isWebLook(lookPath(srcRef.current)) ? lookPath(srcRef.current) : undefined;
      const base = s.path && lp ? files.dirOf(files.dirOf(s.path) + lp) : '';
      const found = s.folder && lp ? (await Promise.all(dirs.map((d) => files.readFontDir(s.folder!.root, base + d)))).flat() : [];
      if (stale) return;
      const fromWeb = await setWebFonts(look);
      if (stale) return;
      const have = [...BUNDLED_FAMILIES, ...setLookFonts(found), ...fromWeb].map((f) => f.toLowerCase());
      const missing = look ? [...new Set(look.fonts.values())].filter((f) => !have.includes(f.toLowerCase()) && !['helvetica', 'serif', 'monospace', 'sans-serif'].includes(f.toLowerCase())) : [];
      const instead = look ? [...new Set([...look.fonts].filter(([, f]) => missing.includes(f)).map(([role, f]) => fallbackFamily(role, f)))].join(' and ') : '';
      const unfetched = missing.filter((f) => look?.fontUrls.has(f));
      setFontNote(!missing.length ? '' : unfetched.length === missing.length
        ? `The look's font ${missing.join(', ')} could not be fetched from ${[...new Set(unfetched.map((f) => hostOf(look!.fontUrls.get(f)!)))].join(' and ')}; text is drawn in ${instead} instead.`
        : s.folder
        ? `No font file found for ${missing.join(', ')}; text is drawn in ${instead} instead.`
        : `This look uses ${missing.join(', ')}. Open the folder that holds the diagram so its fonts can be loaded; for now text is drawn in ${instead} instead.`);
    })();
    return () => { stale = true; };
  }, [look, name, docId]);
  const cur = draft ?? src ?? '';
  const scene = useMemo(() => buildScene(cur, look), [cur, look, iconsReady]);
  // the first fit (in load) measures the window before the new diagram's tab, bars and banners are drawn; fit again
  // once they are, before the browser paints
  useLayoutEffect(() => {
    if (!fitOnShow.current || fitOnShow.current !== docId) return;
    fitOnShow.current = null;
    setView(fitView(scene, false));
  }, [docId, scene]);
  // the diagram in its look's version for the theme: what the canvas, the panel and the components show
  const viewScene = useMemo(() => (themedLook ? buildScene(cur, look, '', themedLook) : scene), [scene, themedLook, cur, look]);
  // the diagram in both versions of its look, for the export (the same scene twice when the look has one version)
  const exportScenes = useMemo((): Record<LookTheme, Scene> | null => {
    if (!exportOpen) return null;
    const other: LookTheme = theme === 'dark' ? 'light' : 'dark';
    const want = lookForTheme(lookLine ?? null, other, look);
    const d = want === (lookLine ?? null) ? undefined : want === null ? defaultLook() : isBundledLook(want) ? bundledLook(want)! : undefined;
    const otherScene = d ? buildScene(cur, look, '', d) : scene;
    return theme === 'dark' ? { light: otherScene, dark: viewScene } : { light: viewScene, dark: otherScene };
  }, [exportOpen, theme, lookLine, look, cur, scene, viewScene]);
  // what the canvas draws: the diagram, or while a look is being tried, the diagram in that look (in its version
  // for the theme). Editing always works on the real diagram; only the picture changes.
  const shown = useMemo(() => {
    if (lookPreview === undefined) return viewScene;
    const p = lookPreview;
    const fl = p !== null && isWebLook(p) && p !== lookLine ? pickerWeb.current.get(p)?.look ?? null : pickerFile.current && p === pickerFile.current.path ? pickerFile.current.look : look;
    const own = p !== null && !isBundledLook(p) ? fl : null;
    const want = lookForTheme(p, theme, own);
    const drawIn = want === null ? defaultLook()
      : isBundledLook(want) ? bundledLook(want)
      : want === p ? own
      : p === lookLine && themedLook ? themedLook
      : (p !== null && isWebLook(p) && pickerWeb.current.get(lookNear(want, p))?.look) || own;
    return drawIn ? buildScene(cur, look, '', drawIn) : buildScene(ops.setLook(cur, p), own);
  }, [viewScene, lookPreview, cur, look, iconsReady, lookLine, theme, themedLook]);
  const issues = useMemo(() => check(scene).filter((i) => i.level !== 'hint'), [scene]);
  // the page layers are left out: the paper, dots, bars and feed fill the whole view instead (see the canvas below)
  const body = useMemo(() => renderBody(shown).split('\n').filter((l) => !/^<(rect|path) class="fd-page"/.test(l)).join('\n'), [shown]);

  // ---- saving and history -------------------------------------------------
  const save = useCallback((text: string) => {
    // The diagram the text belongs to, taken now: by the time the write runs another one may be on the canvas (a tab
    // switched or closed, another file of the folder picked), and the text must not go into that one's file.
    const s = io.current, file = s.file, loads = s.loads ?? 0;
    window.clearTimeout(waiting.current.get(s)?.timer);
    waiting.current.delete(s);
    if (!file) { setStatus(s.pending ? 'not connected to the file' : IN_BROWSER); return; }
    setStatus('saving…');
    const write = async () => {
      const before = s.written;
      try {
        // Changed outside the editor since it last read or wrote the file (an agent, while this diagram was in another
        // tab or before the watcher's next look): the file wins, as on Reconnect, and the edit is kept as one the file
        // lacks: the ✕ asks, and the watcher loads the file when this diagram is on the canvas, with the edit one undo
        // away. Writing would drop the outside change unseen. A change loaded from disk since this edit (while this
        // save waited, queued behind another or read the file) stops it too: the text is older than the file's.
        // (A change in the moment between this look and the write, or within one tick of the file's clock, is not seen.)
        const disk = await file.getFile();
        const outside = disk.lastModified !== s.fileMod && (await disk.text()) !== before;
        if ((s.loads ?? 0) !== loads) return;
        if (outside) {
          s.unsaved = { message: `${file.name} changed outside the editor`, outside: true };
          setStatus('could not save: ' + s.unsaved.message); // the message names the file
          return;
        }
        s.written = text; // before the write ends, so the watcher does not take the editor's own write for an outside one
        s.fileMod = await files.writeHandle(file, text);
        s.unsaved = undefined;
        if (s === io.current) setStatus('saved');
        // the browser's copy keeps what the file now has, or after a reload this diagram would seem to have edits the
        // file lacks; quietly, as the file is saved and the status should say so
        const d = s === io.current ? live.current : [...docs.current.values()].find((x) => x.io === s);
        if (d) { docs.current.set(d.id, { ...d }); ws.putDoc(toStored(d)).catch(() => {}); }
      } catch (e) {
        // the file keeps what it had: the watcher must not take that for a change made outside the editor, and the ✕
        // asks before the only copy of the edit goes (askClose)
        const message = (e as Error).message;
        s.written = before; s.unsaved = { message, outside: false };
        // said on the diagram on the canvas too, naming the file, and again when its own diagram comes back (statusOf)
        setStatus(s === io.current ? 'could not save: ' + message : `could not save ${file.name}: ${message}`);
      }
    };
    const run = () => {
      waiting.current.delete(s);
      const done = (saving.current.get(s) ?? Promise.resolve()).then(write).catch(() => {});
      saving.current.set(s, done);
      return done;
    };
    waiting.current.set(s, { timer: window.setTimeout(run, 250), run });
  }, []);

  const commit = useCallback((next: string, keepSel?: string[]) => {
    const prev = srcRef.current;
    setDraft(null);
    if (prev === null || next === prev) return;
    next = ops.dropCanvasSize(next); // an edit also clears the page size older files carry
    hist.current.past.push(prev);
    if (hist.current.past.length > 200) hist.current.past.shift();
    hist.current.future = [];
    srcRef.current = next;
    setSrcState(next);
    if (keepSel) setSel(keepSel);
    save(next);
  }, [save]);

  const undo = useCallback((redo: boolean) => {
    const h = hist.current, from = redo ? h.future : h.past, to = redo ? h.past : h.future;
    const prev = srcRef.current;
    if (!from.length || prev === null) return;
    to.push(prev);
    const next = from.pop()!;
    srcRef.current = next; setSrcState(next); setDraft(null); save(next);
  }, [save]);

  // ---- open diagrams (tabs) -----------------------------------------------
  const statusOf = (s: Io) => (s.file ? (s.unsaved ? 'could not save: ' + s.unsaved.message : 'saved') : s.pending ? 'not connected to the file' : IN_BROWSER);

  // Put a diagram on the canvas. The one there before must already be stashed in `docs`.
  const show = useCallback((d: Doc) => {
    hist.current = d.hist; io.current = d.io; srcRef.current = d.src;
    setDocId(d.id); setSrcState(d.src); setDraft(null); setLookSrc(d.lookSrc); setName(d.name); setCarriedIcons(d.carried);
    setView(d.view); setFolderFiles(d.folderFiles); setTrail(d.trail); setLinkAsk(null); setSel([]); setEditing(null); setRenaming(null); setStatus(statusOf(d.io));
  }, []);
  const stash = () => { if (live.current) docs.current.set(live.current.id, { ...live.current }); };

  // Open text in a new tab, or in place of the current one (`replace`, or when that is a blank untouched canvas;
  // one undone to blank still has its drawing to redo).
  // The caller sets io.current for the new diagram first.
  const load = useCallback((text: string, lookText: string | null, label: string, opt: { replace?: boolean; carried?: Record<string, string>; trail?: ws.Crumb[]; kept?: { hist: History; view?: ws.View } } = {}) => {
    const cur = live.current;
    const reuse = !!cur && (opt.replace || (text !== BLANK && cur.src === BLANK && !cur.hist.past.length && !cur.hist.future.length && !cur.io.file && !cur.io.pending));
    const sc = buildScene(text, lookText != null ? parseLook(lookText) : null);
    const taken = new Set([...docs.current.values()].filter((d) => !(reuse && d.id === cur!.id)).map((d) => d.name));
    let unique = label;
    for (let n = 2; taken.has(unique); n++) unique = `${label} ${n}`;
    if (cur && !reuse) stash();
    const d: Doc = {
      id: reuse ? cur!.id : ws.newId(), name: unique, src: text, lookSrc: lookText, carried: opt.carried ?? {}, io: io.current, hist: opt.kept?.hist ?? { past: [], future: [] },
      view: opt.kept?.view ?? fitView(sc, false), folderFiles: io.current.folder?.files ?? [], trail: opt.trail,
    };
    docs.current.set(d.id, d);
    if (!reuse) setTabs((t) => [...t, d.id]);
    if (!opt.kept?.view) fitOnShow.current = d.id;
    show(d);
  }, [show]);

  const switchTo = (id: string) => {
    const d = docs.current.get(id);
    if (id === live.current?.id || !d) return; // (text being edited is finished by the textarea losing focus)
    stash();
    show(d);
  };

  // The ✕ on a tab. Closing deletes the browser's copy, so a diagram whose only copy that is asks first, in a box above
  // the ✕ (`anchor`; the browser's own confirm opens at the top of the page, far from the tabs at the bottom): one
  // kept only in this browser; one saved to a file but waiting to reconnect to it, with edits the file lacks
  // (Reconnect writes them); one connected to its file whose last write failed; and one lent by `fastdraw open`
  // before a reload, which can no longer reach its file. A connected diagram's waiting save is made first (flush),
  // so a write that fails or a file changed outside the editor is known before it is decided.
  // `n` counts the asks, so pressing the ✕ again opens the box afresh, Cancel focused.
  const [closing, setClosing] = useState<{ id: string; anchor: HTMLElement; why: 'browser' | 'unsaved' | 'failed' | 'outside' | 'served'; error?: string; src: string; n: number } | null>(null);
  const askClose = async (id: string, anchor: HTMLElement) => {
    if (id === docId) stash();
    const first = docs.current.get(id);
    if (!first) return;
    // a save still waiting is made now: whether it lands decides the question (a write that fails, or a file changed
    // outside the editor, leaves an edit the file lacks)
    await flush(first.io);
    const d = docs.current.get(id);
    if (!d) return;
    // a handle lent by `fastdraw open` comes back from the browser's storage without its methods: it cannot reconnect,
    // and whether its last write reached the file is not known (a reload can cut a write short, after `written` was
    // set), so it always asks. A folder or file diagram waiting to reconnect goes by `written`, which a failed write
    // puts back (save): Reconnect compares it with the file and writes what the file lacks.
    const lost = !!d.io.pending && typeof d.io.pending.file.getFile !== 'function';
    const why = !d.io.file && !d.io.pending ? (d.src !== BLANK ? 'browser' : null)
      : lost ? 'served'
      : d.io.pending ? (d.src !== d.io.written ? 'unsaved' : null)
      : d.io.unsaved && d.src !== d.io.written ? (d.io.unsaved.outside ? 'outside' : 'failed') : null;
    // the error and the text as they were when asked: the watcher may load the file over the text while the box is open
    if (why) setClosing((c) => ({ id, anchor, why, error: d.io.unsaved?.message, src: d.src, n: (c?.n ?? 0) + 1 }));
    else closeLatest.current(id); // the tabs as they are now, after the wait
  };
  const closeLatest = useRef((_: string) => {});
  const closeNow = (id: string) => {
    if (id === docId) stash();
    setClosing(null);
    if (!docs.current.has(id)) return;
    docs.current.delete(id);
    ws.removeDoc(id);
    const i = tabs.indexOf(id), rest = tabs.filter((t) => t !== id);
    setTabs(rest);
    if (id !== docId) return;
    const next = rest[Math.min(i, rest.length - 1)];
    if (next) { show(docs.current.get(next)!); return; }
    hist.current = { past: [], future: [] }; io.current = { fileMod: 0, lookMod: 0, written: '' }; srcRef.current = null;
    setSrcState(null); setDocId(null); setStatus('');
  };
  closeLatest.current = closeNow;

  const rename = (id: string, value: string) => {
    setRenaming(null);
    const v = value.trim(), d = docs.current.get(id);
    if (!v || !d || v === d.name) return;
    d.name = v;
    if (id === docId) setName(v);
    else ws.putDoc(toStored(d)).catch(() => {});
  };

  // Keep every change in the browser, so a reload brings it back.
  const toStored = (d: Doc): ws.StoredDoc => ({
    id: d.id, name: d.name, src: d.src, look: d.lookSrc, carried: d.carried, view: d.view, past: d.hist.past, future: d.hist.future,
    file: d.io.file ?? d.io.pending?.file, lookFile: d.io.look ?? d.io.pending?.look, folder: d.io.folder, path: d.io.path, trail: d.trail, written: d.io.written, updated: 0,
  });
  const handed = useRef<string | null>(null); // a diagram a link brought, until it is stored
  const persist = useCallback(() => {
    const d = live.current;
    if (!d) return;
    docs.current.set(d.id, { ...d });
    ws.putDoc(toStored(d)).then(() => {
      if (handed.current === null || d.src !== handed.current) return;
      addReceived(d.src);
      handed.current = null;
    }).catch((e) => setStatus('could not keep a copy in this browser: ' + (e as Error).message));
  }, []);
  useEffect(() => { if (ready) persist(); }, [ready, docId, src, lookSrc, name, carriedIcons, persist]);
  useEffect(() => {
    if (!ready) return;
    const t = window.setTimeout(persist, 400);
    return () => window.clearTimeout(t);
  }, [ready, view, persist]);
  useEffect(() => { if (ready) ws.putTabs(tabs, docId); }, [ready, tabs, docId]);
  const tabsRef = useRef(tabs); tabsRef.current = tabs;
  useEffect(() => {
    // when the page goes away: the last moment's view, and the tab choice in case its own write has not run yet
    const flush = () => { if (!live.current) return; persist(); ws.putTabs(tabsRef.current, live.current.id); };
    window.addEventListener('pagehide', flush);
    return () => window.removeEventListener('pagehide', flush);
  }, [persist]);

  // Bring back the diagrams that were open before the reload.
  useEffect(() => {
    (async () => {
      const { docs: kept, active } = await ws.loadAll();
      for (const k of kept) {
        docs.current.set(k.id, {
          id: k.id, name: k.name, src: k.src, lookSrc: k.look, carried: k.carried ?? {}, view: k.view, hist: { past: k.past ?? [], future: k.future ?? [] },
          io: { fileMod: 0, lookMod: 0, written: k.written ?? '', folder: k.folder, path: k.path, pending: k.file ? { file: k.file, look: k.lookFile } : undefined },
          folderFiles: k.folder?.files ?? [], trail: k.trail,
        });
      }
      if (kept.length) {
        setTabs(kept.map((k) => k.id));
        show(docs.current.get(active && docs.current.has(active) ? active : kept[kept.length - 1].id)!);
      }
      setReady(true);
    })();
  }, [show]);

  // A diagram kept from before the reload that belongs to a file: write to the file again once allowed.
  // Whichever side changed since the last save wins, and the other stays one undo away.
  const reconnect = useCallback(async (ask: boolean) => {
    const s = io.current, p = s.pending;
    if (!p) return;
    const ok = ask ? await files.askAccess(s.folder?.root ?? p.file) : await files.hasAccess(s.folder?.root ?? p.file);
    if (s !== io.current) return; // another tab was opened meanwhile
    if (!ok) { setStatus('not connected to the file'); return; }
    if (ask && !s.folder && p.look) await files.askAccess(p.look);
    try {
      const { text, modified } = await files.readHandle(p.file);
      if (s !== io.current) return;
      s.pending = undefined; s.file = p.file; s.look = p.look; s.fileMod = modified;
      const mine = srcRef.current ?? '';
      if (text === mine) { s.written = text; setStatus('saved'); }
      else if (text === s.written) save(mine); // only this copy changed: the reload came before the write finished
      else {
        hist.current.past.push(mine); hist.current.future = [];
        s.loads = (s.loads ?? 0) + 1;
        s.written = text; srcRef.current = text; setSrcState(text); setDraft(null);
        setStatus('updated from disk');
      }
      if (s.look) { try { const r = await files.readHandle(s.look); if (s !== io.current) return; s.lookMod = r.modified; setLookSrc(r.text); } catch { s.look = undefined; } }
    } catch {
      if (s !== io.current) return;
      s.pending = undefined;
      setStatus(`${p.file.name} could not be read, so this copy is ${IN_BROWSER}`);
      persist();
    }
  }, [save, persist]);
  useEffect(() => { if (ready && io.current.pending) reconnect(false); }, [ready, docId, reconnect]);

  // ---- opening ------------------------------------------------------------
  // Whether the file was there. A diagram left for another in the same tab keeps its undo history and view until the tab
  // is closed, so going into a box and back changes nothing.
  const left = useRef(new Map<string, { src: string; hist: History; view: ws.View; win: string }>());
  const win = () => `${innerWidth}x${innerHeight}`; // a view is for the window it was in
  const openPath = useCallback(async (folder: files.Folder, path: string, replace = false, trail?: ws.Crumb[]): Promise<boolean> => {
    // In place of the diagram on the canvas only when its file has all its edits: its waiting save is made first, and
    // one that did not land (a failed write, a file changed outside the editor) opens the pick in a new tab instead.
    const cur = io.current;
    if (replace) { await flush(cur); if (cur.unsaved && srcRef.current !== cur.written) replace = false; }
    const h = await files.resolveIn(folder.root, path);
    if (!h) return false;
    const { text, modified } = await files.readHandle(h);
    const lp = lookPath(text);
    const lh = lp && !isWebLook(lp) && lp.toLowerCase().endsWith('.look') ? await files.resolveIn(folder.root, files.dirOf(path) + lp) : null;
    const lr = lh ? await files.readHandle(lh) : null;
    const was = live.current;
    if (replace && was?.io.path) left.current.set(`${was.id} ${was.io.path}`, { src: was.src, hist: was.hist, view: was.view, win: win() });
    const kept = replace && trail && was ? left.current.get(`${was.id} ${path}`) : undefined;
    io.current = { file: h, look: lh ?? undefined, fileMod: modified, lookMod: lr?.modified ?? 0, written: text, folder, path };
    load(text, lr?.text ?? null, path, { replace, trail, kept: kept?.src === text ? { hist: kept.hist, view: kept.win === win() ? kept.view : undefined } : undefined });
    return true;
  }, [load, flush]);

  const openFolder = useCallback(async () => {
    try {
      const opfs = new URLSearchParams(location.search).has('opfs');
      const folder = opfs ? await files.scanFolder(await navigator.storage.getDirectory()) : await files.pickFolder();
      io.current = { fileMod: 0, lookMod: 0, written: '', folder };
      if (folder.files.length) await openPath(folder, folder.files[0]);
      else setStatus('no .fdraw files in that folder');
    } catch { /* picker cancelled */ }
  }, [openPath]);

  // ---- boxes that open another diagram (opens=) ----------------------------
  // linkAsk: the box pressed, when its diagram cannot be reached: no folder is open here, or the file is not in it
  const [linkAsk, setLinkAsk] = useState<{ id: string; why: 'folder' | 'missing' | 'served' | 'several' } | null>(null);
  const goTo = async (id: string) => {
    const s = scene.shapes.find((x) => x.id === id), rel = s && opensOf(s);
    if (!s || !rel) return;
    const { folder, path } = io.current;
    if (!folder || !path) { setLinkAsk({ id, why: 'folder' }); return; }
    const to = files.pathFrom(path, rel), way = trail ?? [{ path, name: path.replace(/^.*\//, '').replace(/\.fdraw$/i, '') }];
    // a box that opens a diagram already on the way goes back to it
    const seen = way.findIndex((c) => c.path === to);
    const next = to === null ? null : seen >= 0 ? way.slice(0, seen + 1) : [...way, { path: to, name: crumbName(s) }];
    if (!next || !(await openPath(folder, to!, true, next))) setLinkAsk({ id, why: served.isServed(folder.root) ? 'served' : 'missing' });
  };
  const goBack = async (i: number) => {
    const { folder } = io.current;
    if (!folder || !trail) return;
    if (!(await openPath(folder, trail[i].path, true, trail.slice(0, i + 1)))) setStatus(`${trail[i].path} is not in the folder any more`);
  };
  // The folder picked for a diagram opened on its own: found there by its file, or by its name when it has none (it came
  // in a link or as text), then through the box. Of several with that name only the one with this very text counts:
  // a guess would send the next edits to another copy.
  const goWithFolder = async (id: string) => {
    const s = scene.shapes.find((x) => x.id === id), rel = s && opensOf(s);
    if (!s || !rel) return;
    let folder: files.Folder;
    try { folder = new URLSearchParams(location.search).has('opfs') ? await files.scanFolder(await navigator.storage.getDirectory()) : await files.pickFolder(); } catch { return; } // picker cancelled
    const own = (io.current.file?.name ?? io.current.pending?.file.name ?? name).replace(/^.*\//, '').replace(/(\.fdraw)?$/i, '.fdraw');
    const file = io.current.file, at = file && typeof folder.root.resolve === 'function' ? await folder.root.resolve(file).catch(() => null) : null;
    let mine = (at ? [at.join('/')] : folder.files.filter((f) => f.replace(/^.*\//, '') === own)).map((f) => ({ f, to: files.pathFrom(f, rel) })).filter((x) => x.to && folder.files.includes(x.to));
    if (mine.length > 1) {
      const texts = await Promise.all(mine.map(async (x) => { const h = await files.resolveIn(folder.root, x.f); return h && (await files.readHandle(h)).text; }));
      mine = mine.filter((_, i) => texts[i] === srcRef.current);
      if (mine.length !== 1) { setLinkAsk({ id, why: 'several' }); return; }
    }
    const here = mine[0];
    // not in the folder under that name (it came in a link): the one file there that the box can mean
    const same = folder.files.filter((f) => f.replace(/^.*\//, '') === rel.replace(/^.*\//, ''));
    const to = here?.to ?? (!at && same.length === 1 ? same[0] : null);
    if (!to) { setLinkAsk({ id, why: !at && same.length > 1 ? 'several' : 'missing' }); return; }
    const last = { path: to, name: crumbName(s) };
    setLinkAsk(null);
    await openPath(folder, to, false, here ? [{ path: here.f, name: own.replace(/\.fdraw$/i, '') }, last] : [last]);
  };

  // Opened by `fastdraw open` on this computer: the folder it lends, at the diagram it names.
  // The link is taken out of the address bar so a reload does not open a second tab of it.
  const servedOnce = useRef(false);
  useEffect(() => {
    if (!ready || servedOnce.current) return;
    servedOnce.current = true;
    const link = served.servedLink(location.search, location.hash);
    if (!link) return;
    history.replaceState(null, '', location.pathname);
    (async () => {
      try {
        const folder = await files.scanFolder(await served.openServed(link.base));
        // the diagram the link names, never another one: opening a different file would save edits into it
        const path = link.open ? (folder.files.includes(link.open) ? link.open : null) : folder.files[0];
        if (!path) { setStatus(link.open ? `\`fastdraw open\` is not sharing ${link.open}; run it again for that diagram` : 'no .fdraw files are shared'); return; }
        io.current = { fileMod: 0, lookMod: 0, written: '', folder };
        await openPath(folder, path);
      } catch {
        setStatus('could not reach `fastdraw open` on this computer; run it again');
      }
    })();
  }, [ready, openPath]);

  const openFile = useCallback(async () => {
    try {
      if (!files.hasFileAccess) {
        const picked = await files.pickUpload('.fdraw,.look,.png,.svg', true);
        const d = picked.find((f) => !f.name.endsWith('.look')), l = picked.find((f) => f.name.endsWith('.look'));
        if (d && (await openBlob(d)) && l) setLookSrc(await l.text());
        return;
      }
      const h = await files.pickFile('diagram');
      if (/\.(png|svg)$/i.test(h.name)) { await openBlob(await h.getFile()); return; }
      for (const d of [...docs.current.values()]) if (await files.sameFile(d.io.file ?? d.io.pending?.file, h)) { switchTo(d.id); return; }
      await files.ensureWritable(h);
      const { text, modified } = await files.readHandle(h);
      io.current = { file: h, fileMod: modified, lookMod: 0, written: text };
      load(text, null, h.name);
    } catch { /* picker cancelled */ }
  }, [load]);

  // Open a dropped or uploaded file in memory: a diagram, a look, or an exported image carrying its source.
  const openBlob = useCallback(async (f: File): Promise<boolean> => {
    const lower = f.name.toLowerCase();
    if (lower.endsWith('.look')) { setLookSrc(await f.text()); return true; }
    let diagram: string | null = null, lookText: string | null | undefined, carried: Record<string, string> = {};
    if (lower.endsWith('.png')) { const p = extractPng(new Uint8Array(await f.arrayBuffer())); if (p) { diagram = p.diagram; lookText = p.look; carried = p.icons ?? {}; } }
    else if (lower.endsWith('.svg')) { const p = extractSvg(await f.text()); if (p) { diagram = p.diagram; lookText = p.look; carried = p.icons ?? {}; } }
    else diagram = await f.text();
    if (diagram === null) { setStatus(`${f.name} was not exported from FastDraw, so it has no diagram inside`); return false; }
    io.current = { fileMod: 0, lookMod: 0, written: '' };
    // the carried icons are checked again, name by name, before use
    load(diagram, lookText ?? null, f.name.replace(/\.(png|svg)$/i, '.fdraw'), { carried: carried && typeof carried === 'object' ? carried : {} });
    return true;
  }, [load]);

  const chooseLook = useCallback(async () => {
    try {
      if (!files.hasFileAccess) { const [f] = await files.pickUpload('.look', false); if (f) setLookSrc(await f.text()); return; }
      const h = await files.pickFile('look');
      const r = await files.readHandle(h);
      io.current.look = h; io.current.lookMod = r.modified;
      setLookSrc(r.text);
    } catch { /* cancelled */ }
  }, []);

  // A blank canvas in the built-in look, in a new tab, kept in this browser.
  // A template is a finished example in the built-in look, opened the same way.
  const newDiagram = (text = BLANK, label = 'untitled') => {
    io.current = { fileMod: 0, lookMod: 0, written: '' };
    setTemplatesOpen(false);
    load(text, null, label);
  };
  const templateDialog = !LOCAL && templatesOpen && <TemplateDialog onClose={() => setTemplatesOpen(false)} onPick={(t) => newDiagram(t.text, t.kind)} />;

  // `?kind=swimlane`, from the examples on the website: open that kind's template as a new diagram.
  const kindOnce = useRef(false);
  useEffect(() => {
    if (!ready || kindOnce.current) return;
    kindOnce.current = true;
    const q = new URLSearchParams(location.search), kind = q.get('kind');
    // `?from=site`: the diagram that was open in the small editor on the home page, handed over in this tab
    if (q.get('from') === 'site') {
      history.replaceState(null, '', location.pathname + location.hash);
      try {
        const o = JSON.parse(sessionStorage.getItem('fastdraw-from-site') ?? 'null');
        sessionStorage.removeItem('fastdraw-from-site');
        if (o && typeof o.text === 'string') { handed.current = o.text; newDiagram(o.text, typeof o.name === 'string' ? o.name.replace(/\.fdraw$/, '') : 'diagram'); }
      } catch { /* nothing was handed over: the editor opens as usual */ }
      return;
    }
    // the local editor has no templates
    if (!kind || LOCAL) return;
    history.replaceState(null, '', location.pathname + location.hash);
    const t = TEMPLATES.find((x) => x.kind === kind);
    if (t) newDiagram(t.text, t.kind);
  });

  // `#fdraw=...`, from "Open in FastDraw" on a diagram embedded in another site: that diagram (and its look
  // file, when it has its own) as a new diagram kept in this browser. The hash is cleared so a reload does not
  // open it twice.
  const sharedOnce = useRef(false);
  useEffect(() => {
    if (!ready || sharedOnce.current) return;
    sharedOnce.current = true;
    const data = sharedInHash(location.hash);
    if (data === null) return;
    history.replaceState(null, '', location.pathname + location.search);
    decodeShared(data).then((d) => {
      if (!d) { setStatus('the link to this diagram is incomplete, so it could not be opened'); return; }
      io.current = { fileMod: 0, lookMod: 0, written: '' };
      handed.current = d.text;
      load(d.text, d.look?.text ?? null, d.name.replace(/\.fdraw$/i, '') || 'diagram', { carried: d.icons ?? {} });
    });
  }, [ready, load]);

  const openDemo = (text: string, label: string) => {
    io.current = { fileMod: 0, lookMod: 0, written: '' };
    load(text, null, label + ' (example)');
  };

  // dropping a file anywhere on the page opens it
  useEffect(() => {
    const over = (e: DragEvent) => { if (e.dataTransfer?.types.includes('Files')) e.preventDefault(); };
    const drop = (e: DragEvent) => { const f = e.dataTransfer?.files?.[0]; if (f) { e.preventDefault(); openBlob(f); } };
    window.addEventListener('dragover', over); window.addEventListener('drop', drop);
    return () => { window.removeEventListener('dragover', over); window.removeEventListener('drop', drop); };
  }, [openBlob]);

  // notice changes made outside the editor (an agent rewriting the file)
  useEffect(() => {
    const t = window.setInterval(async () => {
      const s = io.current;
      if (drag.current) return;
      try {
        // another diagram may come onto the canvas while a file is read: what was read is this one's, not that one's
        if (s.file) {
          const f = await s.file.getFile();
          if (s !== io.current) return;
          if (f.lastModified !== s.fileMod) {
            const text = await f.text();
            if (s !== io.current) return; // and the change stays unread (fileMod is not taken), for when it comes back
            s.fileMod = f.lastModified;
            if (text !== srcRef.current && text !== s.written) {
              if (srcRef.current !== null) hist.current.past.push(srcRef.current);
              hist.current.future = [];
              // the file's text wins: a write of this diagram still waiting would put the older text back over it,
              // and that text is one undo away already
              window.clearTimeout(waiting.current.get(s)?.timer);
              waiting.current.delete(s);
              s.loads = (s.loads ?? 0) + 1;
              s.written = text; s.unsaved = undefined; srcRef.current = text; setSrcState(text); setDraft(null); setEditing(null);
              setStatus('updated from disk');
            }
          }
        }
        if (s.look) {
          const f = await s.look.getFile();
          if (s !== io.current || f.lastModified === s.lookMod) return;
          const text = await f.text();
          if (s !== io.current) return;
          s.lookMod = f.lastModified; setLookSrc(text); setStatus('look updated from disk');
        }
      } catch { /* file moved or permission lost; keep working in memory */ }
    }, 1000);
    return () => window.clearInterval(t);
  }, []);

  // drop selection entries that no longer exist
  useEffect(() => {
    const alive = sel.filter((id) => ops.find(scene, id));
    if (alive.length !== sel.length) setSel(alive);
  }, [scene, sel]);

  // ---- geometry helpers ---------------------------------------------------
  const world = (e: { clientX: number; clientY: number }): Pt => {
    const r = svgRef.current!.getBoundingClientRect();
    return { x: (e.clientX - r.left - view.x) / view.k, y: (e.clientY - r.top - view.y) / view.k };
  };
  const shapeAt = (sc: Scene, p: Pt) =>
    [...sc.shapes].reverse().find((s) => { const q = ops.toLocal(s, p); return !s.back && !isStroke(s) && q.x >= s.x && q.x <= s.x + s.w && q.y >= s.y && q.y <= s.y + s.h; });
  // What a connector end dropped at p should attach to: a shape, a point on a straight line, or a free point.
  const attachAt = (sc: Scene, p: Pt, not?: string): string => {
    const s = shapeAt(sc, p);
    if (s) {
      // on a table, a row that has an id takes the arrow; anywhere else the whole table does
      const q = ops.toLocal(s, p), row = s.rows?.find((r) => r.id && q.y >= r.y && q.y <= r.y + r.h);
      return row ? `${s.id}.${row.id}` : s.id;
    }
    for (const c of sc.conns) {
      if (c.id === not || c.pts.length !== 2 || c.head || c.id.startsWith('_')) continue;
      const [a, b] = c.pts;
      if (a.x === b.x && Math.abs(p.x - a.x) <= 6 && p.y >= Math.min(a.y, b.y) && p.y <= Math.max(a.y, b.y)) return `${c.id}@${snap(p.y)}`;
      if (a.y === b.y && Math.abs(p.y - a.y) <= 6 && p.x >= Math.min(a.x, b.x) && p.x <= Math.max(a.x, b.x)) return `${c.id}@${snap(p.x)}`;
    }
    return `${snap(p.x)},${snap(p.y)}`;
  };

  // the area an edit covers: the element, a line's label (or where a new one would go), a free text
  const editBox = (sc: Scene, id: string, entry?: string): Box | null => {
    const e = ops.find(sc, id);
    if (!e) return null;
    if (entry?.startsWith('cell:') && e.kind === 'shape') return cellBox(e.el, entry);
    if (entry !== undefined && e.kind === 'shape' && e.el.shape !== 'legend') {
      // a tag sits in the top band; a second line anywhere in the shape, as it moves while the text grows
      const s = e.el;
      return entry === 'tag' ? { x: s.x, y: s.y, w: s.w, h: 24 } : { x: s.x, y: s.y, w: s.w, h: s.h };
    }
    if (entry !== undefined && e.kind === 'shape') {
      const lg = legendParts(e.el).find((x) => x.key === entry);
      return lg ? lg.box : null;
    }
    if (e.kind === 'conn') {
      const l = (e.el as Conn).label;
      const mid = e.el.pts[Math.floor((e.el.pts.length - 1) / 2)], nx = e.el.pts[Math.floor((e.el.pts.length - 1) / 2) + 1];
      return l ? { x: l.x - 20, y: l.y - 6, w: l.w + 40, h: Math.max(24, l.h + 12) } : { x: (mid.x + nx.x) / 2 - 70, y: (mid.y + nx.y) / 2 - 26, w: 140, h: 24 };
    }
    const box = ops.boxOf(e);
    if (e.kind === 'shape' && e.el.shape === 'icon') {
      // an icon's text is its caption, edited where it is drawn
      const c = captionBox(e.el), w = Math.max((c?.w ?? 0) + 40, 140), cx = box.x + box.w / 2;
      return { x: cx - w / 2, y: box.y + box.h + 2, w, h: Math.max(24, (c?.h ?? 0) + 10) };
    }
    return e.kind === 'text' ? { x: box.x - 4, y: box.y - 4, w: Math.max(box.w + 40, 160), h: box.h + 10 } : box;
  };
  // A legend's editable texts: its heading and each entry's label, with the box each is drawn in.
  const legendParts = (s: Shape): { key: string; value: string; box: Box }[] => {
    const p = s.p, size = Number(p['item.size']) || 8.5, font = p['item.font'] ?? 'sans';
    const out = (s.legend ?? []).map((it) => {
      const w = measure(it.label, size, font, 400, 0);
      return { key: it.style, value: it.label, box: { x: it.x + it.sample + 2, y: it.baseline - size - 4, w: Math.max(w + 8, 48), h: size + 9 } };
    });
    if ((p.title ?? 'none') !== 'none') out.unshift({ key: 'title', value: p.title, box: { x: s.x - 4, y: s.y + 4, w: Math.max(measure(p.title, 8, 'mono', 400, 0.18) + 16, 64), h: 16 } });
    return out;
  };
  const startEdit = (id: string, at?: Pt) => {
    const e = ops.find(scene, id);
    if (!e || src === null) return;
    if (e.kind === 'shape' && e.el.shape === 'legend') {
      // one entry at a time: the one under the pointer, or the nearest to it
      const parts = legendParts(e.el);
      if (!parts.length) return;
      const q = at ?? { x: parts[0].box.x, y: parts[0].box.y };
      const dist = (b: Box) => Math.hypot(Math.max(b.x - q.x, 0, q.x - b.x - b.w), Math.max(b.y - q.y, 0, q.y - b.y - b.h));
      const pick = parts.reduce((a, b) => (dist(b.box) < dist(a.box) ? b : a));
      setEditing({ id, entry: pick.key, value: pick.value, box: pick.box });
      return;
    }
    if (e.kind === 'shape' && (e.el.shape === 'table' || isCard(e.el)) && at) {
      // a table's cell under the pointer is edited where it is drawn; its header edits the table's name
      const cell = cellAt(e.el, at);
      if (cell) { const [r, c] = cellIndex(cell); setEditing({ id, entry: cell, value: e.el.rows![r].cells[c] ?? '', box: cellBox(e.el, cell), had: e.el.rows![r].cells.length }); return; }
    }
    if (e.kind === 'shape' && at) {
      // a corner tag or a second line under the pointer is edited on its own, as the property it is
      const part = shapePartAt(e.el, at);
      if (part) { setEditing({ id, entry: part, value: e.el.p[part], box: editBox(scene, id, part)! }); return; }
    }
    setEditing({ id, value: ops.rawText(src, e), box: editBox(scene, id)! });
  };
  // Which of a shape's extra texts (its corner tag, its second line) is drawn under the point, if any.
  const shapePartAt = (s: Shape, at: Pt): 'tag' | 'sub' | null => {
    const g = bodyRef.current;
    if (!g || s.shape === 'legend') return null;
    const norm = (v: string) => v.replace(/\s+/g, ' ').trim().toLowerCase();
    const tag = s.p.tag ? norm(s.p.tag) : '', subs = s.p.sub ? s.p.sub.split('\n').map(norm).filter(Boolean) : [];
    if (!tag && !subs.length) return null;
    // a turned shape draws its texts in its own unturned frame: turn the point back into it
    const turn = turnOf(s.p);
    if (turn) at = turnPt(at, { x: s.x + s.w / 2, y: s.y + s.h / 2 }, -turn);
    for (const t of Array.from(g.querySelectorAll('text'))) {
      const bb = t.getBBox();
      if (at.x < bb.x - 3 || at.x > bb.x + bb.width + 3 || at.y < bb.y - 3 || at.y > bb.y + bb.height + 3) continue;
      if (bb.x < s.x - 2 || bb.x + bb.width > s.x + s.w + 2 || bb.y < s.y - 2 || bb.y + bb.height > s.y + s.h + 2) continue;
      const v = norm(t.textContent ?? '');
      if (tag && v === tag && bb.y < s.y + 24) return 'tag';
      if (subs.includes(v)) return 'sub';
    }
    return null;
  };
  // A table's cell as an edit entry, "cell:row:column" (both from 0), and back.
  // the gap between columns as the layout reads it: 0 is a gap of 0, not the default
  const gapOf = (s: Shape) => { const v = s.p['cell.gap']; return v === undefined || v === '' || isNaN(+v) ? 16 : +v; };
  const cellIndex = (entry: string) => entry.slice(5).split(':').map(Number) as [number, number];
  // The cell drawn under the point: rows below the header, the column whose band (half the gap either side)
  // holds the point. A one-cell row in a table of several columns runs across it, so it is always its cell 0.
  const cellAt = (s: Shape, at: Pt): string | null => {
    const rows = s.rows ?? [], cols = s.cols ?? [];
    const turn = turnOf(s.p);
    if (turn) at = turnPt(at, { x: s.x + s.w / 2, y: s.y + s.h / 2 }, -turn);
    const r = rows.findIndex((row) => row.kind !== 'rule' && at.y >= row.y && at.y < row.y + row.h);
    if (r < 0 || at.x < s.x || at.x > s.x + s.w) return null;
    // a card row is its text, and its value (the second text) when it has one and the point is in the right half
    // of the row's first line, the only line the value sits on; the lines a long row wraps onto are all its text
    if (isCard(s)) return `cell:${r}:${rows[r].cells.length > 1 && at.x > s.x + s.w / 2 && at.y < rows[r].y + (rows[r].lh ?? rows[r].h) ? 1 : 0}`;
    if (!cols.length) return null;
    const gap = gapOf(s), spans = cols.length > 1 && rows[r].cells.length === 1 && rows[r].kind !== 'head';
    let c = 0;
    if (!spans) cols.forEach((col, j) => { if (j && at.x >= s.x + col.x - gap / 2) c = j; });
    return `cell:${r}:${c}`;
  };
  // The box a cell is drawn in: its row's height, its column's band (a spanning row's is the whole width).
  const cellBox = (s: Shape, entry: string): Box => {
    const [r, c] = cellIndex(entry), row = s.rows?.[r], cols = s.cols ?? [];
    if (!row) return { x: s.x, y: s.y, w: s.w, h: s.h };
    // a card row's text runs from its left padding; a value has the right half
    if (isCard(s)) return c === 1 ? { x: s.x + s.w / 2, y: row.y, w: s.w / 2 - CARD_PAD, h: row.h } : { x: s.x + CARD_PAD, y: row.y, w: s.w - CARD_PAD * 2, h: row.h };
    const gap = gapOf(s), spans = cols.length > 1 && row.cells.length === 1 && row.kind !== 'head';
    const x0 = c === 0 ? s.x : s.x + cols[c].x - gap / 2, x1 = spans || c >= cols.length - 1 ? s.x + s.w : s.x + cols[c + 1].x - gap / 2;
    return { x: x0, y: row.y, w: x1 - x0, h: row.h };
  };
  // the source with the text being edited put in: a legend entry is a property, a table cell one cell of
  // its row, anything else its text
  const withEdit = (ed: NonNullable<Editing>, value: string, final: boolean): string | null => {
    const e = ops.find(scene, ed.id);
    if (!e || src === null) return null;
    if (ed.entry === undefined) return ops.editText(src, e, value);
    if (ed.entry.startsWith('cell:') && e.kind === 'shape') {
      const [r, c] = cellIndex(ed.entry), rows = e.el.rows ?? [];
      if (!rows[r]) return null;
      const specs: RowSpec[] = rows.map((x) => ({ id: x.id, kind: x.kind, cells: [...x.cells], vals: x.vals, p: x.p }));
      const cells = specs[r].cells, had = ed.had ?? rows[r].cells.length;
      while (cells.length <= c) cells.push('');
      cells[c] = value.replace(/\n/g, ' ');
      // a cell the row did not have, left empty, is not written as ""
      while (cells.length > had && cells[cells.length - 1] === '') cells.pop();
      return ops.setRows(src, scene, e.el, specs);
    }
    if (ed.entry === 'title') return ops.setProps(src, scene, [ed.id], 'title', value.trim() ? value : 'none');
    return ops.setProps(src, scene, [ed.id], ed.entry, final && !value.trim() ? null : value); // emptied: the entry goes
  };
  // while typing, the diagram is redrawn with the new text, so the element grows around it
  const typeEdit = (value: string) => {
    if (!editing || src === null) return;
    setEditing({ ...editing, value });
    const next = withEdit(editing, value, false);
    if (next !== null) setDraft(next);
  };
  const finishEdit = (ok: boolean) => {
    const ed = editing;
    setEditing(null);
    setDraft(null);
    if (!ed || !ok || src === null) return;
    const e = ops.find(scene, ed.id);
    if (!e) return;
    if (e.kind === 'text' && ed.value.trim() === '') commit(ops.deleteElements(src, scene, [ed.id]), []);
    else { const next = withEdit(ed, ed.value, true); if (next !== null) commit(next); }
  };

  // ---- pointer handling ---------------------------------------------------
  const onDown = (e: React.PointerEvent) => {
    if (src === null) return;
    // A panel field commits when it loses focus, to the selected element. The press below may select another
    // one first, and the browser moves focus only after it: let go of the field now, while it still shows its own.
    const typing = document.activeElement;
    if (typing instanceof HTMLElement && typing.closest('.panel')) typing.blur();
    if (editing) finishEdit(true);
    setMenuOpen(false); setZoomOpen(false); setCtx(null);
    if (srcRef.current !== src) {
      // a field (the panel's or the one on the canvas) committed, so this handler's text is the one before the
      // commit: a drag, a drawing or a pan started from it would undo the typing on release. A left press with
      // the select tool selects what it lands on; any other press only commits.
      if (e.button !== 0 || tool !== 'select') return;
      // The canvas under the pointer, and the selection, name elements by the text drawn before the commit. An element
      // written without an id is named by its line (_c7): when the commit moved statements (a row emptied, a text
      // cleared, a canvas line dropped), that name may belong to a neighbour now. It counts only while as many
      // statements start on the same lines up to and including its own; a field commit rewrites statements in place,
      // so the one just edited keeps its name. A press it does not count for selects nothing, so a Delete or a colour
      // that follows reaches nothing rather than the wrong element.
      const was = parseStatements(draft ?? src).map((st) => st.line), now = parseStatements(srcRef.current ?? '').map((st) => st.line);
      const same = (x: string) => {
        const l = LINE_NAMED.exec(x), i = l ? was.indexOf(+l[1]) : 0;
        return !l || (i >= 0 && was.length === now.length && was.slice(0, i + 1).every((n, k) => now[k] === n));
      };
      const t = e.target as Element, hit = t.closest('[data-id]')?.getAttribute('data-id') ?? t.getAttribute('data-zone');
      const id = hit && same(hit) ? hit : null;
      const grp = id ? (e.altKey ? [id] : ops.withGroups(scene, [id]).filter(same)) : [];
      // from the selection as the commit left it, not as this handler saw it, less the names that moved
      setSel((cur) => { const kept = cur.filter(same); return e.shiftKey ? (id && kept.includes(id) ? kept.filter((s) => !grp.includes(s)) : [...new Set([...kept, ...grp])]) : grp; });
      // it still counts as a first click, so a second press opens the next element's text (on the committed text, by then)
      if (id && !e.shiftKey) lastClick.current = { id, t: e.timeStamp };
      return;
    }
    if (e.button === 2) return;
    // Ctrl or Cmd with a click anywhere on a box that opens a diagram (opens=) goes in, as a click on its cards does
    if (e.button === 0 && (e.ctrlKey || e.metaKey) && tool === 'select' && !LOCAL) {
      const t = e.target as Element, id = t.closest('[data-id]')?.getAttribute('data-id') ?? t.getAttribute('data-zone'), s = scene.shapes.find((x) => x.id === id);
      if (s && opensOf(s)) { e.preventDefault(); goTo(s.id); return; }
    }
    const p = world(e);
    const t = e.target as Element;
    (e.currentTarget as Element).setPointerCapture(e.pointerId);
    if (e.button === 1 || space.current || (tool === 'hand' && e.button === 0)) { drag.current = { type: 'pan', sx: e.clientX, sy: e.clientY, vx: view.x, vy: view.y }; return; }
    if (e.button !== 0) return;
    if (tool === 'arrow' || tool === 'line' || tool.startsWith('conn:')) {
      const style = tool.startsWith('conn:') ? tool.slice(5) : undefined;
      const sp = style ? scene.look.styles.get(style)?.props : undefined;
      const plain = sp ? sp.head === 'none' || sp.route === 'straight' : tool === 'line';
      drag.current = { type: 'conn', op: plain ? '--' : '->', from: attachAt(scene, p), start: p, style };
      return;
    }
    if (tool === 'freehand') { drag.current = { type: 'free', pts: [p] }; setInk([p]); return; }
    if (tool !== 'select') { drag.current = { type: 'draw', style: tool.replace(/^style:/, ''), start: p, base: src }; return; }
    const handle = t.getAttribute('data-handle'), end = t.getAttribute('data-end');
    if (handle || end || t.hasAttribute('data-seg')) lastClick.current = { id: '', t: 0 }; // a press on a handle never counts towards a double-click
    if (t.hasAttribute('data-rotate') && sel.length === 1) {
      const e0 = ops.find(scene, sel[0]);
      if (e0 && e0.kind !== 'conn') {
        lastClick.current = { id: '', t: 0 };
        const { b, t: t0 } = ops.frameOf(e0), c = { x: b.x + b.w / 2, y: b.y + b.h / 2 };
        drag.current = { type: 'rotate', id: sel[0], base: src, scene, c, a0: Math.atan2(p.y - c.y, p.x - c.x) * 180 / Math.PI, t0 };
        return;
      }
    }
    if (handle && sel.length === 1) {
      // remember where on the handle the press landed, so the corner does not jump to the pointer
      // (on a turned shape, measured in the shape's own frame)
      const s0 = ops.find(scene, sel[0]);
      const q = s0?.kind === 'shape' ? ops.toLocal(s0.el, p) : p;
      const cx = s0 && s0.kind !== 'conn' ? s0.el.x + (handle.includes('w') ? 0 : s0.el.w) : q.x, cy = s0 && s0.kind !== 'conn' ? s0.el.y + (handle.includes('n') ? 0 : s0.el.h) : q.y;
      drag.current = { type: 'resize', id: sel[0], corner: handle, base: src, scene, dx: cx - q.x, dy: cy - q.y }; return;
    }
    const vertex = t.getAttribute('data-vertex');
    if (vertex !== null && sel.length === 1) { lastClick.current = { id: '', t: 0 }; drag.current = { type: 'vertex', id: sel[0], index: +vertex, base: src, scene }; return; }
    if (end && sel.length === 1) { drag.current = { type: 'end', id: sel[0], which: end as 'a' | 'b', base: src, scene }; return; }
    const seg = t.getAttribute('data-seg');
    if (seg !== null && sel.length === 1) { drag.current = { type: 'seg', id: sel[0], index: +seg, base: src, scene }; return; }
    const lab = t.getAttribute('data-label');
    // within 450ms of the last click, by the presses' own times; never before it (a time from another clock)
    const soon = (t0: number) => e.timeStamp - t0 >= 0 && e.timeStamp - t0 < 450;
    const again = (id: string) => lastClick.current.id === id && soon(lastClick.current.t) && !e.shiftKey;
    if (lab && sel.length === 1 && sel[0] === lab && !again(lab)) {
      const c = scene.conns.find((x) => x.id === lab);
      // the press counts as a click too, so a second one straight after edits the label instead of dragging it again
      if (c?.label) { lastClick.current = { id: lab, t: e.timeStamp }; drag.current = { type: 'label', id: lab, base: src, scene, dx: c.label.cx - p.x, dy: c.label.baseline - p.y }; return; }
    }
    const id = t.closest('[data-id]')?.getAttribute('data-id');
    if (id) {
      // second press on the same element: edit its text once the button is released
      const now = e.timeStamp;
      if (again(id)) { lastClick.current = { id: '', t: 0 }; pendingEdit.current = { id, p }; setSel([id]); return; }
      lastClick.current = { id, t: now };
      const grp = e.altKey ? [id] : ops.withGroups(scene, [id]);
      let ids = sel;
      if (e.shiftKey) ids = sel.includes(id) ? sel.filter((s) => !grp.includes(s)) : [...new Set([...sel, ...grp])];
      else if (!sel.includes(id)) ids = grp;
      setSel(ids);
      if (ids.includes(id)) drag.current = { type: 'move', start: p, ids, base: src, scene, moved: false };
      return;
    }
    // inside a zone, away from its edge: a drag still selects what it covers, a click picks the zone
    const zone = t.getAttribute('data-zone') ?? undefined;
    if (zone && again(zone)) { lastClick.current = { id: '', t: 0 }; pendingEdit.current = { id: zone, p }; setSel([zone]); return; }
    if (!e.shiftKey) setSel([]);
    drag.current = { type: 'marquee', start: p, add: e.shiftKey, zone, t: e.timeStamp };
  };

  const onContext = (e: React.MouseEvent) => {
    e.preventDefault();
    if (src === null) return;
    const t = e.target as Element;
    const id = t.closest('[data-id]')?.getAttribute('data-id') ?? t.getAttribute('data-zone');
    if (!id) { setCtx(null); return; }
    if (!sel.includes(id)) setSel([id]);
    setTool('select');
    setCtx({ x: e.clientX, y: e.clientY });
  };

  // zoom about the middle of the window, to a scale worked out from the current one
  const zoomTo = (to: (k: number) => number) => setView((v) => {
    const k = Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, to(v.k))), mx = window.innerWidth / 2, my = window.innerHeight / 2;
    return { k, x: mx - ((mx - v.x) / v.k) * k, y: my - ((my - v.y) / v.k) * k };
  });
  const zoomBy = (f: number) => zoomTo((k) => k * f);
  const zoomRef = useRef(zoomTo); zoomRef.current = zoomTo;
  // a fit closes the menus: freeArea leaves them out, so the drawing would end up under one left open
  const fit = () => { setMenuOpen(false); setZoomOpen(false); setView(fitView(stateRef.current.scene)); };
  const fitRef = useRef(fit); fitRef.current = fit;
  const fitWidth = () => { setMenuOpen(false); setZoomOpen(false); setView((v) => fitWidthView(stateRef.current.scene, v)); };
  const fitWidthRef = useRef(fitWidth); fitWidthRef.current = fitWidth;

  // The source with a new shape of `styleName` drawn from `a` to `b`: a drag sets its size, a click uses the style's own.
  // Shared by the live preview and the final drop so what is shown while dragging is what gets placed.
  const placeShape = (base: string, styleName: string, a: Pt, b: Pt) => {
    const style = scene.look.styles.get(styleName);
    if (!style || style.kind === 'text') return null;
    const big = Math.abs(b.x - a.x) > 8 && Math.abs(b.y - a.y) > 8;
    const m = /^(\d+(?:\.\d+)?)x(\d+(?:\.\d+)?)$/.exec(style.props.size ?? '');
    const dw = m ? +m[1] : 120, dh = m ? +m[2] : 64;
    const box = big
      ? { x: snap(Math.min(a.x, b.x)), y: snap(Math.min(a.y, b.y)), w: snap(Math.abs(b.x - a.x)), h: snap(Math.abs(b.y - a.y)) }
      : { x: snap(a.x - dw / 2), y: snap(a.y - dh / 2), w: dw, h: dh };
    const table = style.props.shape === 'table';
    const chart = style.props.shape === 'chart';
    return ops.addShape(base, styleName, (table || chart) && !big ? { ...box, x: snap(a.x - (chart ? 160 : 80)), y: snap(a.y - (chart ? 90 : 40)) } : box, table || chart ? big : big || !m, table, chart, styleName === 'icon' ? iconToPlace.current : undefined);
  };

  const onMove = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d) {
      const id = tool === 'select' ? (e.target as Element).closest?.('[data-id]')?.getAttribute('data-id') ?? null : null;
      if (id !== hover) setHover(id);
      return;
    }
    const p = world(e);
    if (d.type === 'pan') { setView((v) => ({ ...v, x: d.vx + e.clientX - d.sx, y: d.vy + e.clientY - d.sy })); return; }
    if (d.type === 'free') {
      // every position the pointer reported, not just one per frame, so a fast stroke keeps its shape
      const evs = e.nativeEvent.getCoalescedEvents?.() ?? [];
      for (const q of (evs.length ? evs : [e]).map(world)) {
        const last = d.pts[d.pts.length - 1];
        if (Math.hypot(q.x - last.x, q.y - last.y) * view.k >= 1) d.pts.push(q);
      }
      setInk(ops.smoothStroke(d.pts, view.k)); // what is shown while drawing is what will be kept
      return;
    }
    if (d.type === 'move') {
      let dx = p.x - d.start.x, dy = p.y - d.start.y;
      if (!d.moved && Math.hypot(dx, dy) * view.k < 3) return;
      d.moved = true;
      const els = d.ids.map((id) => ops.find(d.scene, id)).filter((x): x is ops.El => !!x);
      const boxes = els.filter((x) => x.kind !== 'conn').map(ops.boxOf);
      const u = ops.unionBox(boxes.length ? boxes : els.map(ops.boxOf));
      const g: { x?: number; y?: number } = {};
      if (!e.altKey) {
        const others = d.scene.shapes.filter((s) => !s.back && !d.ids.includes(s.id) && Math.min(s.w, s.h) > 12);
        const tol = 6 / view.k;
        const near = (mine: number[], theirs: number[]) => {
          let best: { adj: number; at: number } | null = null;
          for (const m of mine) for (const o of theirs) { const a = o - m; if (Math.abs(a) <= tol && (!best || Math.abs(a) < Math.abs(best.adj))) best = { adj: a, at: o }; }
          return best;
        };
        const nx = near([u.x + dx, u.x + u.w / 2 + dx, u.x + u.w + dx], others.flatMap((o) => [o.x, o.x + o.w / 2, o.x + o.w]));
        const ny = near([u.y + dy, u.y + u.h / 2 + dy, u.y + u.h + dy], others.flatMap((o) => [o.y, o.y + o.h / 2, o.y + o.h]));
        if (nx) { dx += nx.adj; g.x = nx.at; } else dx = snap(u.x + dx) - u.x;
        if (ny) { dy += ny.adj; g.y = ny.at; } else dy = snap(u.y + dy) - u.y;
      }
      setGuides(g);
      setDraft(ops.moveElements(d.base, d.scene, d.ids, Math.round(dx), Math.round(dy)));
      return;
    }
    if (d.type === 'resize') {
      const e0 = ops.find(d.scene, d.id);
      if (e0?.kind === 'text') {
        // a text box's left and right handles set where its lines wrap; any other handle scales a text, following
        // the pointer freely: its size moves in half-point steps, not grid steps
        const q = { x: p.x + d.dx, y: p.y + d.dy };
        setDraft(e0.el.lines && (d.corner === 'e' || d.corner === 'w') ? ops.widenText(d.base, e0.el, d.corner, q) : ops.scaleText(d.base, e0.el, d.corner, q));
        return;
      }
      if (!e0 || e0.kind !== 'shape') return;
      const s = e0.el, turn = turnOf(s.p), lp = ops.toLocal(s, p);
      let x1 = s.x, y1 = s.y, x2 = s.x + s.w, y2 = s.y + s.h;
      // a turned shape is sized in its own frame, where the canvas grid does not line up, so it is not snapped
      const q = e.altKey || turn ? { x: lp.x + d.dx, y: lp.y + d.dy } : { x: snap(lp.x + d.dx), y: snap(lp.y + d.dy) };
      // a corner moves both sides, an edge handle only its own side
      const hx = /[we]/.test(d.corner), hy = /[ns]/.test(d.corner);
      if (hx) { if (d.corner.includes('w')) x1 = Math.min(q.x, x2 - 8); else x2 = Math.max(q.x, x1 + 8); }
      if (hy) { if (d.corner.includes('n')) y1 = Math.min(q.y, y2 - 8); else y2 = Math.max(q.y, y1 + 8); }
      if (e.shiftKey && s.w > 0 && s.h > 0) {
        // Shift keeps the shape's proportions: a corner scales from the opposite corner by whichever side
        // moved further, an edge scales the other side to match, keeping the shape centred on that axis
        const ar = s.w / s.h;
        let w = x2 - x1, h = y2 - y1;
        if (hx && hy) { if (w / s.w >= h / s.h) h = w / ar; else w = h * ar; }
        else if (hx) h = w / ar; else w = h * ar;
        if (w < 8) { w = 8; h = w / ar; }
        if (h < 8) { h = 8; w = h * ar; }
        w = Math.round(w); h = Math.round(h);
        if (hx && hy) {
          if (d.corner.includes('w')) x1 = x2 - w; else x2 = x1 + w;
          if (d.corner.includes('n')) y1 = y2 - h; else y2 = y1 + h;
        } else if (hx) { y1 = Math.round(s.y + s.h / 2 - h / 2); y2 = y1 + h; }
        else { x1 = Math.round(s.x + s.w / 2 - w / 2); x2 = x1 + w; }
      }
      if (turn) {
        // the new box's middle, back on the canvas: the side held still stays where it is on the page
        const w = Math.round(x2 - x1), h = Math.round(y2 - y1), m = turnPt({ x: (x1 + x2) / 2, y: (y1 + y2) / 2 }, { x: s.x + s.w / 2, y: s.y + s.h / 2 }, turn);
        setDraft(ops.resizeShape(d.base, s, { x: Math.round(m.x - w / 2), y: Math.round(m.y - h / 2), w, h }));
        return;
      }
      setDraft(ops.resizeShape(d.base, s, { x: x1, y: y1, w: x2 - x1, h: y2 - y1 }));
      return;
    }
    if (d.type === 'rotate') {
      // the turn follows the pointer around the middle, in 15 degree steps; Alt turns freely
      const a = Math.atan2(p.y - d.c.y, p.x - d.c.x) * 180 / Math.PI;
      let t = d.t0 + a - d.a0;
      t = e.altKey ? Math.round(t) : Math.round(t / 15) * 15;
      setDraft(ops.rotateElements(d.base, d.scene, [d.id], t));
      return;
    }
    if (d.type === 'end') {
      const e0 = ops.find(d.scene, d.id);
      if (e0?.kind === 'conn') setDraft(ops.reattach(d.base, e0.el, d.which, attachAt(d.scene, p, d.id)));
      return;
    }
    if (d.type === 'vertex') {
      const e0 = ops.find(d.scene, d.id);
      if (e0?.kind === 'shape') { const q = ops.toLocal(e0.el, p); setDraft(ops.movePolyPoint(d.base, e0.el, d.index, e.altKey || turnOf(e0.el.p) ? q : { x: snap(q.x), y: snap(q.y) })); }
      return;
    }
    if (d.type === 'seg' || d.type === 'label') {
      const e0 = ops.find(d.scene, d.id);
      if (e0?.kind !== 'conn') return;
      setDraft(d.type === 'seg' ? (d.index < 0 ? ops.setBend(d.base, e0.el, p) : ops.dragSegment(d.base, d.scene, e0.el, d.index, p)) : ops.setLabelPos(d.base, e0.el, { x: p.x + d.dx, y: p.y + d.dy }));
      return;
    }
    if (d.type === 'draw') {
      // show the real shape in the look's own drawing while dragging, not just its outline
      const r = placeShape(d.base, d.style, d.start, p);
      if (r) setDraft(r.src);
      else setGhost({ kind: 'box', box: { x: Math.min(d.start.x, p.x), y: Math.min(d.start.y, p.y), w: Math.abs(p.x - d.start.x), h: Math.abs(p.y - d.start.y) } });
      return;
    }
    if (d.type === 'marquee') {
      const box = { x: Math.min(d.start.x, p.x), y: Math.min(d.start.y, p.y), w: Math.abs(p.x - d.start.x), h: Math.abs(p.y - d.start.y) };
      setGhost({ kind: 'box', box, dashed: true });
      return;
    }
    if (d.type === 'conn') setGhost({ kind: 'line', a: d.start, b: p });
  };

  const onUp = (e: React.PointerEvent) => {
    const d = drag.current;
    drag.current = null;
    setGhost(null); setGuides({}); setInk(null);
    if (pendingEdit.current) { const { id, p } = pendingEdit.current; pendingEdit.current = null; startEdit(id, p); return; }
    if (!d || src === null) return;
    const p = world(e);
    if (d.type === 'move' || d.type === 'resize' || d.type === 'rotate' || d.type === 'end' || d.type === 'seg' || d.type === 'label' || d.type === 'vertex') { if (draft !== null) commit(draft); else setDraft(null); return; }
    if (d.type === 'marquee') {
      const box = { x: Math.min(d.start.x, p.x), y: Math.min(d.start.y, p.y), w: Math.abs(p.x - d.start.x), h: Math.abs(p.y - d.start.y) };
      if (box.w < 3 && box.h < 3) {
        if (!d.zone) return;
        const grp = e.altKey ? [d.zone] : ops.withGroups(scene, [d.zone]);
        lastClick.current = { id: d.zone, t: d.t };
        setSel(d.add ? (sel.includes(d.zone) ? sel.filter((s) => !grp.includes(s)) : [...new Set([...sel, ...grp])]) : grp);
        return;
      }
      const inside = (b: Box) => b.x >= box.x && b.y >= box.y && b.x + b.w <= box.x + box.w && b.y + b.h <= box.y + box.h;
      const hit = [...scene.shapes, ...scene.texts].filter(inside).map((s) => s.id).concat(scene.conns.filter((c) => inside(ops.boxOf({ kind: 'conn', el: c }))).map((c) => c.id));
      setSel(d.add ? [...new Set([...sel, ...hit])] : hit);
      return;
    }
    if (d.type === 'free') {
      // the pen stays in hand, and the stroke is not selected, so the next one can follow straight away
      const r = ops.addFreehand(src, d.pts, view.k);
      if (r) commit(r.src, []);
      return;
    }
    if (d.type === 'draw') {
      const style = scene.look.styles.get(d.style);
      if (!style) return;
      if (style.kind === 'text') {
        // a click places a text; a drag across draws the box its lines wrap in, its first line along the top
        const x1 = snap(Math.min(d.start.x, p.x)), x2 = snap(Math.max(d.start.x, p.x)), boxed = x2 - x1 >= 24;
        const fs = Number(style.props.size) || 12;
        const x = boxed ? x1 : snap(d.start.x), y = boxed ? snap(Math.min(d.start.y, p.y)) + Math.round(fs) : snap(d.start.y);
        const r = ops.addText(src, x, y, d.style, boxed ? x2 - x1 : undefined);
        commit(r.src, [r.id]); doneDrawing();
        window.setTimeout(() => setEditing({ id: r.id, value: 'Text', box: { x: x - 4, y: y - 18, w: boxed ? x2 - x1 + 8 : 200, h: 26 } }), 0);
        return;
      }
      const r = placeShape(src, d.style, d.start, p);
      if (!r) { setDraft(null); return; }
      commit(r.src, [r.id]); doneDrawing();
      return;
    }
    if (d.type === 'conn') {
      let to = attachAt(scene, p);
      if (to === d.from || (Math.hypot(p.x - d.start.x, p.y - d.start.y) < 8)) return;
      // two points on parallel lines: keep the connector level
      const ma = /^(.+)@(\d+)$/.exec(d.from), mb = /^(.+)@(\d+)$/.exec(to);
      if (ma && mb && ma[1] !== mb[1]) to = `${mb[1]}@${ma[2]}`;
      const r = ops.addConn(src, d.from, to, d.op, d.style);
      commit(r.src, [r.id]); doneDrawing();
    }
  };

  // wheel: ctrl/cmd zooms around the pointer, otherwise pans
  useEffect(() => {
    const el = svgRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const r = el.getBoundingClientRect();
      setView((v) => {
        if (!(e.ctrlKey || e.metaKey)) return { ...v, x: v.x - e.deltaX, y: v.y - e.deltaY };
        const k = Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, v.k * Math.exp(-e.deltaY * 0.0025)));
        const mx = e.clientX - r.left, my = e.clientY - r.top;
        return { k, x: mx - ((mx - v.x) / v.k) * k, y: my - ((my - v.y) / v.k) * k };
      });
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [src === null]);

  // ---- actions ------------------------------------------------------------
  const act = {
    setProp: (k: string, v: string | null) => src !== null && commit(ops.setProps(src, scene, sel, k, v)),
    previewProp: (k: string, v: string | null) => src !== null && setDraft(ops.setProps(src, scene, sel, k, v)),
    rotate: (deg: number) => src !== null && commit(ops.rotateElements(src, scene, sel, deg)),
    setTextAlign: (a: 'left' | 'center' | 'right') => src !== null && commit(ops.setTextAlign(src, scene, sel, a)),
    // the main text of the one selected element, typed in the sidebar
    setText: (text: string) => { const e = ops.find(scene, sel[0]); if (src !== null && e) commit(ops.editText(src, e, text)); },
    setProps: (kv: Record<string, string | null>) => src !== null && commit(ops.setManyProps(src, scene, sel, kv)),
    setStyle: (n: string) => src !== null && commit(ops.setStyle(src, scene, sel, n)),
    reorder: (w: ops.Layering) => src !== null && commit(w === 'front' || w === 'back' ? ops.reorder(src, scene, sel, w) : ops.reorderStep(src, scene, sel, w)),
    align: (m: ops.AlignMode) => src !== null && commit(ops.align(src, scene, sel, m)),
    remove: () => src !== null && sel.length > 0 && commit(ops.deleteElements(src, scene, sel), []),
    duplicate: () => { if (src === null || !sel.length) return; const r = ops.duplicateElements(src, scene, sel); commit(r.src, r.ids); },
    setCanvas: (bg?: Record<string, string | null>) => src !== null && commit(ops.setCanvas(src, scene, bg)),
    group: () => src !== null && sel.length > 1 && commit(ops.groupElements(src, scene, sel)),
    ungroup: () => src !== null && commit(ops.setProps(src, scene, sel, 'group', null)),
    resetRoute: () => src !== null && commit(ops.resetRoute(src, scene, sel)),
    setRoute: (r: string) => src !== null && commit(ops.setRoute(src, scene, sel, r)),
    setRows: (rows: RowSpec[]) => { const e = ops.find(scene, sel[0]); if (src !== null && e?.kind === 'shape') commit(ops.setRows(src, scene, e.el, rows)); },
    setCardAuto: (auto: boolean) => { const e = ops.find(scene, sel[0]); if (src !== null && e?.kind === 'shape') commit(ops.setCardAuto(src, e.el, auto)); },
    legend: () => { if (src === null) return; const r = ops.addLegend(src, scene); if (r?.added) commit(r.src, [r.id]); else if (r) { setSel([r.id]); setStatus('the legend already lists every component'); } else setStatus('nothing to list: the diagram uses no components yet'); },
  };
  const actRef = useRef(act); actRef.current = act;
  const stateRef = useRef({ sel, scene, src, editing }); stateRef.current = { sel, scene, src, editing };

  // Edit text in place: find the label as the look drew it, hide it, and lay the text field over
  // it in the same font, size, weight, colour and alignment, so the element keeps its look.
  // It runs again after every redraw while typing, so the field follows the label as it wraps or moves.
  const editKey = editing ? editing.id + '|' + (editing.entry ?? '') + '|' + editing.box.x + ',' + editing.box.y : '';
  const lastEditKey = useRef('');
  useLayoutEffect(() => {
    if (lastEditKey.current !== editKey) setEdLook(null);
    lastEditKey.current = editKey;
    const g = bodyRef.current, ed = stateRef.current.editing;
    if (!g || !ed) return;
    const norm = (s: string) => s.replace(/\s+/g, ' ').trim().toLowerCase();
    const b = editBox(stateRef.current.scene, ed.id, ed.entry) ?? ed.box;
    // the label's lines are the texts in one type that spell out most of it: a tag or caption that
    // happens to be one of its words (tag "MDX" on "MDX Bundle") is in another type and covers less
    const labelIn = (root: Element, text: string) => {
      const want = norm(text), groups = new Map<string, { lines: SVGTextElement[]; chars: number }>();
      if (want) for (const t of Array.from(root.querySelectorAll('text'))) {
        const s = norm(t.textContent ?? '');
        if (!s || !want.includes(s)) continue;
        const bb = t.getBBox(), cx = bb.x + bb.width / 2, cy = bb.y + bb.height / 2;
        if (cx < b.x - 4 || cx > b.x + b.w + 4 || cy < b.y - 4 || cy > b.y + b.h + 4) continue;
        const cs = getComputedStyle(t), type = `${cs.fontSize}|${cs.fontWeight}|${cs.fontFamily}`;
        const gr = groups.get(type) ?? { lines: [], chars: 0 };
        gr.lines.push(t); gr.chars += s.length; groups.set(type, gr);
      }
      let best: SVGTextElement[] = [], most = 0;
      for (const gr of groups.values()) if (gr.chars > most) { best = gr.lines; most = gr.chars; }
      return best;
    };
    let hits = labelIn(g, ed.value), typed = ed.value, probe: SVGGElement | null = null;
    // nothing written yet, so nothing drawn to sit over: draw the element with a one-letter label out of
    // sight and take that letter's place, so the field opens where the first letter typed will appear
    if (!hits.length && !norm(ed.value)) {
      const withProbe = withEdit(ed, 'x', false);
      if (withProbe !== null) {
        typed = 'x';
        probe = document.createElementNS('http://www.w3.org/2000/svg', 'g');
        probe.style.visibility = 'hidden';
        probe.innerHTML = renderBody(buildScene(withProbe, look, '', themedLook));
        g.after(probe);
        hits = labelIn(probe, typed);
      }
    }
    if (!hits.length) { probe?.remove(); return; }
    const cs = getComputedStyle(hits[0]), size = parseFloat(cs.fontSize) || 12;
    const boxes = hits.map((t) => t.getBBox());
    const ys = hits.map((t) => parseFloat(t.getAttribute('y') ?? '0'));
    const pitch = hits.length > 1 ? (ys[ys.length - 1] - ys[0]) / (hits.length - 1) : size * 1.3;
    const anchor = (hits[0].getAttribute('text-anchor') ?? cs.textAnchor ?? 'start') as string;
    const ax = parseFloat(hits[0].getAttribute('x') ?? '0');
    const top = boxes[0].y - (pitch - boxes[0].height) / 2;
    const edEl = ed.entry === undefined ? ops.find(stateRef.current.scene, ed.id) : undefined, isShape = edEl?.kind === 'shape';
    // a text box (width=) wraps at its width while typing, as it will be drawn
    const boxWidth = edEl?.kind === 'text' && edEl.el.lines ? Number(edEl.el.p.width) || 0 : 0;
    // a turned shape or text draws its label in a turned group: the field turns the same way about the same point
    let turn: EdLook['turn'];
    for (let n: Element | null = hits[0].parentElement; n && n !== g && n !== probe && !turn; n = n.parentElement) {
      const m = /rotate\(\s*(-?[\d.]+)[\s,]+(-?[\d.]+)[\s,]+(-?[\d.]+)\s*\)/.exec(n.getAttribute('transform') ?? '');
      if (m) turn = { a: +m[1]!, cx: +m[2]!, cy: +m[3]! };
    }
    setEdLook({
      family: cs.fontFamily, size, weight: cs.fontWeight, style: cs.fontStyle, color: cs.fill, spacing: cs.letterSpacing,
      transform: hits.every((t) => { const s = t.textContent ?? ''; return s === s.toUpperCase() && s !== s.toLowerCase(); }) && typed !== typed.toUpperCase() ? 'uppercase' : cs.textTransform, anchor, ax, top, pitch, wrap: isShape ? b.w - 12 : boxWidth, turn,
    });
    if (probe) { probe.remove(); return; }
    for (const t of hits) t.style.visibility = 'hidden';
    return () => { for (const t of hits) t.style.visibility = ''; };
  }, [editKey, body]);
  // the in-place field grows with its text, a line at a time
  useLayoutEffect(() => {
    const ta = edRef.current;
    if (!ta || !edLook) return;
    ta.style.height = '0px';
    ta.style.height = ta.scrollHeight + 'px';
  }, [editing?.value, edLook, view.k]);

  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement).tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      // While a dialog is open (Export, the icons, the templates, paste), wherever the focus is, no key is the
      // canvas's: nothing behind it moves, is deleted or opens, and no menu under it is reached. A dialog closes with
      // its own Escape or its close button. The question before a tab closes takes every key the same way, wherever
      // the focus is, as the browser's own confirm did. A colour or pattern pop-up keeps its keys too
      const target = e.target as HTMLElement;
      if (target.closest?.('[role="dialog"], [role="alertdialog"], .modal') || document.querySelector('.modal, [role="alertdialog"]')) return;
      // Enter on anything in an open menu (an item, a background swatch or pattern), or on a button that opens a menu,
      // presses it; Delete and Backspace there do nothing, rather than delete the selection behind the menu. On any
      // other button Enter does what it did before menus took keys: with one element selected it opens that element's
      // text, otherwise the browser presses the button (a screen reader's Return included). Nothing here guesses
      // whether the focus came from the keyboard or a press
      const opener = target.closest?.('[aria-haspopup="menu"]'), inMenu = target.closest?.('[role="menu"]');
      if (e.key === 'Enter' && !e.ctrlKey && !e.metaKey && (opener || inMenu)) return;
      if (inMenu && (e.key === 'Delete' || e.key === 'Backspace')) return;
      // While a menu is open (the main, zoom or right-click menu; a press anywhere outside one closes it):
      // - with the focus in the menu or on its own button (the main menu's or the zoom menu's), the arrows are that
      //   menu's: up and down go from item to item within it and stop at its ends, so no run of presses wraps round
      //   or runs on into another open menu's Delete; left and right do nothing;
      // - with the focus elsewhere (after a right-click), an arrow closes the menus and nudges what is selected, as with
      //   no menu, and Enter closes them and opens the selected element's text, as the right-click menu's Edit text says.
      // Space stays the canvas's: a button just clicked keeps the focus, and Space-drag pans from it
      if (document.querySelector('[role="menu"]')) {
        const own = inMenu ?? (opener?.matches('.menubtn') ? document.querySelector('.topleft > [role="menu"]') : opener?.matches('.pct') ? document.querySelector('.zoommenu') : null);
        if (e.key.startsWith('Arrow') && own) {
          if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp' || e.altKey || e.ctrlKey || e.metaKey) return;
          const items = [...own.querySelectorAll<HTMLElement>('[role="menuitem"]')].filter((i) => i.offsetParent);
          const at = items.indexOf(document.activeElement as HTMLElement);
          const next = at < 0 ? 0 : Math.max(0, Math.min(items.length - 1, at + (e.key === 'ArrowDown' ? 1 : -1)));
          if (items[next]) { e.preventDefault(); items[next].focus(); }
          return;
        }
        if (e.key.startsWith('Arrow') || (e.key === 'Enter' && !e.ctrlKey && !e.metaKey)) { setMenuOpen(false); setZoomOpen(false); setCtx(null); }
      }
      const { sel: s, scene: sc, src: text } = stateRef.current;
      const mod = e.ctrlKey || e.metaKey;
      if (e.key === ' ') { space.current = true; force((n) => n + 1); e.preventDefault(); return; }
      if (text === null) return;
      if (mod && e.key.toLowerCase() === 'z') { e.preventDefault(); undo(e.shiftKey); return; }
      if (mod && e.key.toLowerCase() === 'y') { e.preventDefault(); undo(true); return; }
      // Ctrl+= / Ctrl+- / Ctrl+0 zoom the canvas, not the page around it
      if (mod && (e.key === '=' || e.key === '+')) { e.preventDefault(); zoomRef.current((k) => k * 1.2); return; }
      if (mod && (e.key === '-' || e.key === '_')) { e.preventDefault(); zoomRef.current((k) => k / 1.2); return; }
      if (mod && e.key === '0') { e.preventDefault(); zoomRef.current(() => ZOOM_100); return; }
      if (!mod && e.shiftKey && e.code === 'Digit1') { e.preventDefault(); fitRef.current(); return; }
      if (!mod && e.shiftKey && e.code === 'Digit2') { e.preventDefault(); fitWidthRef.current(); return; }
      if (mod && e.shiftKey && e.key.toLowerCase() === 'e') { e.preventDefault(); setExportOpen(true); return; }
      if (mod && e.key.toLowerCase() === 'g') { e.preventDefault(); if (e.shiftKey) actRef.current.ungroup(); else actRef.current.group(); return; }
      if (mod && e.key.toLowerCase() === 'd') { e.preventDefault(); actRef.current.duplicate(); return; }
      // Ctrl+] / Ctrl+[ one step forward or backward; with Shift, all the way to the front or back
      if (mod && (e.code === 'BracketRight' || e.code === 'BracketLeft') && s.length) {
        e.preventDefault();
        const up = e.code === 'BracketRight';
        actRef.current.reorder(e.shiftKey ? (up ? 'front' : 'back') : (up ? 'forward' : 'backward'));
        return;
      }
      if (mod && e.key.toLowerCase() === 'a') { e.preventDefault(); setSel([...sc.shapes, ...sc.texts, ...sc.conns].map((x) => x.id)); return; }
      if (mod && e.key.toLowerCase() === 'c') { clip.current = s; return; }
      if (mod && e.key.toLowerCase() === 'v') { if (clip.current.length) { const r = ops.duplicateElements(text, sc, clip.current.filter((id) => ops.find(sc, id))); commit(r.src, r.ids); } return; }
      // into the diagram the selected box opens, and back out the way it came
      if (mod && e.key === 'Enter' && s.length === 1 && !LOCAL) { const b = sc.shapes.find((x) => x.id === s[0]); if (b && opensOf(b)) { e.preventDefault(); wayRef.current.into(b.id); } return; }
      if (e.altKey && !mod && e.key === 'ArrowLeft' && wayRef.current.out) { e.preventDefault(); wayRef.current.out(); return; }
      if (mod) return;
      if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); actRef.current.remove(); return; }
      if (e.key === 'Escape') { setSel([]); setTool('select'); setMenuOpen(false); setZoomOpen(false); setLookPreview(undefined); setCtx(null); sideRef.current.dismiss(); return; }
      if (e.key === 'Enter' && s.length === 1) { e.preventDefault(); startEditRef.current(s[0]); return; }
      if (e.key.startsWith('Arrow') && s.length) {
        e.preventDefault();
        const step = e.shiftKey ? 1 : 4;
        const dx = e.key === 'ArrowLeft' ? -step : e.key === 'ArrowRight' ? step : 0, dy = e.key === 'ArrowUp' ? -step : e.key === 'ArrowDown' ? step : 0;
        commit(ops.moveElements(text, sc, s, dx, dy));
        return;
      }
      if (e.key.toLowerCase() === 'i') { e.preventDefault(); if (sc.look.styles.has('icon')) setIconToolOpen(true); return; }
      const hot = TOOLS.find((t) => t[2].toLowerCase() === e.key.toLowerCase());
      if (hot) setTool(hot[0]);
    };
    const up = (e: KeyboardEvent) => { if (e.key === ' ') { space.current = false; force((n) => n + 1); } };
    window.addEventListener('keydown', down); window.addEventListener('keyup', up);
    return () => { window.removeEventListener('keydown', down); window.removeEventListener('keyup', up); };
  }, [commit, undo]);
  const startEditRef = useRef(startEdit); startEditRef.current = startEdit;
  const way = { into: goTo, out: trail && trail.length > 1 ? () => goBack(trail.length - 2) : null };
  const wayRef = useRef(way); wayRef.current = way;

  // What an exported image carries so it can be opened and edited again: the diagram, its look, the icons it uses.
  const exportPayload = () => {
    const icons = usedIconImages(scene.look, scene.shapes.map((s) => s.p.icon).filter(Boolean));
    return { v: 1 as const, diagram: cur, look: lookText, ...(Object.keys(icons).length ? { icons } : {}) };
  };

  // A link that opens this diagram in the editor, with its look file and the icon files it uses inside it.
  // Nothing is uploaded: everything is after the #, which the browser never sends anywhere. Icons the look
  // names by web address stay out: whoever opens the link fetches them from there.
  // a link to `editor` that holds this diagram, its look file and the icon files it uses (after the #, never uploaded)
  const shareLink = (editor: string) => {
    const icons = usedIconImages(scene.look, scene.shapes.map((s) => s.p.icon).filter((n) => n && !webIcons.uris[n]));
    // a look named by web address stays out too: the link names it, and whoever opens it fetches it
    const look = fileLookOn && !webLookOn && lookSrc !== null ? { path: lookLine!, text: lookSrc } : undefined;
    return editorLink(editor, { name: baseName + '.fdraw', text: cur, ...(look ? { look } : {}), ...(Object.keys(icons).length ? { icons } : {}) }).then((link) => ({ link, icons }));
  };
  // the local editor: the same diagram in the editor at fastdraw.dev, as a copy
  const openOnSite = async () => {
    const { link } = await shareLink(HOSTED_EDITOR);
    window.open(link, '_blank', 'noopener');
    setStatus('opened a copy on fastdraw.dev; edits there are not saved to this file');
  };
  if (LOCAL) setOpenOnSite(() => { void openOnSite(); });
  const copyLink = async () => {
    try {
      const { link, icons } = await shareLink(LOCAL ? HOSTED_EDITOR : location.origin + location.pathname);
      await navigator.clipboard.writeText(link);
      const n = Object.keys(icons).length, kb = Math.ceil(link.length / 1000);
      const what = n ? ` with ${n} icon file${n === 1 ? '' : 's'} inside` : '';
      setStatus(link.length > LONG_LINK
        ? `copied a link${what}, but it is ${kb} KB long and chat or mail apps may cut it short; Export image… makes a file that opens here too`
        : `copied a link to this diagram${what} (${kb} KB); it holds the whole diagram, so nothing is uploaded`);
    } catch {
      setStatus('the link could not be copied to the clipboard');
    }
  };

  // ---- render -------------------------------------------------------------
  const closePopups = () => { setMenuOpen(false); setZoomOpen(false); setLookPreview(undefined); setCtx(null); side.dismiss(); };
  const applyLook = (v: LookChoice) => {
    setLookPreview(undefined);
    if (src === null) return;
    const next = ops.setLook(cur, v);
    const web = v !== null && isWebLook(v) ? pickerWeb.current.get(v) : undefined;
    if (web) setWebLooks((w) => ({ ...w, [v!]: web.text }));
    if (next !== cur) { commit(next, sel); setStatus(`look: ${lookLabel(v, null)}`); }
  };
  const baseName = (name || 'diagram').replace(/ \(example\)$/, '').replace(/^.*\//, '').replace(/\.fdraw$/, '').replace(/\s+/g, '-');

  if (!ready) return null; // the diagrams kept in the browser are on their way
  if (src === null) {
    return (
      <div className="start">
        <div className="welcome">
          <h1>{LOCAL ? <a href={SITE} target="_blank" rel="noopener">FastDraw</a> : 'FastDraw'}</h1>
          <p className="lede">Open a diagram an agent wrote, change anything on the canvas, and it is saved back to the same file.</p>
          <p className="muted agentnote">FastDraw diagrams usually start with your coding agent. <a href={LOCAL ? SITE + '#setup' : '../#setup'} {...(LOCAL ? { target: '_blank', rel: 'noopener' } : {})}>Set up Claude Code, Codex or Copilot</a> with one command, then ask it for a diagram.</p>
          {LOCAL && <p className="muted localnote">This is the local editor, served by <code>fastdraw open</code> from this computer. The editor at <a href={HOSTED_EDITOR} target="_blank" rel="noopener">fastdraw.dev</a> also has the full icon set, a dark theme, a look picker with looks from GitHub, and templates; <code>fastdraw open --editor hosted</code> uses it.</p>}
          <div className="choices">
            <button className="choice" onClick={() => newDiagram()}><FilePlus size={20} /><span><b>New diagram</b><i>Start from a blank canvas and draw with the toolbar</i></span></button>
            {!LOCAL && <button className="choice" onClick={() => setTemplatesOpen(true)}><LayoutTemplate size={20} /><span><b>New from a template</b><i>Flowchart, sequence, swimlane, Gantt and 40 more kinds to change</i></span></button>}
            {files.hasFileAccess && (
              <button className="choice" onClick={openFolder}><FolderOpen size={20} /><span><b>Open a folder</b><i>Finds the diagrams and their look, saves in place, follows an agent live</i></span></button>
            )}
            <button className="choice" onClick={openFile}><FileText size={20} /><span><b>Open a file</b><i>{files.hasFileAccess ? 'A diagram, or a PNG or SVG exported from FastDraw' : 'A diagram with its look file, or an exported PNG or SVG'}</i></span></button>
            <button className="choice" onClick={() => setPasteOpen(true)}><ClipboardPaste size={20} /><span><b>Paste diagram text</b><i>For text an assistant gave you in a chat</i></span></button>
          </div>
          <p className="muted">Or look at an example: {DEMOS.map(([l, t]) => <button key={l} className="linkbtn" onClick={() => openDemo(t, l)}>{l}</button>)}</p>
          <p className="muted">
            {files.hasFileAccess
              ? 'Files stay on your machine. Nothing is uploaded. Open diagrams are also kept in this browser, so a reload loses nothing.'
              : 'This browser cannot save files in place, so diagrams are kept in this browser and you download the result. Chrome and Edge can save in place. Nothing is uploaded.'}
          </p>
          {status && <p className="muted warn">{status}</p>}
        </div>
        {pasteOpen && <PasteDialog onClose={() => setPasteOpen(false)} onLoad={(t, what) => { setPasteOpen(false); io.current = { fileMod: 0, lookMod: 0, written: '' }; load(t, null, what); }} />}
        {templateDialog}
      </div>
    );
  }

  const missingLook = lookPath(cur) && !isBundledLook(lookPath(cur)) && !isWebLook(lookPath(cur)) && lookSrc === null;
  const curLook = lookPath(cur) ?? null;
  const fileLook = curLook && !isBundledLook(curLook) && look ? { path: curLook, look } : null;
  // the diagram's own look file stays a choice while the picker is open, even after a click moves off it
  if (!lookOpen) pickerFile.current = null; else if (fileLook && !pickerFile.current) pickerFile.current = fileLook;
  const single = sel.length === 1 ? ops.find(scene, sel[0]) : undefined;
  const hs = 8 / view.k;
  const armed = tool.startsWith('style:') || tool.startsWith('conn:');
  const cursor = space.current || tool === 'hand' ? 'grab' : tool === 'select' ? (hover ? 'move' : 'default') : 'crosshair';
  const hovered = hover && !sel.includes(hover) && tool === 'select' ? ops.find(scene, hover) : undefined;
  const saveState = status.includes('could not') ? 'bad' : status === 'not connected to the file' ? 'mem' : 'ok';
  const tabName = (id: string) => (id === docId ? name : docs.current.get(id)?.name ?? '').replace(/^.*\//, '');

  return (
    <div className={'app' + (LOCAL ? ' local' : '')} onPointerDown={closePopups}>
      <svg ref={svgRef} className="canvas" style={{ cursor, background: col(shown.look, shown.look.canvas.paper ?? 'paper') }} onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp}
        onPointerLeave={() => setHover(null)} onContextMenu={onContext}>
        <g transform={`translate(${view.x},${view.y}) scale(${view.k})`}>
          <PageLayers sc={shown} view={view} />
          <g ref={bodyRef} dangerouslySetInnerHTML={{ __html: body }} style={{ pointerEvents: 'none' }} />
          <g fill="transparent" stroke="transparent">
            {/* a zone's inside, under everything else and the smallest on top: a click there picks the zone */}
            {scene.shapes.filter((s) => s.back).sort((a, b) => b.w * b.h - a.w * a.h).map((s) => <rect key={s.id + '-in'} data-zone={s.id} x={s.x} y={s.y} width={s.w} height={s.h} transform={ops.turnAttr(s, turnOf(s.p))} />)}
            {scene.shapes.filter((s) => s.back).map((s) => <rect key={s.id} data-id={s.id} x={s.x} y={s.y} width={s.w} height={s.h} transform={ops.turnAttr(s, turnOf(s.p))} fill="none" strokeWidth={10} pointerEvents="stroke" />)}
            {scene.conns.map((c) => <polyline key={c.id} data-id={c.id} points={c.pts.map((p) => `${p.x},${p.y}`).join(' ')} fill="none" strokeWidth={12} pointerEvents="stroke" />)}
            {scene.conns.filter((c) => c.label).map((c) => <rect key={c.id + '-l'} data-id={c.id} data-label={c.id} style={sel.length === 1 && sel[0] === c.id ? { cursor: 'grab' } : undefined} x={c.label!.x} y={c.label!.y} width={c.label!.w} height={c.label!.h} />)}
            {scene.shapes.filter((s) => !s.back).map((s) => isStroke(s)
              ? <polyline key={s.id} data-id={s.id} points={polyPoints(s.poly!)} transform={ops.turnAttr(s, turnOf(s.p))} fill="none" strokeWidth={Math.max(12, +s.p.sw || 0)} strokeLinecap="round" strokeLinejoin="round" pointerEvents="stroke" />
              : <rect key={s.id} data-id={s.id} x={s.x} y={s.y} width={s.w} height={s.h} transform={ops.turnAttr(s, turnOf(s.p))} />)}
            {/* an icon's caption hangs under it and picks the icon */}
            {scene.shapes.map((s) => { const c = captionBox(s); return c && <rect key={s.id + '-cap'} data-id={s.id} x={c.x - 4} y={c.y - 2} width={c.w + 8} height={c.h + 4} transform={ops.turnAttr(s, turnOf(s.p))} />; })}
            {scene.texts.map((t) => { const { b, t: turn } = ops.frameOf({ kind: 'text', el: t }); return <rect key={t.id} data-id={t.id} x={b.x - 2} y={b.y - 2} width={b.w + 4} height={b.h + 4} transform={ops.turnAttr(b, turn)} />; })}
          </g>
          <g fill="none" stroke="var(--accent)" strokeWidth={1.5 / view.k} pointerEvents="none">
            {hovered && !editing && (hovered.kind === 'conn'
              ? <polyline points={hovered.el.pts.map((p) => `${p.x},${p.y}`).join(' ')} strokeWidth={4 / view.k} opacity={0.25} />
              : (() => { const { b, t } = ops.frameOf(hovered); return <rect x={b.x - 2} y={b.y - 2} width={b.w + 4} height={b.h + 4} transform={ops.turnAttr(b, t)} opacity={0.45} rx={3 / view.k} />; })())}
            {(editing ? [] : sel).map((id) => {
              const e = ops.find(scene, id);
              if (!e) return null;
              if (e.kind === 'conn') return <polyline key={id} points={e.el.pts.map((p) => `${p.x},${p.y}`).join(' ')} strokeWidth={3.5 / view.k} opacity={0.45} />;
              const { b, t } = ops.frameOf(e);
              return <rect key={id} x={b.x - 4} y={b.y - 4} width={b.w + 8} height={b.h + 8} transform={ops.turnAttr(b, t)} rx={2 / view.k} />;
            })}
            {guides.x !== undefined && <line x1={guides.x} y1={-2000} x2={guides.x} y2={4000} stroke="#e0338a" strokeDasharray={`${4 / view.k}`} />}
            {guides.y !== undefined && <line x1={-2000} y1={guides.y} x2={4000} y2={guides.y} stroke="#e0338a" strokeDasharray={`${4 / view.k}`} />}
            {ghost?.kind === 'box' && <rect x={ghost.box.x} y={ghost.box.y} width={ghost.box.w} height={ghost.box.h} fill={ghost.dashed ? 'rgba(84,72,214,0.07)' : 'none'} strokeDasharray={ghost.dashed ? `${4 / view.k}` : undefined} />}
            {ghost?.kind === 'line' && <line x1={ghost.a.x} y1={ghost.a.y} x2={ghost.b.x} y2={ghost.b.y} />}
          </g>
          {ink && (() => {
            const p = viewScene.look.styles.get('freehand')?.props ?? {};
            return <polyline className="ink" points={polyPoints(ink)} fill="none" stroke={col(viewScene.look, p.stroke ?? 'ink')} strokeWidth={+p.sw || 2} strokeLinecap="round" strokeLinejoin="round" pointerEvents="none" />;
          })()}
          {/* the cards under a box that opens another diagram: a click there goes to it, one on the box selects it */}
          {!LOCAL && tool === 'select' && !editing && scene.shapes.map((s) => {
            const rel = opensOf(s), cap = captionBox(s);
            if (!rel) return null;
            const b = cap ? { x: Math.min(s.x, cap.x), w: Math.max(s.w, cap.w), y: cap.y + cap.h } : { x: s.x, w: s.w, y: s.y + s.h + Math.max(0, +s.p.depth || 0) };
            // on the selected box it starts under the strip that resizes it
            const y = b.y + (sel.length === 1 && sel[0] === s.id ? 4 + hs / 2 : 1);
            return (
              <rect key={s.id} className="opens" data-opens={s.id} x={b.x + Math.min(4, b.w / 8)} y={y} width={b.w - 2 * Math.min(4, b.w / 8)} height={Math.max(OPENS_DROP + 2, 16 / view.k)} rx={3} transform={ops.turnAttr(s, turnOf(s.p))}
                onPointerDown={(e) => { if (e.button === 0) e.stopPropagation(); }} onClick={() => goTo(s.id)}><title>{`Open ${rel.replace(/^.*\//, '')} · or ${MOD}+click the box`}</title></rect>
            );
          })}
          {/* a text has a box's handles; dragging one scales the text (ops.scaleText), except a text box's left and right, which set its width (ops.widenText) */}
          {(single?.kind === 'shape' || (single?.kind === 'text' && !turnOf(single.el.p))) && tool === 'select' && !editing && (
            <g fill="#fff" stroke="var(--accent)" strokeWidth={1.5 / view.k} transform={single.kind === 'shape' ? ops.turnAttr(single.el, turnOf(single.el.p)) : undefined}>
              {(() => {
                const { x, y, w, h } = single.el, l = x - 4, r = x + w + 4, t = y - 4, b = y + h + 4, mx = (l + r) / 2, my = (t + b) / 2;
                // the resize arrow points the way the handle moves, turned with the shape
                const cursor = (c: string) => resizeCursor(c, single.kind === 'shape' ? turnOf(single.el.p) : 0);
                const isText = single.kind === 'text';
                const tips = (c: string) => isText ? (single.el.lines && (c === 'e' || c === 'w') ? 'Drag to set where the lines wrap' : 'Drag to make the text bigger or smaller') :'Drag to resize · Shift keeps proportions · Alt turns off snapping';
                // invisible strips along each side, so a whole edge can be grabbed, not only its middle handle
                const strips = ([['n', l, t, r - l, 0], ['s', l, b, r - l, 0], ['w', l, t, 0, b - t], ['e', r, t, 0, b - t]] as [string, number, number, number, number][])
                  .map(([c, sx, sy, sw, sh]) => <rect key={'strip-' + c} data-handle={c} data-strip="" x={sx - hs / 2} y={sy - hs / 2} width={sw + hs} height={sh + hs} fill="transparent" stroke="none" style={{ cursor: cursor(c) }}><title>{tips(c)}</title></rect>);
                const knobs = ([['nw', l, t], ['n', mx, t], ['ne', r, t], ['e', r, my], ['se', r, b], ['s', mx, b], ['sw', l, b], ['w', l, my]] as [string, number, number][])
                  .map(([c, hx, hy]) => <rect key={c} data-handle={c} x={hx - hs / 2} y={hy - hs / 2} width={hs} height={hs} rx={1.5 / view.k} style={{ cursor: cursor(c) }}><title>{tips(c)}</title></rect>);
                return [...strips, ...knobs];
              })()}
            </g>
          )}
          {single && single.kind !== 'conn' && tool === 'select' && !editing && (() => {
            // the turning knob: a circle on a short stem above the top edge, turned with the element
            const { b, t } = ops.frameOf(single), mx = b.x + b.w / 2, top = b.y - 4, stem = 22 / view.k;
            return (
              <g transform={ops.turnAttr(b, t)}>
                <line x1={mx} y1={top} x2={mx} y2={top - stem + hs * 0.6} stroke="var(--accent)" strokeWidth={1.5 / view.k} pointerEvents="none" />
                <circle data-rotate="" cx={mx} cy={top - stem} r={hs * 0.6} fill="#fff" stroke="var(--accent)" strokeWidth={1.5 / view.k} style={{ cursor: 'grab' }}>
                  <title>Drag to turn · Alt turns freely, without 15° steps</title>
                </circle>
              </g>
            );
          })()}
          {single?.kind === 'shape' && single.el.poly && single.el.poly.length <= 12 && tool === 'select' && !editing && (
            <g fill="var(--accent)" stroke="#fff" strokeWidth={1 / view.k} transform={ops.turnAttr(single.el, turnOf(single.el.p))}>
              {single.el.poly.map((q, i) => <circle key={i} data-vertex={i} cx={q.x} cy={q.y} r={hs * 0.55} style={{ cursor: 'move' }}><title>Drag to move this corner</title></circle>)}
            </g>
          )}
          {single?.kind === 'conn' && tool === 'select' && !editing && (
            <g fill="#fff" stroke="var(--accent)" strokeWidth={1.5 / view.k}>
              {single.el.ortho && single.el.pts.slice(0, -1).map((a, i) => {
                const b = single.el.pts[i + 1], len = Math.abs(b.x - a.x) + Math.abs(b.y - a.y), h = a.y === b.y;
                if (len < 28 / view.k) return null;
                const w = (h ? 14 : 5) / view.k, ht = (h ? 5 : 14) / view.k;
                return <rect key={'s' + i} data-seg={i} x={(a.x + b.x) / 2 - w / 2} y={(a.y + b.y) / 2 - ht / 2} width={w} height={ht} rx={2.5 / view.k} style={{ cursor: h ? 'ns-resize' : 'ew-resize' }} />;
              })}
              {single.el.curve && !single.el.p.via && (() => { const m = single.el.pts[Math.floor((single.el.pts.length - 1) / 2)]; return <circle data-seg={-1} cx={m.x} cy={m.y} r={hs * 0.6} style={{ cursor: 'move' }}><title>Drag to bend the line</title></circle>; })()}
              {(['a', 'b'] as const).filter((w) => single.el[w].kind !== 'rel').map((w) => { const p = w === 'a' ? single.el.pts[0] : single.el.pts[single.el.pts.length - 1]; return <circle key={w} data-end={w} cx={p.x} cy={p.y} r={hs * 0.65} style={{ cursor: 'crosshair' }} />; })}
            </g>
          )}
        </g>
      </svg>

      {editing && (
        <textarea className={edLook ? 'textedit inplace' : 'textedit'} autoFocus value={editing.value} spellCheck={false} wrap={edLook && !edLook.wrap ? 'off' : 'soft'}
          ref={edRef} style={edLook ? inplaceStyle(edLook, editing.value, view) : { left: view.x + editing.box.x * view.k, top: view.y + editing.box.y * view.k, width: Math.max(120, editing.box.w * view.k), height: Math.max(28, editing.box.h * view.k), fontSize: Math.max(11, 12 * view.k) }}
          onChange={(e) => typeEdit(e.target.value)}
          onFocus={(e) => e.target.select()}
          onBlur={() => finishEdit(true)}
          onPointerDown={(e) => e.stopPropagation()}
          onKeyDown={(e) => {
            // a free text is written in paragraphs: Enter starts a new line, and Escape or Ctrl+Enter keeps what was
            // typed (clicking away does too). A box's label is one short line: Enter keeps it and Escape drops the edit.
            const prose = editing.entry === undefined && ops.find(scene, editing.id)?.kind === 'text';
            if (e.key === 'Enter' && (e.ctrlKey || e.metaKey || (!prose && !e.shiftKey))) { e.preventDefault(); finishEdit(true); }
            else if (e.key === 'Escape') finishEdit(prose);
            e.stopPropagation();
          }} />
      )}

      <div className="topleft" onPointerDown={(e) => e.stopPropagation()}>
        <button className="iconbtn island menubtn" title="Menu" aria-label="Menu" aria-haspopup="menu" aria-expanded={menuOpen} onClick={() => { setMenuOpen((o) => !o); setZoomOpen(false); setCtx(null); }}><Menu size={18} /></button>
        {menuOpen && (
          <div className="dropdown island" role="menu">
            {/* on a phone the theme switch leaves the bar at the bottom left, so the problems badge has room; it comes
                first, so a short screen still shows it */}
            {!LOCAL && <ThemeToggle item className="phoneonly" onPick={closePopups} />}
            {!LOCAL && <hr className="phoneonly" />}
            <button role="menuitem" onClick={() => { closePopups(); newDiagram(); }}><FilePlus size={16} />New diagram</button>
            {!LOCAL && <button role="menuitem" onClick={() => { closePopups(); setTemplatesOpen(true); }}><LayoutTemplate size={16} />New from a template</button>}
            {files.hasFileAccess && <button role="menuitem" onClick={() => { closePopups(); openFolder(); }}><FolderOpen size={16} />Open folder</button>}
            <button role="menuitem" onClick={() => { closePopups(); openFile(); }}><FileText size={16} />Open file</button>
            <button role="menuitem" onClick={() => { closePopups(); setPasteOpen(true); }}><ClipboardPaste size={16} />Paste diagram text</button>
            <hr />
            <button role="menuitem" onClick={() => { closePopups(); setExportOpen(true); }}><ImageDown size={16} />Export image…<kbd>Ctrl ⇧ E</kbd></button>
            <button role="menuitem" onClick={() => { closePopups(); files.download(baseName + '.fdraw', src); }}><Download size={16} />Download diagram file</button>
            <button role="menuitem" onClick={() => { closePopups(); copyLink(); }}><Link2 size={16} />Copy link</button>
            {LOCAL && <button role="menuitem" onClick={() => { closePopups(); openOnSite(); }}><ExternalLink size={16} />Open on fastdraw.dev</button>}
            <hr />
            <button role="menuitem" onClick={() => { closePopups(); act.legend(); }}><ListTree size={16} />Add a legend</button>
            <hr />
            <BackgroundMenu scene={viewScene} set={(bg) => act.setCanvas(bg)} />
          </div>
        )}
        <Panel sc={viewScene} src={cur} sel={sel} act={act} links={LOCAL ? undefined : { files: io.current.path ? folderFiles.filter((f) => f !== io.current.path).map((f) => files.pathTo(io.current.path!, f)) : [], open: goTo }} />
      </div>

      {trail && trail.length > 1 && (
        <nav className="trail island" aria-label="Where you are" onPointerDown={(e) => e.stopPropagation()}>
          {trail.map((c, i) => (
            <React.Fragment key={c.path}>
              {i > 0 && <ChevronRight size={14} aria-hidden="true" />}
              {i < trail.length - 1 ? <button title={`Back to ${c.name}${i === trail.length - 2 ? ' · Alt+←' : ''}`} onClick={() => goBack(i)}>{c.name}</button> : <b aria-current="page" title={c.name}>{c.name}</b>}
            </React.Fragment>
          ))}
        </nav>
      )}
      {linkAsk && (() => {
        const s = scene.shapes.find((x) => x.id === linkAsk.id), rel = s && opensOf(s);
        if (!s || !rel) return null;
        return <LinkAsk file={rel.replace(/^.*\//, '')} why={linkAsk.why} at={{ x: view.x + s.x * view.k, y: view.y + (s.y + s.h + OPENS_DROP) * view.k + 10 }} onFolder={files.hasFileAccess ? () => goWithFolder(linkAsk.id) : undefined} onClose={() => setLinkAsk(null)} />;
      })()}

      <div className="topcenter" onPointerDown={(e) => e.stopPropagation()}>
        <div className="toolbar island" role="toolbar" aria-label="Tools">
          <button className={'tool' + (locked ? ' on' : '')} title="Keep the chosen tool active after drawing" aria-label="Keep tool active" aria-pressed={locked} onClick={() => setLocked((l) => !l)}>{locked ? <Lock size={17} /> : <LockOpen size={17} />}</button>
          <span className="sep" />
          {TOOLS.map(([id, label, key]) => (
            <button key={id} className={'tool' + (tool === id ? ' on' : '')} title={`${label} — ${key}`} aria-label={label} aria-pressed={tool === id} onClick={() => setTool(id)}>
              {ICONS[id]}<kbd>{key}</kbd>
            </button>
          ))}
          <button className={'tool' + (tool === 'style:icon' ? ' on' : '')} title={scene.look.styles.has('icon') ? 'Icon — I' : 'This look has no icon style'} aria-label="Icon" aria-pressed={tool === 'style:icon'} aria-haspopup="dialog"
            disabled={!scene.look.styles.has('icon')} onClick={() => setIconToolOpen(true)}>
            {pickedIcon && (viewScene.look.icons.has(pickedIcon.name) || viewScene.look.images.has(pickedIcon.name)) ? <IconGlyph look={viewScene.look} name={pickedIcon.name} iconStyle={pickedIcon.style} size={17} /> : <Smile size={17} />}<kbd>I</kbd>
          </button>
        </div>
        {tool === 'freehand' && <div className="hintbar">Drag on the canvas to draw · Esc when done</div>}
        {armed && <div className="hintbar">{tool.startsWith('conn:') ? 'Drag from one element to another to connect them' : 'Click or drag on the canvas to place it'} · Esc to cancel</div>}
        {fontNote && <div className="banner">{fontNote}</div>}
        {iconNote && <div className="banner">{iconNote}</div>}
        {webIconNote && <div className="banner">{webIconNote}</div>}
        {webLookOn && lookText === null && webLookNote && (
          <div className="banner">
            {webLookNote} The diagram is drawn with plain styles until it can be.
            <button onClick={() => setWebLooks((w) => ({ ...w }))}>Try again</button>
          </div>
        )}
        {missingLook && (
          <div className="banner">
            This diagram uses the look “{lookPath(cur)}”, which is not loaded, so it is drawn with plain styles.
            <button onClick={chooseLook}>Choose look file</button>
          </div>
        )}
      </div>

      <div className="topright" onPointerDown={(e) => e.stopPropagation()}>
        <Sidebar side={side}
          components={<Gallery look={viewScene.look} current={tool} onPick={setTool} />}
          diagrams={tree && <DiagramTree shown={tree} path={io.current.path!} trail={trail}
            onOpen={(p, way) => { if (io.current.folder && p !== io.current.path) openPath(io.current.folder, p, true, way).then((ok) => { if (!ok) setStatus(`${p} is not in the folder any more`); }); }} />}
          look={LOCAL ? <LocalLook name={lookLine ?? null} onSite={openOnSite} /> : <LookPicker src={cur} current={curLook} file={pickerFile.current ?? fileLook} theme={theme} fileDark={fileLookOn ? themedLook : undefined} onPreview={setLookPreview} onApply={applyLook} onLoaded={onWebLookLoaded} />} />
      </div>

      <div className="bottomleft" onPointerDown={(e) => e.stopPropagation()}>
        <div className="island group">
          <button className="iconbtn" title="Zoom out — Ctrl+-" aria-label="Zoom out" onClick={() => zoomBy(1 / 1.2)}><Minus size={16} /></button>
          {/* the zoom, and a menu of the zoom levels to go to; the bar keeps its width on a phone */}
          <button className="pct" title="Zoom to 100%, fit to screen or fit to width" aria-haspopup="menu" aria-expanded={zoomOpen}
            onClick={() => { setZoomOpen((o) => !o); setMenuOpen(false); setCtx(null); }}>{Math.round(view.k / ZOOM_100 * 100)}%</button>
          <button className="iconbtn" title="Zoom in — Ctrl+=" aria-label="Zoom in" onClick={() => zoomBy(1.2)}><Plus size={16} /></button>
          <button className="iconbtn fitbtn" title="Fit to screen — Shift+1" aria-label="Fit to screen" onClick={fit}><Maximize size={16} /></button>
        </div>
        {zoomOpen && (
          <div className="dropdown island zoommenu" role="menu" aria-label="Zoom">
            <button role="menuitem" onClick={() => { setZoomOpen(false); zoomTo(() => ZOOM_100); }}><ZoomIn size={16} />Zoom to 100%<kbd>Ctrl 0</kbd></button>
            <button role="menuitem" onClick={() => { setZoomOpen(false); fit(); }}><Maximize size={16} />Fit to screen<kbd>⇧ 1</kbd></button>
            <button role="menuitem" onClick={() => { setZoomOpen(false); fitWidth(); }}><MoveHorizontal size={16} />Fit to width<kbd>⇧ 2</kbd></button>
          </div>
        )}
        <div className="island group">
          <button className="iconbtn" title="Undo — Ctrl+Z" aria-label="Undo" disabled={!hist.current.past.length} onClick={() => undo(false)}><Undo2 size={16} /></button>
          <button className="iconbtn" title="Redo — Ctrl+Shift+Z" aria-label="Redo" disabled={!hist.current.future.length} onClick={() => undo(true)}><Redo2 size={16} /></button>
        </div>
        {!LOCAL && <div className="island group themegroup"><ThemeToggle className="iconbtn" /></div>}
        {LOCAL && (
          <div className="island group localbar">
            <a className="sitelink" href={SITE} target="_blank" rel="noopener" title="FastDraw's site: the hosted editor, looks, example diagrams and setup">Local editor · fastdraw.dev</a>
            <button className="linkbtn" title="Open a copy of this diagram in the editor at fastdraw.dev, with the full icon set, dark theme, looks and templates. Edits there are not saved to this file." onClick={openOnSite}>Open there<ExternalLink size={13} /></button>
          </div>
        )}
      </div>

      <div className="bottomright" onPointerDown={(e) => e.stopPropagation()}>
        {showIssues && issues.length > 0 && (
          <ul className="island issuelist">
            {issues.map((i, n) => (
              <li key={n} className={i.level} onClick={() => { const hit = [...scene.shapes, ...scene.texts, ...scene.conns].find((x) => x.line === i.line); if (hit) setSel([hit.id]); }}>
                {i.msg}
              </li>
            ))}
          </ul>
        )}
        <button className={'island problems' + (issues.length ? ' has' : '')} onClick={() => setShowIssues((s) => !s)} aria-expanded={showIssues}
          title={issues.length ? 'Show what the checker found' : 'The checker found no problems'} aria-label={issues.length ? `${issues.length} problem${issues.length > 1 ? 's' : ''}` : 'No problems'}>
          {issues.length ? <TriangleAlert size={15} /> : <Check size={15} />}
          {/* on a phone only the count shows, so the badge leaves room for the buttons beside it */}
          {issues.length ? <span>{issues.length}<span className="pword">{` problem${issues.length > 1 ? 's' : ''}`}</span></span> : <span className="pword">No problems</span>}
        </button>
      </div>

      <div className="bottomcenter" onPointerDown={(e) => e.stopPropagation()}>
        <div className="island tabs" role="tablist" aria-label="Open diagrams">
          {folderFiles.length > 1 && (
            <label className="folderpick" title="Open another diagram from this folder">
              <FolderOpen size={14} />
              <select aria-label="Diagram" value={io.current.path} onChange={(e) => io.current.folder && openPath(io.current.folder, e.target.value, true)}>{folderFiles.map((f) => <option key={f}>{f}</option>)}</select>
            </label>
          )}
          {tabs.map((id) => {
            const d = id === docId ? live.current : docs.current.get(id);
            const where = d?.io.file || d?.io.pending ? `Saved to ${d.io.path ?? d.io.file?.name ?? d.io.pending?.file.name}` : 'Kept in this browser';
            return (
              <div key={id} className={'tab' + (id === docId ? ' on' : '')}>
                {renaming === id
                  ? <input className="tabname" autoFocus defaultValue={d?.name} aria-label="Diagram name" onFocus={(e) => e.target.select()}
                      onBlur={(e) => rename(id, e.target.value)}
                      onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Enter') rename(id, e.currentTarget.value); else if (e.key === 'Escape') setRenaming(null); }} />
                  : <button role="tab" aria-selected={id === docId} title={`${d?.name} — ${where}${d?.io.file || d?.io.pending ? '' : '. Double-click to rename'}`}
                      onClick={() => switchTo(id)} onDoubleClick={() => d && !d.io.file && !d.io.pending && setRenaming(id)}>{tabName(id)}</button>}
                {/* every tab keeps room for the dot, so switching tabs does not shift them */}
                {id === docId
                  ? <span className="savestate" title={status || undefined}>
                      <span className={'dot ' + saveState} aria-hidden="true" />
                      <span className="status">{status}</span>
                      {io.current.pending && <button className="reconnect" title={`Let the editor write to ${io.current.pending.file.name} again`} onClick={() => reconnect(true)}>Reconnect</button>}
                    </span>
                  : <span className="savestate" aria-hidden="true"><span className="dot off" /></span>}
                <button className="tabx" aria-label={`Close ${tabName(id)}`} title="Close" onClick={(e) => askClose(id, e.currentTarget)}><X size={13} /></button>
              </div>
            );
          })}
          <button className="tabnew" aria-label="New diagram in a new tab" title="New diagram" onClick={() => newDiagram()}><Plus size={15} /></button>
        </div>
      </div>
      {closing && docs.current.has(closing.id) && (() => {
        const d = docs.current.get(closing.id)!, file = (d.io.file ?? d.io.pending?.file)?.name ?? 'its file';
        return (
          <CloseConfirm key={closing.n} anchor={closing.anchor} name={tabName(closing.id)}
            text={closing.why === 'browser'
              ? 'It is kept only in this browser, so closing it deletes it. Download saves a copy of it first.'
              : closing.why === 'failed'
                ? `Its latest changes could not be written to ${file} (${closing.error}), so closing deletes them. Download saves a copy of the diagram with them first.`
              : closing.why === 'outside'
                ? `${file} changed outside the editor, so its latest changes were not written to it, and closing deletes them. Download saves a copy of the diagram with them first.`
              : closing.why === 'served'
                ? `This page can no longer reach \`fastdraw open\` for ${file}, so closing deletes this copy and any edits the file lacks. Download saves a copy first.`
                : `Its latest changes are not in ${file} yet: the editor is not connected to the file, and closing deletes them. Download saves a copy of the diagram with them first, or open it and press Reconnect.`}
            onDownload={() => files.download(tabName(closing.id).replace(/\.fdraw$/, '').replace(/\s+/g, '-') + '.fdraw', closing.src)}
            onClose={() => closeNow(closing.id)} onCancel={(back) => { setClosing(null); if (back) closing.anchor.focus(); }} />
        );
      })()}

      {ctx && (
        <div className="island dropdown ctx" style={{ left: ctx.x, top: ctx.y }} role="menu" onPointerDown={(e) => e.stopPropagation()}>
          {!LOCAL && single?.kind === 'shape' && opensOf(single.el) && <button role="menuitem" onClick={() => { setCtx(null); goTo(single.el.id); }}><CornerRightDown size={15} />Open {opensOf(single.el)!.replace(/^.*\//, '')}<kbd>{MOD}+Enter</kbd></button>}
          {sel.length === 1 && <button role="menuitem" onClick={() => { setCtx(null); startEdit(sel[0]); }}><Pencil size={15} />Edit text<kbd>Enter</kbd></button>}
          <button role="menuitem" onClick={() => { setCtx(null); act.duplicate(); }}><Copy size={15} />Duplicate<kbd>Ctrl+D</kbd></button>
          {sel.length > 1 && <button role="menuitem" onClick={() => { setCtx(null); act.group(); }}><Group size={15} />Group<kbd>Ctrl+G</kbd></button>}
          {sel.some((id) => ops.find(scene, id)?.el.p.group) && <button role="menuitem" onClick={() => { setCtx(null); act.ungroup(); }}><Ungroup size={15} />Ungroup<kbd>Ctrl+Shift+G</kbd></button>}
          <hr />
          <button role="menuitem" onClick={() => { setCtx(null); act.reorder('front'); }}><ArrowUpToLine size={15} />Bring to front<kbd>Ctrl ⇧ ]</kbd></button>
          <button role="menuitem" onClick={() => { setCtx(null); act.reorder('forward'); }}><ArrowUp size={15} />Bring forward<kbd>Ctrl ]</kbd></button>
          <button role="menuitem" onClick={() => { setCtx(null); act.reorder('backward'); }}><ArrowDown size={15} />Send backward<kbd>Ctrl [</kbd></button>
          <button role="menuitem" onClick={() => { setCtx(null); act.reorder('back'); }}><ArrowDownToLine size={15} />Send to back<kbd>Ctrl ⇧ [</kbd></button>
          <hr />
          <button role="menuitem" className="danger" onClick={() => { setCtx(null); act.remove(); }}><Trash2 size={15} />Delete<kbd>Del</kbd></button>
        </div>
      )}

      {pasteOpen && <PasteDialog onClose={() => setPasteOpen(false)} onLoad={(t, what) => { setPasteOpen(false); io.current = { fileMod: 0, lookMod: 0, written: '' }; load(t, lookSrc, what); }} />}
      {iconToolOpen && (
        <IconDialog look={viewScene.look} value={undefined} iconStyle={iconToPlace.current.style} onClose={() => setIconToolOpen(false)}
          onPick={(n, style) => { setIconToolOpen(false); setPickedIcon({ name: n, style }); rememberIcon({ name: n, style }); setSel([]); setTool('style:icon'); }} />
      )}
      {exportScenes && <ExportDialog scenes={exportScenes} theme={theme} payload={exportPayload()} base={baseName} onClose={() => setExportOpen(false)} onDone={setStatus} />}
      {templateDialog}
    </div>
  );
}

// Why a box's diagram did not open, under the box. Without a folder the editor has only the one file it was given.
function LinkAsk({ file, why, at, onFolder, onClose }: { file: string; why: 'folder' | 'missing' | 'served' | 'several'; at: { x: number; y: number }; onFolder?: () => void; onClose: () => void }) {
  const box = useRef<HTMLDivElement>(null);
  useEscape(onClose);
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    box.current?.focus();
    const away = (e: PointerEvent) => { if (!box.current?.contains(e.target as Node)) close.current(); };
    document.addEventListener('pointerdown', away, true);
    return () => document.removeEventListener('pointerdown', away, true);
  }, []);
  return (
    <div ref={box} tabIndex={-1} className="island closeask" role="dialog" aria-label={`This box opens ${file}`} onPointerDown={(e) => e.stopPropagation()}
      style={{ left: Math.min(Math.max(8, at.x), innerWidth - 308), top: Math.min(Math.max(8, at.y), innerHeight - 170) }}>
      <p><b>This box opens {file}</b><br />{why === 'missing' ? 'That file is not in the folder.' : why === 'several' ? 'The folder has more than one file it could be. Open this diagram from the folder first.' : why === 'served' ? <><code>fastdraw open</code> is not sharing it. If the file is there, run the command again.</>
        : onFolder ? 'Only this diagram is open here. Open its folder to click through.' : 'Only this diagram is open here. Chrome and Edge can open its folder, to click through.'}</p>
      <div className="closeaskbtns">
        <button onClick={onClose}>Close</button>
        {why === 'folder' && onFolder && <button className="primary" onClick={onFolder}>Open folder…</button>}
      </div>
    </div>
  );
}

// Asks before a diagram is closed (see askClose), in a box just above the tab's ✕. Escape, Cancel or a click anywhere
// else keeps the diagram; Cancel has the focus, so Enter does not delete it by accident. Escape and Cancel hand the
// focus back to the ✕ (`back`); a click elsewhere leaves it where the click put it. A resize or a scroll of the tabs
// cancels it, as the box would no longer sit over its tab. While it is open no key is the canvas's (the window's key
// handler skips them), wherever the focus is.
// Download saves the diagram's text as it was when the ✕ was pressed (the menu's Download saves the one on screen).
function CloseConfirm({ anchor, name, text, onDownload, onClose, onCancel }: { anchor: HTMLElement; name: string; text: string; onDownload: () => void; onClose: () => void; onCancel: (back: boolean) => void }) {
  const box = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ left: number; bottom: number } | null>(null);
  useEscape(() => onCancel(true));
  useLayoutEffect(() => {
    const a = anchor.getBoundingClientRect(), w = box.current!.offsetWidth;
    setPos({ left: Math.min(Math.max(8, a.left + a.width / 2 - w / 2), innerWidth - w - 8), bottom: innerHeight - a.top + 10 });
  }, [anchor]);
  const placed = pos != null; // it is hidden until placed, and a hidden button takes no focus
  useEffect(() => { if (placed) box.current?.querySelector<HTMLButtonElement>('button.cancel')?.focus(); }, [placed]);
  const cancel = useRef(onCancel);
  cancel.current = onCancel;
  useEffect(() => {
    const away = (e: PointerEvent) => { if (!box.current?.contains(e.target as Node) && !anchor.contains(e.target as Node)) cancel.current(false); };
    const moved = (e: Event) => { if (!(e.target instanceof Node && box.current?.contains(e.target))) cancel.current(false); };
    document.addEventListener('pointerdown', away, true);
    document.addEventListener('scroll', moved, true); // scroll does not bubble: caught on the way down, from the tab strip too
    window.addEventListener('resize', moved);
    return () => { document.removeEventListener('pointerdown', away, true); document.removeEventListener('scroll', moved, true); window.removeEventListener('resize', moved); };
  }, [anchor]);
  return createPortal(
    <div ref={box} tabIndex={-1} className="island closeask" role="alertdialog" aria-label={`Close ${name}`} aria-describedby="closeask-text"
      style={pos ?? { visibility: 'hidden' }} onPointerDown={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}>
      <p id="closeask-text">Close <b>{name}</b>? {text}</p>
      <div className="closeaskbtns">
        <button className="cancel" onClick={() => onCancel(true)}>Cancel</button>
        <button onClick={onDownload}>Download</button>
        <button className="primary" onClick={onClose}>Close</button>
      </div>
    </div>,
    document.body,
  );
}

function PasteDialog({ onClose, onLoad }: { onClose: () => void; onLoad: (text: string, what: string) => void }) {
  const [v, setV] = useState('');
  const [err, setErr] = useState('');
  useEscape(onClose);
  const open = () => {
    const block = mermaidBlocks(v)[0]?.code;
    const mermaid = block ?? (looksLikeMermaid(v) ? v : undefined);
    if (mermaid === undefined) { onLoad(v, 'pasted diagram'); return; }
    try { onLoad(importMermaid(mermaid).text, 'pasted Mermaid diagram'); }
    catch (e) { if (e instanceof MermaidError) setErr(`Mermaid, line ${e.line}: ${e.message}`); else throw e; }
  };
  return (
    <div className="modal" onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="card" role="dialog" aria-label="Paste diagram text">
        <h3>Paste diagram text</h3>
        <p className="muted">Paste what an assistant wrote: FastDraw text, or a Mermaid flowchart, sequence, ER, state or class diagram, which is laid out as FastDraw boxes and lines. It opens in memory, drawn with the built-in look unless it names its own. Use Download to keep it.</p>
        <textarea autoFocus value={v} onChange={(e) => { setV(e.target.value); setErr(''); }} placeholder={'a: node "Orders API" at 80,80\nb: store "Orders DB" at 320,80\na -> b "writes"'} />
        {err && <p className="err" role="alert">{err}</p>}
        <div className="startbtns">
          <button className="primary" disabled={!v.trim()} onClick={open}>Open</button>
          <button onClick={onClose}>Cancel</button>
        </div>
      </div>
    </div>
  );
}
