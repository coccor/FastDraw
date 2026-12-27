# Backlog

Remove an item when it ships. Triaged 2026-12-03.

## Open

### Before and after images on a PR that changes a diagram (probe)

**Why:** A `.fdraw` diff shows coordinates. This tests whether pictures help.

**What:** `.github/workflows/diagram-images.yml` comments base and head images.

**Acceptance criteria:**
- A PR here that changes a `.fdraw` gets one comment with both images
- If the owner opens them on the next five such PRs, a GitHub Action for any repository is next; if none, dropped

## New capabilities

From the owner's 2026-12-03 ideas round; unordered. Live editing and a hosted model need a server, which `AGENTS.md` § 2.2–2.3 rule out today: the owner decides first.

### Turn a picture of a diagram into an editable diagram

**Why:** Many diagrams exist only as pictures: whiteboard photos, slide screenshots, old Visio or draw.io exports. Nobody can change them.

**Acceptance criteria:**
- A photo or screenshot of a box-and-arrow diagram becomes a `.fdraw` file with its boxes, labels and arrows, and `check` passes
- A picture it cannot read is refused with a reason, not turned into a wrong diagram

### Draw a diagram while you talk

**Why:** In a design meeting the system is described out loud and drawn later, if ever.

**Acceptance criteria:**
- Describing a system out loud builds the diagram in the editor as you speak
- A spoken correction, such as "the cache sits in front of the API", changes the diagram
- The result is a `.fdraw` file

### Edit a diagram together, live

**Why:** People draw together in meetings, as in Excalidraw and Miro.

**Acceptance criteria:**
- Several people with one link edit the same diagram at once and see each other's cursors and edits within a second
- The result saves as one `.fdraw` file

### Present a diagram step by step

**Why:** People redraw a system in slides to build it up one part at a time.

**Acceptance criteria:**
- A diagram can mark steps, each showing more of it, with a note per step
- The browser presents the steps one by one; they export to PDF and PPTX

### Make a diagram on fastdraw.dev without a terminal

**Why:** The first draft needs a coding agent today, which leaves out most PMs, architects and students.

**Acceptance criteria:**
- Typing a description on fastdraw.dev gives an editable diagram in under a minute, with nothing to install
- Use is rate limited, so the hosted model cannot be run up by one visitor

## Parked

| Item | Why it is parked | Reopens when |
|---|---|---|
| Chart settings and polygon corners in the panel | 2026-12-03: no diagrams outside ours show the need | A user asks |
| More Mermaid types in `fastdraw import` | 2026-12-03: Gantt and mindmap are 2–3% of public Mermaid; guide covers them | A user asks |
| `fastdraw check --json` and `describe` | 2026-12-03: `check` already prints file, line and level | An integration needs more |
| The Rust crate as the only renderer, via WebAssembly | 2026-11-19, owner: not worth it yet | The owner brings it back |
| A whole folder through `fastdraw open` and VS Code, paid | 2026-11-26, owner: one diagram free; folder server `src/serve.ts` at 6e47298 | Enough users for a paid tier |
| Export to draw.io and other tools in core | 2026-11-23, owner: it "takes users away from us"; see `coccor/fastdraw-drawio` | The owner asks for it |
| Lows: stale `setup` files; unstamped skill; card-row label/value; chip `value=`; `{code: x}` styled; `isBundledLook` type; style lists; `#rrggbbaa` chips; check colours; unplaced legends; Add-a-legend `like.ID`; slab end-label/name; outline gaps (nesting, turns); crafted-input costs; stack test; axis NaN; badge 600; box over lines; control bytes; `{h2:…}`…`{pullquote:…}` runs; Mermaid-as-Markdown; new Unicode letters; `*{{` wraps; `**` hints (braces, captions, escapes); skill icons (vendor looks, captions, `sub=`); version check cut short; icon-caption marks; run widths; timing test; pointer limits (`editor.md`); an agent's write and a person's edit at once (overwrites, closed in-place edits, presses mid-re-read); a selection or copy of an id-less element follows its line number when lines above move (undo, reorder, look or canvas lines, agents); mixed bring-to-front; panel actions on draft lines; identical rows swap comments; `/gh/` whole-file reads, `%` names, look `%2F`; failed-reconnect pick, cross-window close (#151/#152); `opens=` symlinked to a hidden file (read, never lent); hidden diagrams in a picked folder; huge linked files in `fastdraw open` | Rounds 9–145: rare inputs, edits at once | One bites |
