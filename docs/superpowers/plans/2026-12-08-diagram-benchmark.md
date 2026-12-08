# A benchmark for the diagrams agents draw

**Goal:** a number that says whether a change to the skill or the guide made the diagrams agents draw better, measured on the thing a diagram is for: a reader understands the problem from it.

**Why now:** the owner wants better diagrams from the agent (ideas round 3, 2026-12-08). Anthropic's and OpenAI's work on visual quality, and the diagram-agent papers (Feynman, DiagrammerGPT), share one practice: judge the rendered result with a separate, skeptical evaluator against written criteria, and check understanding by asking questions about the image. FastDraw has neither, and every skill change so far was judged by eye on a few diagrams. The benchmark comes first so that the next steps (a reader test and a separate reviewer inside the skill, calibrated on the owner's grades) can be measured.

---

## Key assumptions

| # | Assumption |
|---|---|
| A1 | **A case is a request a person would type, the material it is about, and 4 questions with answers.** The questions use the material's own names, so a reader cannot answer from general knowledge; `--blind` asks them with no image and flags any a reader gets right anyway. |
| A2 | **The agent under test is headless Claude Code** (`claude -p`) with this checkout's plugin (`--plugin-dir plugins/fastdraw`) and this checkout's CLI on the PATH as `fastdraw`. It runs in a folder outside the repository, so the repository's `AGENTS.md` does not reach it. Codex is a second adapter later (backlog). |
| A3 | **Every request ends with the same line:** "I'm not around to answer questions: go ahead and draw it, in FastDraw's default look." The skill pauses for a plan confirmation and the style gate otherwise, and a headless run cannot answer. The skill allows this ("the user's standing instructions say to proceed"). |
| A4 | **Three scores per case, from separate sessions that never see the `.fdraw` file:** *reader* (a fresh session sees only the PNG and answers the questions; a text-only session marks each answer against the expected one), *review* (a fresh session sees the PNG and the request and passes or fails four criteria: claim, mechanism, focus, economy), and *craft* (`fastdraw check` errors and warnings, run by the benchmark, not by the agent). |
| A5 | **The judges are one fixed model** (`--judge-model`, default `opus`), so two runs compare. Scores are noisy: a run can repeat each case (`--runs`), and a change is judged on the totals, not one case. |
| A6 | **Results stay out of git** (`bench/results/`); a run writes `report.md`, `results.json` and `index.html`, a contact sheet where the owner agrees or disagrees with each of the reviewer's verdicts (changed 2026-12-08: grading one diagram good or bad with nothing to set it against gave the owner nothing to judge by), and `--pair` builds a page of two runs' diagrams side by side to pick the better. Saved grades and picks go to `bench/calibration/` and become the reviewer's examples later. |
| A7 | **Not in CI:** a run costs model calls and minutes per case. It runs by hand before and after a skill or guide change. |

## What to build

| Part | What | Hours |
|---|---|---|
| 1 | `bench/lib.ts`: parse a case, pull JSON out of a reply, score, write the report and the contact sheet | 3 |
| 2 | `bench/run.ts`: workspaces, the `fastdraw` shim, the agent run, check, render, the three judges, `--cases`, `--runs`, `--jobs`, `--blind`, `--compare` | 4 |
| 3 | `bench/prompts/`: reader, marker, reviewer | 1 |
| 4 | 12 cases in `bench/cases/`: request flow, repository architecture, login sequence, order states from code, migration, option comparison, data model from SQL, CI pipeline, retrieval pipeline, incident process, multi-region deployment, webhook retries | 4 |
| 5 | Tests for part 1 in `test/bench.test.ts` | 1.5 |
| 6 | `bench/README.md`, `CONTRIBUTING.md`, an `AGENTS.md` row (a skill or guide change runs the benchmark before and after), the backlog | 1 |
| 7 | Blind check of the cases, then the baseline run on `main`'s skill, handed to the owner to grade | 2 |
| 8 | Gate and an independent round | 2 |

**Acceptance:** `node bench/run.ts` runs all cases end to end and writes the report; `--blind` flags no question; the baseline report and contact sheet exist; the owner can grade from the contact sheet and the grades land in `bench/calibration/`; gate green.

## What comes after

Not in the backlog yet: `docs/BACKLOG.md` is at its word budget, and raising it is the owner's call.

- **A reader test and a separate reviewer inside the skill.** The plan states the diagram's claim and the questions it answers; after drawing, a fresh agent that sees only the PNG answers them and grades the four criteria, with the owner's grades from `bench/calibration/` as examples. *Starts when* the owner has graded the baseline run. *Done when* reader and review totals rise over three benchmark runs.
- **Codex in the benchmark**, as a second agent next to `claude -p`. *Waits for* Codex's free plan to have usage again (out until 2026-12-26); *starts when* the Claude results are understood.
