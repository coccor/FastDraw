# Backlog

Decided work in order, then work set aside. Remove an item when it ships. Triaged 2026-12-03.

## Open

### Know which e2e tests are flaky, and stop the embed ones

**Why:** 8 of the last 30 green CI runs passed a test only on retry; a real failure is easy to wave off.

**What:** Name each flaky test, fix the embed ones, show the count. Timebox: two hours.

**Acceptance criteria:**
- The CI job summary shows the flaky count and names
- `e2e/embed.spec.ts` passes 20 local runs under `--repeat-each` without a retry
- A test still flaky is named here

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
- Dropped if the owner opens none on the next five such PRs

## Parked

| Item | Why it is parked | Reopens when |
|---|---|---|
| Chart settings and polygon corners in the panel | 2026-12-03: no diagrams outside ours show the need | A user asks |
| More Mermaid types in `fastdraw import` | 2026-12-03: Gantt and mindmap are 2 to 3% of public Mermaid; guides cover them | A user asks |
| `fastdraw check --json` and `describe` | 2026-12-03: `check` already prints file, line and level | An integration needs more |
| The Rust crate as the only renderer, via WebAssembly | 2026-11-19, owner: not worth it yet | The owner brings it back |
| A whole folder through `fastdraw open` and VS Code, paid | 2026-11-26, owner: one diagram free; folder server `src/serve.ts` at 6e47298 | Enough users for a paid tier |
| Export to draw.io and other tools in core | 2026-11-23, owner: it "takes users away from us"; see `coccor/fastdraw-drawio` | The owner asks for it |
