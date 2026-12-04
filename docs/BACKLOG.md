# Backlog

Decided work in order, then work set aside. Remove an item when it ships. Triaged 2026-12-03.

## Open

### Rename a table from the panel

**Why:** The panel shows every element's name except a table's, which only a double-click on its header reaches.

**Acceptance criteria:**
- With one table selected, the panel shows its name in a field; a change is one small text edit
- Other panels are unchanged

### Before and after images on a PR that changes a diagram (probe)

**Why:** Reviewers of a `.fdraw` change read coordinates. A probe shows whether pictures get looked at before an Action is built.

**What:** A workflow posts `/gh/*` image links for base and head. Public repositories only.

**Acceptance criteria:**
- A PR here that changes a `.fdraw` gets one comment with both images
- If the owner opens them on the next five such PRs, a GitHub Action for any repository is next; if none, dropped

## New capabilities

Added 2026-12-03 from an ideas round with the owner; not ordered yet. Live editing and a hosted model need a server and model calls, which § 2.2 and § 2.3 of `AGENTS.md` rule out today ("No accounts"; the Worker as the only hosted server side): the owner decides that before either is built.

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

**Why:** People draw together in meetings; it is what Excalidraw and Miro win on.

**Acceptance criteria:**
- Several people with one link edit the same diagram at once and see each other's cursors and edits within a second
- The result saves as one `.fdraw` file

### Present a diagram step by step

**Why:** People explaining a system redraw it in slides to build it up one part at a time.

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
| More Mermaid types in `fastdraw import` | 2026-12-03: Gantt and mindmap are 2 to 3% of public Mermaid; guides cover them | A user asks |
| `fastdraw check --json` and `describe` | 2026-12-03: `check` already prints file, line and level | An integration needs more |
| The Rust crate as the only renderer, via WebAssembly | 2026-11-19, owner: not worth it yet | The owner brings it back |
| A whole folder through `fastdraw open` and VS Code, paid | 2026-11-26, owner: one diagram free; folder server `src/serve.ts` at 6e47298 | Enough users for a paid tier |
| Export to draw.io and other tools in core | 2026-11-23, owner: it "takes users away from us"; see `coccor/fastdraw-drawio` | The owner asks for it |
| A double-click at the end of a long card-row label opens the row's value (review round 9, Low) | 2026-12-04: only when the label crosses the card's middle and the row has a value; the field shows the value, so Escape recovers | A user edits the wrong field, or card editing is next changed |
| `fastdraw check` misses `value=` overlaps for a chip value (`value="{badge: 9}"`) and for `title.align=right` (review round 9, Low) | 2026-12-04: rare combinations, and the overlap shows in the render | An agent ships one, or the value check is next changed |
