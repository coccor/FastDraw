# Text, cards and containers in FastDraw diagrams

**Goal:** a FastDraw diagram drawn by the skill carries as much explanation as diagram-design's page does: the summary cards with numbered steps and bullet lists, prose notes, tier containers, and a legend heading named for what it explains. Today the skill tells the agent to leave the cards out, and card rows that do not wrap make every sentence a layout problem, so agents cut text.

**Why now:** the owner compared the two on real prompts (2026-12-07): diagram-design "embraces text … cards, lists … containers", FastDraw "tries to do everything as a diagram". The causes, from reading the skill, guide and checker:

1. `plugins/fastdraw/skills/fastdraw/SKILL.md:26` ("No HTML page, card or wrapper goes around it") and `:34` ("Full editorial cards … have no FastDraw form; leave them out") drop diagram-design's page: header, summary cards, footer. In the platform-overview comparison the cards take about a quarter of the page.
2. Card rows never wrap. `check` says "widen it or shorten the row" (`src/check.ts:283`), and the card's height is the agent's arithmetic. There is no list row.
3. The skill maps `zone` only to a trust boundary (`SKILL.md:28`); tier groups and a store drawn inside its service have no FastDraw form in the skill or the guide's "Drawing what has no style".
4. `legend` writes "Legend" unless given `title=`, and the guide mentions `title=` in passing.

---

## Key assumptions and what the owner decides

| # | Assumption | Decide |
|---|---|---|
| A1 | **Auto height is written `WxAuto`**: `at 40,600 300xauto`. The width stays the agent's (the skill's columns and preset width depend on it); only the height follows the rows. A card with a numeric height behaves as today. | The spelling. Alternative: a card with rows and no `WxH` takes its width from `width=`. `300xauto` keeps the size in one place, where the editor already writes it. |
| A2 | **Rows wrap by default** to the room left after the value. This changes the drawing only of rows that overflow today, which `check` already warns about. A single word longer than the room still overflows and still warns. | Default on, or opt-in with `wrap=1`. Default on is what makes text cheap. |
| A3 | **A list is a row property**: `| list=num "…"` numbers 1, 2, 3 across consecutive numbered rows (a rule or a plain row restarts the count, `n=5` sets the number); `| list=dot "…"` draws a bullet. Wrapped lines hang under the text, not under the marker. The marker takes the row's colour; `list.color=accent` colours it, as diagram-design's orange step numbers. | The marker spelling. `| 1. "…"` reads better but clashes with row ids and `| ---`. |
| A4 | **The cards live in the `.fdraw` drawing**, under the diagram and its legend, so the PNG, SVG, README image and editor all show them. There is no HTML page. The skill's height limit ("about as tall as it is wide") counts the diagram only; the cards may add up to half the width again. | Yes / keep the cards out of the image and only in the skill's prose answer. |
| A5 | **An arrow ending on a wrapped row** meets it level with the row's first line, so it stays beside the words it names. | — |
| A6 | **The editor**: dragging an auto card's left or right edge keeps `auto`; dragging its top or bottom edge or a corner writes a number, as any box. The panel shows the height as "auto" with a button to set it back to auto. Row editing in the panel gets a list control (none · numbered · bullets). | The editor half could ship after the language half, in its own PR. The rule "the same change in the Rust crate in the same PR" applies to the renderer, not the editor. |
| A7 | **Not in scope:** placing the cards (the agent still writes their positions), a zone that sizes itself to its members, a card dot (diagram-design's 7px dot before a card's name; `kicker=` or a `{badge}` covers it), any HTML output. A zone that fits its members is automatic layout under § 2.4 and stays out unless the owner reopens it. | Confirm. |
| A8 | **Compatibility:** an older fastdraw or a FastPad crate at its pinned commit reads `300xauto` as an error ("unexpected word"), not a silent wrong drawing. The VS Code extension bundles the renderer, so it needs a release after npm. The skill's version line moves from "newer than 0.7" to "newer than 0.8", tested by a command that shows the new feature. | The release (0.9.0 and extension 0.5.0) is the owner's go, as always. |

