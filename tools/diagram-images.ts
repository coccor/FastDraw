// The comment .github/workflows/diagram-images.yml posts on a pull request that changes a .fdraw file:
// each diagram drawn before and after the change, as fastdraw.dev /gh/ images at fixed commits.
//
//   node tools/diagram-images.ts <files.ndjson>
//
// <files.ndjson> holds the pull request's files, one JSON object per line, as the GitHub API lists them
// ({ filename, status, previous_filename }). BASE_REPO and BASE_SHA name the commit the branch started
// from, HEAD_REPO and HEAD_SHA the pull request's last commit. Prints the comment, or nothing when no
// diagram changed.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

export type PrFile = { filename: string; status: string; previous_filename?: string };
export type Commit = { repo: string; sha: string };

/** Starts the comment, so the workflow finds and updates it instead of adding another. */
export const MARKER = '<!-- fastdraw-diagram-images -->';
const SITE = 'https://fastdraw.dev';
const MAX = 20;

const isDiagram = (p: string | undefined): p is string => !!p && /\.fdraw$/i.test(p);

/** The image address for a file at a commit; each path part is encoded once, as /gh/ decodes it once. */
export function imageUrl(at: Commit, path: string): string {
  return `${SITE}/gh/${at.repo}/${at.sha}/${path.split('/').map(encodeURIComponent).join('/')}`;
}

// a link to the editor around the image, which follows the reader's GitHub theme
function picture(at: Commit, path: string, alt: string): string {
  const url = imageUrl(at, path);
  return `<a href="${url}?edit"><picture><source media="(prefers-color-scheme: dark)" srcset="${url}?theme=dark">`
    + `<img alt="${attr(alt)}" src="${url}"></picture></a>`;
}

const attr = (s: string) => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/\|/g, '&#124;');

// a path as inline code, fenced by more backticks than it holds
function code(s: string): string {
  const run = Math.max(0, ...(s.match(/`+/g) ?? []).map((r) => r.length));
  const fence = '`'.repeat(run + 1);
  return `${fence}${run ? ' ' : ''}${s}${run ? ' ' : ''}${fence}`;
}

/** The comment for a pull request's files, or '' when none of them is a diagram. */
export function imagesComment(files: PrFile[], base: Commit, head: Commit): string {
  const rows = files.flatMap((f) => {
    const before = f.status === 'added' ? null : (f.previous_filename ?? f.filename);
    const after = f.status === 'removed' ? null : f.filename;
    const b = isDiagram(before ?? undefined) ? before : null;
    const a = isDiagram(after ?? undefined) ? after : null;
    if (!a && !b) return [];
    return [{ before: b, after: a }];
  });
  if (!rows.length) return '';
  const shown = rows.slice(0, MAX);
  const parts = [
    MARKER,
    `Diagrams this pull request changes, drawn by fastdraw.dev at ${base.sha.slice(0, 7)} (before) and ${head.sha.slice(0, 7)} (after). Click one to open it in the editor.`,
  ];
  for (const r of shown) {
    const title = r.before && r.after && r.before !== r.after ? `${code(r.before)} → ${code(r.after)}` : code((r.after ?? r.before)!);
    parts.push(
      `#### ${title}`,
      '| Before | After |\n|---|---|\n'
        + `| ${r.before ? picture(base, r.before, `${r.before} before`) : '*new file*'} `
        + `| ${r.after ? picture(head, r.after, `${r.after} after`) : '*deleted*'} |`,
    );
  }
  if (rows.length > MAX) parts.push(`${rows.length - MAX} more diagrams are not shown.`);
  return parts.join('\n\n') + '\n';
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const env = (k: string) => {
    const v = process.env[k];
    if (!v) throw new Error(`${k} is not set`);
    return v;
  };
  const files = readFileSync(process.argv[2], 'utf8').split('\n').filter((l) => l.trim()).map((l) => JSON.parse(l) as PrFile);
  process.stdout.write(imagesComment(files, { repo: env('BASE_REPO'), sha: env('BASE_SHA') }, { repo: env('HEAD_REPO'), sha: env('HEAD_SHA') }));
}
