// Which diagram opens which (opens=), as the tree the sidebar's Diagrams tab shows. It is worked out from the files each
// time, so there is nothing to keep up to date. A diagram two boxes open is under both; one that opens a diagram above it
// is not drawn going round.
import { parseStatements } from '../../src/parse.ts';
import { isDiagramPath } from '../../src/scene.ts';
import { pathFrom } from './files.ts';
import type { Crumb } from './workspace.ts';

export type Link = { to: string; name: string };
export type Branch = { path: string; name: string; way: Crumb[]; inside: Branch[] };
export const baseName = (p: string) => p.replace(/^.*\//, '').replace(/\.fdraw$/i, '');
export const MAX_ROWS = 500; // files are untrusted: boxes that open each other's diagrams could make a tree without end

export function linksOf(path: string, text: string): Link[] {
  return parseStatements(text).flatMap((s): Link[] => {
    const v = s.toks.find((t) => t.t === 'prop' && t.k === 'opens')?.v, to = v && isDiagramPath(v) ? pathFrom(path, v) : null;
    return to ? [{ to, name: (s.toks.find((t) => t.t === 'str')?.v ?? '').replace(/\\n|\s+/g, ' ').trim() || baseName(to) }] : [];
  });
}

export function treeOf(links: Map<string, Link[]>): { tree: Branch[]; loose: string[]; cut: boolean } {
  const all = [...links.keys()], opened = new Set([...links].flatMap(([p, l]) => l.filter((x) => x.to !== p && links.has(x.to)).map((x) => x.to)));
  const seen = new Set<string>();
  let rows = 0, cut = false;
  const room = () => rows < MAX_ROWS || !(cut = true);
  const grow = (path: string, name: string, above: Crumb[]): Branch => {
    seen.add(path); rows++;
    const way = [...above, { path, name }], own = new Set<string>();
    const inside = (links.get(path) ?? []).filter((l) => links.has(l.to) && !way.some((c) => c.path === l.to) && !own.has(l.to) && own.add(l.to));
    return { path, name, way, inside: inside.flatMap((l) => (room() ? [grow(l.to, l.name, way)] : [])) };
  };
  const tops = all.filter((p) => !opened.has(p) && links.get(p)!.some((l) => links.has(l.to)));
  const tree = tops.flatMap((p) => (room() ? [grow(p, baseName(p), [])] : []));
  // Diagrams that open each other have none on top, as when a detail has a box back to the overview. The one that leads
  // to the most diagrams stands in, then the one highest in the folders, the one that opens the most, the first by name.
  const next = (p: string) => new Set(links.get(p)!.map((l) => l.to).filter((to) => to !== p && links.has(to)));
  const reach = (p: string) => { const got = new Set([p]); for (const q of got) for (const to of next(q)) got.add(to); return got.size; };
  const rest = all.filter((p) => opened.has(p) && !seen.has(p)).map((p) => ({ p, reach: reach(p), deep: p.split('/').length, opens: next(p).size }));
  rest.sort((a, b) => b.reach - a.reach || a.deep - b.deep || b.opens - a.opens || (a.p < b.p ? -1 : 1));
  for (const { p } of rest) if (!cut && !seen.has(p) && room()) tree.push(grow(p, baseName(p), []));
  return { tree, loose: all.filter((p) => !opened.has(p) && !links.get(p)!.some((l) => links.has(l.to) && l.to !== p)), cut };
}

// The rows that are the open diagram. Under two boxes it is the one the way here went through (it may have started below
// the top); when that way is not in the tree any more, or there was none, every row of it.
export function rowsHere(tree: Branch[], path: string, trail?: Crumb[]): Set<Branch> {
  const all: Branch[] = [], walk = (b: Branch) => { if (b.path === path) all.push(b); b.inside.forEach(walk); };
  tree.forEach(walk);
  const same = trail ? all.filter((b) => b.way.length >= trail.length && trail.every((c, i) => b.way[b.way.length - trail.length + i].path === c.path)) : [];
  return new Set(same.length ? same : all);
}