Requirement sources: **asked** = the owner on 2026-12-07; **seen** = in diagram-design's output on the evaluation prompts; **assumed** = mine.

---

## What to build

| Part | What | Source | Hours |
|---|---|---|---|
| 1 | **Wrapping rows** (TS): `layoutCard` wraps each text row with `wrapLines` at `w − 2×CARD_PAD − value width − 8`; `r.h` becomes lines × line height; `drawCard` draws each line; runs (`{muted:…}`, `{badge:…}`) wrap as words, never inside braces, as text boxes already do. | asked, seen | 4 |
| 2 | **List rows** (TS): `list=num`, `list=dot`, `n=`, `list.color=`; marker in a fixed gutter (numbers right-aligned in it, so 9 and 10 line up); hanging indent for wrapped lines. Count runs across consecutive numbered rows. | asked, seen | 3 |
| 3 | **Auto height** (TS): parse `Wxauto` in `scene.ts` (and `parse.ts` if it validates sizes); a card with rows sets `h` after `layoutCard` from its last row plus the same foot `check` uses today (8pt, or room for a bottom tag). `auto` on anything that is not a card is an error with the fix. | asked | 2 |
| 4 | **check**: the row-width warning fires only for a word that cannot wrap; the "rows need Hpt" warning skips auto cards; a list property on a table row or a chart row is an error. Unknown `list=` values get a hint, as other one-slip properties do. | — | 1.5 |
| 5 | **Core tests** (`test/`): wrapping with and without a value, runs across a wrap, a word too long, list numbering and restart, `n=`, hanging indent, auto height with kicker, tag and bottom tags, arrow to a wrapped row, `auto` on a non-card, and every existing `.fdraw` in the repo rendering byte-identical except files with today's row-width warning (listed in the PR). | — | 3.5 |
| 6 | **Rust port**: the same in `crates/fastdraw-render/src/scene.rs` (`layout_card`, size parsing), `render.rs` (`draw_card`), `parse.rs` if needed; parity case `tests/coverage/cards-text.fdraw` using every new form; `npm run rust:data` if data changes. | AGENTS.md § 1.5 | 4 |
| 7 | **Guide** (`guide/guide.md`): § Cards gains wrapping, lists, `Wxauto` and a summary-card example; § Legend says to name the heading for what the legend explains and shows `title=`; "Drawing what has no style" gains a tier group (a `zone` with an eyebrow caption, `title.align=left`) and a store inside its service (a box nested in a box, which `check` already accepts). | asked | 2 |
| 8 | **Skill section** (`plugins/fastdraw/skills/fastdraw/SKILL.md`, FastDraw section only): replace "leave the cards out" with how diagram-design's page maps to FastDraw: header → `h1`, `dek`, eyebrow (as now); summary cards → auto-height `node` cards with `kicker=`, list rows and `{bold:}` names, 2–3 columns of different widths under the legend; footer → one muted `small` line; the note callout → a `note` text box with `width=`. Add the zone mappings from part 7 and the legend heading. Raise the version line and its test. | asked, seen | 2 |
| 9 | **Editor** (`editor/src/ops.ts`, `Panel.tsx`, `src/edit.ts`): resize keeps `auto` on a side drag and pins on a top, bottom or corner drag; the panel's height shows "auto" with "Set to auto"; the row editor's list control. e2e in `e2e/editor.spec.ts`. `docs/editor.md` updated. | assumed (A6) | 5 |
| 10 | **Evaluation**: the platform-overview and service-request prompts (below), run in fresh headless Claude Code sessions with the skill from this branch, two runs each, rendered and laid beside diagram-design's output on the same prompts. | — | 3 |
| 11 | **Gate and review**: full gate, an independent round over the whole PR, fixes, rerun until clean. | AGENTS.md § 1.2 | 4 |
| | **Total** | | **34** |

