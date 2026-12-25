// The same diagram open in two windows of the editor. Each window stores its whole copy, so before one stores over a
// version another window made, the two are compared by their undo history: a stored version is replaced only by one
// that contains it, so whatever is replaced is still an undo or a redo away.
import type { StoredDoc } from './workspace.ts';

export type Copy = Pick<StoredDoc, 'src' | 'look' | 'name' | 'past' | 'future'> & { lookFile?: unknown };
export type Agreed = Pick<StoredDoc, 'src' | 'look' | 'name'>; // what this window last read or wrote

/** What this window's copy is to the stored one: `newer` contains it, `older` is contained in it, `apart` is neither. */
export function compare(mine: Copy, stored: Copy, agreed: Agreed | undefined): 'newer' | 'older' | 'apart' {
  if (stored.src === mine.src && stored.look === mine.look && stored.name === mine.name) return 'newer';
  // A look and a name have no history: who changed them since they were last the same says which is newer. A look
  // file is read from disk by every window.
  const theirs = (k: 'look' | 'name') => (k === 'name' || !mine.lookFile) && stored[k] !== mine[k] && stored[k] !== agreed?.[k];
  const ours = (k: 'look' | 'name') => (k === 'name' || !mine.lookFile) && stored[k] !== mine[k] && mine[k] !== agreed?.[k];
  // a new diagram nothing was drawn in: there is nothing of its own to keep
  if (!mine.src.trim() && !mine.past.length && !mine.future.length && !ours('look') && !ours('name')) return 'older';
  if (stored.src === mine.src) return !theirs('look') && !theirs('name') ? 'newer' : ours('look') || ours('name') ? 'apart' : 'older';
  const here = mine.past.includes(stored.src) || mine.future.includes(stored.src);
  const there = stored.past.includes(mine.src) || stored.future.includes(mine.src);
  // each contains the other after an undo in one of them: the one that did not change since follows
  if (here && !(there && mine.src === agreed?.src)) return theirs('look') ? 'apart' : 'newer';
  return !there || ours('look') ? 'apart' : 'older';
}

/** The undo steps the stored version has and this copy lacks (an edit a file's own change replaced, for one), oldest first. */
export function missingSteps(mine: Copy, stored: Copy): string[] {
  const has = new Set([mine.src, ...mine.past, ...mine.future]);
  return stored.past.filter((s) => !has.has(s));
}
