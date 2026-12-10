<!-- Paste into AGENTS.md (Codex, OpenCode) or .github/copilot-instructions.md (GitHub Copilot). -->

## Diagrams

Diagrams in this repo are FastDraw files (`.fdraw`), drawn with the look in `.look` files. People edit them visually afterwards.

- Save a new diagram in `docs/diagrams/` unless the person names another place or the repo already keeps its `.fdraw` files somewhere; never at the top of the repo.
- Before drawing, read FastDraw's skill and follow it: `SKILL.md` and the references it points to, in `.claude/skills/fastdraw/`, `.agents/skills/fastdraw/`, `~/.agents/skills/fastdraw/`, `~/.claude/skills/fastdraw/` or `~/.codex/skills/fastdraw/` when it is installed, otherwise at https://github.com/coccor/FastDraw/tree/main/plugins/fastdraw/skills/fastdraw. It is diagram-design by Cathryn Lavery with FastDraw as its output: it says what to draw, how to lay it out, how big, and how to review it. `fastdraw guide` is the reference for the language.
- When asked to explain how something works (the code base or a part of it, a feature being planned), write a Markdown document of short sections, each with a small diagram, and tables or lists at the end, as the skill's "Explaining how something works" says, rather than one large diagram.
- Finish with `fastdraw check <file>` clean, then run `fastdraw render <file>` and look at the PNG.
- `fastdraw check <folder>` and `fastdraw render <folder>` work on every `.fdraw` file under a folder. `fastdraw render <file> --dark` also writes `<file>-dark.png` with the look's dark version, for sites with a dark theme; `--look <name|file.look>` draws with another look without changing the file.
- When the diagram is done, always ask the person what to do next: open it in the editor (run `fastdraw open <file>` in the background, then give them the link it prints in case no browser window appeared; edits save back to the file), preview the PNG (open it in their image viewer), or nothing. Do not open anything before they choose. The first time, `fastdraw open` may stop and print a question instead: which editor to use, the one at fastdraw.dev (hosted) or a smaller local one. Then ask the person with your tool for asking a question, hosted first as the recommended option, each with what the output says about it, and run it again with `--editor hosted` or `--editor local`; the answer is remembered.
- On a docs site (a web page, not a GitHub README), show a diagram with `<fastdraw-diagram src="....fdraw">` from https://fastdraw.dev/embed.js and keep the rendered PNG inside it as the fallback image; see "Embedding a diagram" in FastDraw's README.
- When a diagram needs vendor icons (Azure, AWS, Google Cloud, Kubernetes, product logos) or a font that does not ship with FastDraw, add them to the look by their https:// address from the recommended sources in `fastdraw guide look`, with a fixed version in the address, rather than downloading files into the repo.
- When changing an existing diagram, leave the position, size and styling of existing elements alone unless asked.
- A diagram that already exists as Mermaid (a `.mmd` file or a ```` ```mermaid ```` block in Markdown) is turned into FastDraw with `fastdraw import <file> --dir docs/diagrams`, or redrawn as the skill's import section says; then check it, render it and improve the composition.
- If `fastdraw` is not on the PATH, run it as `npx fastdraw`.
