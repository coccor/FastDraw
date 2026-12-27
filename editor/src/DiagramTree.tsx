// The sidebar's Diagrams tab: the open folder's diagrams as a tree (tree.ts), to go to any of them.
import React, { useEffect, useMemo, useState } from 'react';
import { FileText } from 'lucide-react';
import { LOCAL } from './edition.ts';
import * as files from './files.ts';
import { baseName, linksOf, MAX_ROWS, rowsHere, treeOf, type Branch, type Link } from './tree.ts';
import type { Crumb } from './workspace.ts';

export type Tree = ReturnType<typeof treeOf>;

// The folder's diagrams as a tree, or null when no box there opens another diagram: then the sidebar has no Diagrams tab.
export function useTree(folder: files.Folder | undefined, path: string | undefined, src: string): Tree | null {
  const [read, setRead] = useState<{ root: files.Folder['root']; links: Map<string, Link[]> } | null>(null);
  useEffect(() => {
    if (LOCAL || !folder) return; // the local editor does not follow links between diagrams
    let stale = false;
    // looked up again each time: an agent may have added or changed files since the folder was opened
    const look = async () => {
      const now = await files.scanFolder(folder.root).catch(() => folder);
      const all = await Promise.all(now.files.map(async (f): Promise<[string, Link[]] | null> => {
        try { const h = await files.resolveIn(folder.root, f); return h ? [f, linksOf(f, (await files.readHandle(h)).text)] : null; } catch { return null; }
      }));
      if (!stale) setRead({ root: folder.root, links: new Map(all.filter((x) => x !== null)) });
    };
    look();
    window.addEventListener('focus', look);
    return () => { stale = true; window.removeEventListener('focus', look); };
  }, [folder, path]);
  return useMemo(() => {
    if (!read || !path || read.root !== folder?.root) return null;
    // the diagram on the canvas as it is now, not as it was last read
    const t = treeOf(new Map(read.links).set(path, linksOf(path, src)));
    return t.tree.length ? t : null;
  }, [read, folder, path, src]);
}

export function DiagramTree({ shown, path, trail, onOpen }: { shown: Tree; path: string; trail?: Crumb[]; onOpen: (path: string, way: Crumb[]) => void }) {
  const { tree, loose, cut } = shown;
  const here = rowsHere(tree, path, trail);
  const row = (b: Branch): React.ReactNode => (
    <li key={b.way.map((c) => c.path).join('\n')}>
      <button className={here.has(b) ? 'on' : ''} aria-current={here.has(b) ? 'page' : undefined} title={`${b.name}\n${b.path}`} onClick={() => onOpen(b.path, b.way)}><span>{b.name}</span></button>
      {b.inside.length > 0 && <ul>{b.inside.map(row)}</ul>}
    </li>
  );
  return (
    <nav className="tree" aria-label="Diagrams in this folder">
      <ul>{tree.map(row)}</ul>
      {cut && <p className="muted">Only the first {MAX_ROWS} are shown.</p>}
      {loose.length > 0 && <><h4>Not linked</h4><ul>{loose.map((f) => <li key={f}><button className={f === path ? 'on' : ''} aria-current={f === path ? 'page' : undefined} title={f} onClick={() => onOpen(f, [{ path: f, name: baseName(f) }])}><FileText size={13} /><span>{baseName(f)}</span></button></li>)}</ul></>}
    </nav>
  );
}