Files: `src/scene.ts`, `src/render.ts`, `src/check.ts`, `src/edit.ts`, `src/parse.ts` (if it checks sizes), `test/*.test.ts`, `crates/fastdraw-render/src/{scene,render,parse}.rs`, `crates/fastdraw-render/tests/coverage/cards-text.fdraw`, `guide/guide.md`, `plugins/fastdraw/skills/fastdraw/SKILL.md`, `editor/src/{ops.ts,Panel.tsx}`, `e2e/editor.spec.ts`, `docs/editor.md`, `docs/cli.md` if it lists the language.

---

## Phases

1. **Language in TypeScript** (parts 1–5, 7). Ends with `npm run typecheck` and `npm test` green. **Earliest real use:** the CLI from this branch (`node src/cli.ts check|render`) draws summary cards; an agent can write them by hand from the guide.
2. **Skill and evaluation** (parts 8, 10). Shows whether agents now keep the text, before the Rust and editor work is spent. If the output still drops the cards, the skill wording changes here, not the language.
3. **Rust port** (part 6). Ends with the Rust parity steps green.
4. **Editor** (part 9). Ends with `npm run test:e2e` and `npm run build:editor` green; Vite restarted with `--force`, `/edit/` load-checked, and the app opened for the owner from the branch.
5. **Gate and review** (part 11), then the PR is ready for the owner to merge. If the owner splits the editor off (A6), phases 1–3 are one PR and phase 4 the next, stacked with `gh stack`.

The full gate runs at the end of phases 3 and 4 and in CI on every push; the independent round runs once over the whole PR before asking to merge, and again after any fix.

## How to test

- **Core:** the tests in part 5, each failing before its code exists.
- **Byte-identical:** render every `.fdraw` in `examples/`, `test/` and `crates/fastdraw-render/tests/coverage/` on `origin/main` and on the branch; diff the SVGs. Only files whose `check` warned "does not fit in" may differ, and each such diff is read.
- **Parity:** the Rust coverage case, and the existing cases unchanged.
- **Editor:** e2e for side-drag keeps `auto`, corner drag pins, "Set to auto" restores, list control writes `list=num`.
- **Evaluation prompts** (production is not touched: the runs write into scratch folders):
  - *Platform:* "Draw one diagram for our onboarding docs of the whole platform … The checkout path (web app → gateway → cart → order → payment → shipping → notification) is what new people get wrong most." (full text in the 2026-12-04 evaluation)
  - *Service request:* the twelve-step StatusId flow across CustomerPortal, FieldApi, Jobs and BackOffice (same source).

## Acceptance criteria

1. A card written `at x,y 300xauto` with wrapping and list rows renders with no `check` warning, its height ending 8pt under its last row, identically in TypeScript and Rust.
2. Every existing `.fdraw` renders byte-identical, except files that already had a row-width warning; those are listed in the PR. *Changed 2026-12-07, after the evaluation:* the owner had card rows drawn at weight 400 instead of 500 ("the text weight in the cards looks too big"), in every card, so existing diagrams with card rows draw lighter; the wrapping, list and auto-height code still changes no existing drawing on its own (checked before the weight change).
3. In the evaluation, at least three of the four runs include summary cards with a numbered path and at least one bullet list, a legend heading other than "Legend" where the content gives it one, and zones for tiers on the platform prompt; all four pass `fastdraw check` with no warnings.
4. Side by side with diagram-design's output on the same prompts, the FastDraw images carry the same explanations (the checkout steps, who owns which data, how to read the diagram), judged by the owner.
5. The editor opens a diagram with auto cards, edits a list row, resizes as A6 says, and saves minimal text edits.
6. The guide, skill section and `docs/editor.md` describe exactly what shipped; `python3 tools/check_budgets.py` passes.
