# Telling agents about FastDraw

There is one skill, in [`../plugins/fastdraw/skills/fastdraw/`](../plugins/fastdraw/skills/fastdraw/SKILL.md). It is
[diagram-design](https://github.com/cathrynlavery/diagram-design) by Cathryn Lavery (MIT), shipped whole: its
`SKILL.md`, references, example drawings and scripts, unchanged except for the front matter and a "FastDraw
output" section at the top that has it write `.fdraw` files. To update it, copy a newer diagram-design over the
folder and put those two back. `fastdraw guide` is the language. The skill reaches agents these ways:

| Agent | How | What it installs |
|---|---|---|
| Claude Code | `/plugin install fastdraw --marketplace coccor/fastdraw` | the `fastdraw` plugin from [`.claude-plugin/marketplace.json`](../.claude-plugin/marketplace.json), for the user |
| Codex, OpenCode, Cursor and others | `npx skills add coccor/fastdraw -g` | the skill in `~/.agents/skills/fastdraw/` and each chosen agent's folder ([skills.sh](https://skills.sh) finds it through the plugin manifest) |
| GitHub Copilot | `npx fastdraw setup copilot` | `AGENTS-snippet.md` as a section of `.github/copilot-instructions.md` |
| A repository that commits its instructions | `npx fastdraw setup claude` or `setup agents` | the whole skill folder as `.claude/skills/fastdraw/`, or `AGENTS-snippet.md` as a section of `AGENTS.md`, which points to the skill |
| Chat assistants | none | Ask it to read https://fastdraw.dev/llms.txt first (or paste that file in), then paste the reply into the editor with "Paste diagram text" |

The plugin's `version` in `plugin.json` is the npm package's: `npm version` sets it (`tools/syncPluginVersion.ts`),
and decides when an installed plugin updates; the marketplace installs from `main`, so a new install, and an
update once the version on `main` changes, get the skill as it is on `main`.
`claude plugin validate .` checks the marketplace and the plugin.

## Diagrams on a docs site

A README on GitHub can only show the PNG from `fastdraw render`. A docs site (Starlight, Docusaurus,
VitePress, plain HTML) can show the `.fdraw` file itself with the `<fastdraw-diagram>` element from
https://fastdraw.dev/embed.js, keeping the PNG inside it for readers without JavaScript. Both instruction
files above tell the agent to do that; the element is described under "Embedding a diagram" in the
main README.

## Why the skill and the look are diagram-design's (2026-12-04)

Until 0.8 FastDraw had its own guide for each of 44 kinds of diagram, written after diagram-design, and
its own look. Diagrams written from them kept differing from diagram-design's: an agent that had both
skills installed still worked from FastDraw's guides, and copying diagram-design's rules across one at a
time kept missing some. The owner chose to use diagram-design as it is, look included, and to keep as
little of FastDraw's as possible. So the kind guides, `examples/kinds/`, `compare/kinds/` and the
`reference` look file are gone (a diagram that still says `look reference` draws in the built-in look,
`reference-dark` in Night); the skill is diagram-design's; the built-in look and Night are its style
guide in light and dark, with its arrowheads, leader dots, line hops (`hop=1`) and chart colours as look
keys; and the old built-in look ships as `look classic`. `fastdraw guide` is now the language and the
look format only, and `fastdraw guide list` says where choosing the kind went.

Where diagram-design disagrees with itself, `SKILL.md` and `references/style-guide.md` win over the
examples: line labels at 0.06em spacing, group labels in `soft`, replies dashed 5,4.
