# Contributing

FastDraw is written in TypeScript. Working on it needs Node 22.18 or later, because the sources run as TypeScript directly.

```
git clone https://github.com/coccor/fastdraw.git
cd fastdraw
npm install
bin/fastdraw check assets/example.fdraw
npm run dev                                  # the website and editor, at http://localhost:5199
```

## Checks

```
npm test              # core tests
npm run typecheck
npm run test:e2e      # editor tests (Playwright); builds dist-editor/ first when it is missing. On CI a test that passes only on a retry is listed in the job summary
npm run build:editor  # static site in dist-editor/, with embed.js
npm run build:embed   # embed.js alone, in dist-embed/
npm run build:local   # the smaller editor `fastdraw open --editor local` serves, in dist-local/ (its e2e test needs it)
python3 tools/check_budgets.py  # AGENTS.md and the docs it routes to, within their word budgets (budgets.json)
```

Pull requests need the CI checks to pass before they merge. A change in behaviour comes with a test.

A pull request that changes a `.fdraw` file gets a comment with each changed diagram drawn before and after,
from fastdraw.dev's `/gh/` images (`.github/workflows/diagram-images.yml`, written by `tools/diagram-images.ts`).
The images are drawn by the renderer live on fastdraw.dev, not the one in the pull request. Pull requests from
forks get no comment.

### The Rust renderer

`crates/fastdraw-render` is a Rust port of the renderer that must draw exactly what the TypeScript draws. A
change to the renderer (`src/`, the bundled looks, icons or fonts, or `editor/src/embed/theme.ts`) needs the same
change in the crate, in the same pull request; CI fails otherwise. With Rust (stable) installed:

```
npm run rust:data     # regenerate crates/fastdraw-render/data/ (never edit it by hand); commit what changes
npm run rust:cases    # regenerate crates/fastdraw-render/tests/geometry.json
npm run rust:parity   # the TypeScript's answers for every parity case, in target/parity/; fails if an SVG element repeats an attribute
cargo test --release  # the crate's tests, and its answers compared with target/parity/
npm run rust:parity -- --check-links  # after cargo test: the crate's share links decode to the same diagrams
```

A new language feature also needs a case in `crates/fastdraw-render/tests/coverage/`:
`npm run rust:parity -- --coverage` lists what no case uses.

## Releases and deployment

- **fastdraw.dev** deploys from `main` through Cloudflare Workers Builds (`wrangler.jsonc`). Pull
  requests get a preview build.
- **The npm package** is published by `.github/workflows/release.yml` when a version tag `vX.Y.Z` is pushed,
  and **the VS Code extension** by `vscode-release.yml` for a tag `vscode-vX.Y.Z` (`vscode/README.md`). A
  release is one pull request: `npm version minor --no-git-tag-version` (or `patch`; it also sets
  `plugin.json` and the crate's version), the extension's version in `vscode/package.json` when it changes,
  and the skill's "newer than" check in `SKILL.md` raised to the version before it, naming a style only
  the new `fastdraw sizes` lists within its first 5,000 characters (a test holds this), so agents on an older fastdraw update. A release that adds to the language
  or the looks is `minor`. Plugin and `npx skills` users read the skill on `main`, so after CI, the review
  and the owner's go, tag the pull request's last commit (up to date with `main`) and push the tags
  (`git tag vX.Y.Z <commit> && git push origin vX.Y.Z`); merge it, with a merge commit, once npm serves the
  version. Merged first, agents would be told to stop until it does.
- **`minimatch` is overridden to 11.x** in `vscode/package.json` and `vscode/publish/package.json`, because
  `@vscode/vsce` 4.1.1 asks for 10.x, which has two open advisories. Remove both overrides when `vsce` asks
  for 11.0.8 or newer.
- **The Rust crate** (`fastdraw-render`) is not published to crates.io (`publish = false`); FastPad depends
  on it from this repository at a fixed commit. The release workflow still checks it before `npm publish`,
  and `npm version` writes the version into `crates/fastdraw-render/Cargo.toml` and `Cargo.lock` too.

## Repository layout

| Path | What it is |
|---|---|
| `src/` | Core: parser, look loader, arrow router, SVG renderer, checker, text-edit operations |
| `src/cli.ts`, `bin/fastdraw` | The command-line tool |
| `guide/` | What `fastdraw guide` prints: the language (`guide.md`) and the look format (`look.md`) |
| `plugins/fastdraw/skills/fastdraw/` | The agent skill: diagram-design's, with its references and assets, and a FastDraw section in `SKILL.md`. `agents/README.md` says how to update it from diagram-design |
| `src/defaultLook.ts` | The built-in look, used when a diagram names none |
| `agents/` | Thin instruction files that point coding agents at `fastdraw guide` |
| `looks/classic.look` | Classic: the built-in look before 0.8 (tomato accent on white cards), and `classic-dark.look` its dark version |
| `looks/whiteboard.look` | Whiteboard: an online-whiteboard look with pastel sticky notes, white rounded shapes, curved connectors and one blue accent. Samples in `examples/whiteboard/` |
| `looks/night.look` | Night: the built-in look's dark version, diagram-design's dark skin with the same styles; the dark theme draws a diagram with no look line in it |
| `looks/*-dark.look` | The dark version of each look that ships, named by its light look's `dark` line, with the same styles, shapes, sizes and fonts |
| `looks/shade.look` | Shade: hairline boxes that cast a hatched shadow. Edited by hand; `tools/gen-style-looks.py` made the first version and is out of date |
| `test/fixtures/looks/` | Copies of the six looks that moved to [coccor/fastdraw-looks](https://github.com/coccor/fastdraw-looks) (engraved, headline, keys, listing, offset, transit). The renderer tests draw with them; the repository is where they are changed |
| `src/githublooks.ts` | What the editor's **From GitHub** finds: reads `owner/repo` or a link, lists the repository's `.look` files, and names each by its raw.githubusercontent.com address |
| `editor/` | The browser editor (Vite + React) |
| `editor/src/embed/` | `<fastdraw-diagram>`, built as `embed.js` by `vite.embed.config.ts` |
| `vscode/` | The VS Code extension: a preview drawn by `src/` and the checker's problems in the Problems panel. Its own `npm ci`, tests and `.vsix`; see `vscode/README.md` |
| `worker/` | The fastdraw.dev Worker: diagrams as SVG images at `/gh/*` and `/s/*`, for GitHub |
| `crates/fastdraw-render/` | The renderer as a Rust crate, checked against the TypeScript by `tools/rust-parity.ts` |
| `examples/` | Diagrams written by agents from the guides, and looks used in tests |
| `compare/` | Renders next to the diagram-design originals, plus editor screenshots |
| `fonts/` | Geist, Geist Mono and Instrument Serif (the built-in look), Libre Caslon Display (the classic look), Newsreader, Libre Franklin and Sketch Hand (SIL Open Font License, texts included) |
| `assets/` | The icon, the diagrams shown in the README with their sources, the gallery renders and the editor screenshot |
| `test/`, `e2e/` | Core tests and editor tests |
| `bench/` | The diagram benchmark: an agent with this checkout's skill draws each case, and judges that see only the picture score it. Run by hand before and after a skill or guide change; see `bench/README.md` |
