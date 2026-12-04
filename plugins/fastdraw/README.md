# FastDraw plugin for Claude Code

This plugin adds one skill, `fastdraw`. When you ask Claude Code for a diagram (architecture, request flow, sequence, flowchart, swimlane, data model, chart), the skill has it write the diagram as a `.fdraw` text file: one element per line, with exact coordinates. Claude then runs `fastdraw check` on the file, which reports overlapping boxes, arrows that cross a box, colliding labels and text that does not fit, each with a line number, and fixes them before showing you the result. You can open the same file in the browser editor and move things by hand; your edits are saved back into the file as small text changes.

```
/plugin install fastdraw --marketplace coccor/fastdraw
```

Then ask for a diagram in any repository. Language reference, examples and the editor: https://fastdraw.dev and https://github.com/coccor/FastDraw.

## What it runs, sends and fetches

The plugin has no hooks and no MCP server. The skill lets Claude run one command without asking while the skill is in use, the `fastdraw` command-line tool, as `npx -y fastdraw …` (or `npx -y fastdraw@latest …`, or `fastdraw …` when it is installed): mostly `guide`, `check`, `render` and `open`, sometimes `import` or `sizes`. No other command is pre-approved; Claude asks you before running anything else.

The skill is diagram-design, copied with its Python scripts. When it imports a diagram from draw.io, Excalidraw, PlantUML or Mermaid it may ask to run one of `scripts/*_extract.py`, which read only the file you name and write only where `--out` says. During its first-time style questions it may ask to fetch a website you name, to take colours and fonts from it. Its other scripts ship but are not used: `self_check.py`, `verify_geometry.py` and the `export_*.py` helpers (FastDraw's `check` and `render` do their work), `report_issue.py` (which would file issues in diagram-design's repository with `gh`) and `mcp_server.py` (no MCP server is registered).

- **npm:** `npx` downloads the `fastdraw` package from registry.npmjs.org. `fastdraw guide` (without a topic) also asks the registry, at most once a day, whether a newer version exists, and keeps the answer in a cache file; skipped on CI and when `FASTDRAW_NO_UPDATE_CHECK` is set.
- **Looks, icons and fonts on the web:** any command that draws or measures (`check`, `render`, `sizes`, `icons`, `preview-look`, `import`) fetches a look, icon or font named by an `https://` address, whether the diagram, its look or a `--look` option names it: for example from raw.githubusercontent.com or jsDelivr (cdn.jsdelivr.net, and data.jsdelivr.com to list an icon package's files). Fetched files are kept in a cache folder; `--offline` uses only that cache. Local `.look` files and the font and icon folders they name are read from disk.
- **`fastdraw open`** starts a server on 127.0.0.1 under a random token and opens the editor in your browser: the one at https://fastdraw.dev/edit/, or with `--editor local` a smaller one the server itself serves, which makes no request to fastdraw.dev at all. The first time it asks which (or, run by Claude, stops so Claude can ask you) and keeps the answer in a settings file (`~/.config/fastdraw/settings.json` on Linux). The server shares only that diagram and the files it needed when opened: the `.look` file it names, that look's dark look, and their font and icon files. It lists and reads nothing else in the folder, and writes only that diagram and look file. With the hosted editor, the server's address, token and the diagram's path go after the `#` in the editor's address, which the browser never sends to fastdraw.dev; the editor then loads the diagram from the local server, so it is not uploaded. `--editor` points it at another copy of the editor; `--no-browser` prints the address instead.
- **The editor** keeps the diagrams you open in your browser's storage (IndexedDB) when the browser allows it, so a reload keeps them. Like the CLI, it fetches looks, icons and fonts named by an `https://` address, and its **From GitHub** look picker asks api.github.com for a repository's `.look` files.
- **Docs pages:** when you ask for a diagram on a documentation site, the skill has Claude add `<fastdraw-diagram src="….fdraw">` with a script tag for https://fastdraw.dev/embed.js. Each reader's browser then loads `embed.js`, the `.fdraw` file from the docs site, a look file the diagram names by path from the docs site or by `https://` address from that address (a look that ships with FastDraw needs nothing), and any icons and fonts the look names by `https://` address.

FastDraw has no analytics or telemetry, and sends your diagrams nowhere. The skill does not file issues; when something fails it gives you the link to report it yourself.

## License

The plugin's files are MIT, as the rest of the repository (`LICENSE` at its root). The skill in `skills/fastdraw/` is diagram-design, MIT, © 2025 Cathryn Lavery (its own `LICENSE`); the icons it bundles are listed with their licences in its `THIRD_PARTY_LICENSES.md`.
