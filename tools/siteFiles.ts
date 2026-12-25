// Plain-text files the website serves for agents: llms.txt (how to use FastDraw, the language guide
// and the built-in look's styles) and the guides under /guide/. Built from guide/ so the site and
// `fastdraw guide` never disagree.
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { defaultLook } from '../src/look.ts';
import { sizesReport } from '../src/sizes.ts';

const SITE = 'https://fastdraw.dev';

export function siteFiles(root: string): Map<string, string> {
  const dir = join(root, 'guide');
  const names = readdirSync(dir).filter((f) => f.endsWith('.md')).map((f) => f.slice(0, -3)).sort();
  const files = new Map<string, string>();
  for (const n of names) files.set(`guide/${n}.md`, readFileSync(join(dir, `${n}.md`), 'utf8'));

  files.set('llms.txt', `# FastDraw

> FastDraw diagrams are small text files (\`.fdraw\`) that an AI agent writes, placing every element itself, and a person edits afterwards on a canvas in the browser editor at ${SITE}/edit/. Edits there are saved back into the same text.

How to use this file:

- If you can run commands, use the command-line tool through npx; nothing needs installing first. Every \`fastdraw ...\` command below works as \`npx fastdraw ...\`. Always finish with \`npx fastdraw check <file>\` clean and look at the PNG from \`npx fastdraw render <file>\`.
- What to draw and how to lay it out are in FastDraw's skill, diagram-design by Cathryn Lavery with FastDraw as its output. Read its SKILL.md and the references it points to at https://github.com/coccor/FastDraw/tree/main/plugins/fastdraw/skills/fastdraw before you draw.
- If you cannot run commands, follow the guide without them: the output of \`fastdraw sizes\` for the built-in look is at the end of this file. Check your own work by the rules in the guide. Give the person the finished diagram as one code block and tell them to paste it into ${SITE}/edit/ with "Paste diagram text".
- To make a coding agent always know about FastDraw, install its skill: \`npx skills add coccor/fastdraw\` in the repository, or with \`-g\` for every repository (Claude Code, Codex, OpenCode, Cursor and others), or in Claude Code \`/plugin install fastdraw --marketplace coccor/fastdraw\`.

## The language guide (\`fastdraw guide\`)

${files.get('guide/guide.md')!.replace(/^# FastDraw guide\n+/, '')}

## The built-in look (\`fastdraw sizes\`)

\`\`\`
${sizesReport(defaultLook()).trim()}
\`\`\`
`);
  return files;
}
