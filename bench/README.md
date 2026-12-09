# The diagram benchmark

Measures how well an agent with this checkout's skill (`plugins/fastdraw/`) and CLI draws diagrams that people understand. Run it before and after a change to the skill or the guide, and compare the totals.

```
node bench/run.ts                          # every case, once, 3 at a time
node bench/run.ts --cases checkout-flow    # some cases (comma-separated)
node bench/run.ts --runs 3                 # each case 3 times: totals are noisy, repeat before believing a small change
node bench/run.ts --compare <label> <label>
node bench/run.ts --pair <label> <label>   # both runs' diagrams side by side, to pick the better (below)
node bench/run.ts --sheet <label>          # rebuild a run's grading page
node bench/run.ts --blind                  # check the questions (below)
```

Other options: `--plugin DIR` (a changed copy of `plugins/fastdraw` to run instead, to try a skill change before making it; `results.json` records which), `--jobs N` (cases at a time), `--model M` (the agent's model; the default is Claude Code's), `--judge-model M` (default `opus`), `--marker-model M` (default `sonnet`), `--timeout MIN` (per agent run, default 30), `--label NAME` (default: date, commit, and `-dirty` when `plugins/`, `guide/`, `src/` or `bench/` have changes).

It needs `claude` (Claude Code) signed in. Each case runs a full agent session and three judge sessions; a whole run is about 12 agent sessions of several minutes each, so it uses a real share of a subscription's limits. It is not part of the gate or CI.

## What one case does

1. Copies the case's `files/` and a copy of the plugin into an empty folder outside the repository, so this repository's `AGENTS.md` does not reach the agent and it cannot change the skill. It puts this checkout's CLI on the PATH as `fastdraw`, with an `npx` in front of the real one that sends `npx -y fastdraw…` there too: the skill tries `npx` first, which would otherwise draw with the CLI published on npm. Each call is logged; a run whose `fastdraw` calls never arrive is not counted. `fastdraw setup` and `fastdraw open` are refused.
2. Runs `claude -p` there with the request and this checkout's plugin, as a person who says yes to everything inside the folder: every shell command is allowed, inside Claude Code's sandbox (writes only in the workspace and a temp folder of the case's own, no network, no way out), and Write and Edit only in the workspace. The run checks the sandbox before it starts (`bwrap` and `socat` on Linux) and stops the agent at its first event unless Claude Code reports the sandbox on. Reads are denied, for the tools and inside the sandbox, of every checkout's `bench/` (the questions and expected answers, earlier results), the git history, Claude Code's saved sessions of each checkout (each folder named), Claude Code's copies of files it wrote and its prompt history (`file-history/`, `history.jsonl`, `plans/`, `todos/`), and the usual credential places (`~/.ssh`, `~/.config/gh`, `~/.npmrc`, Claude Code's and Codex's sign-in files); anywhere else the agent can read, as it could for a person. It has only the tools the skill uses (no web, no subagents, no connectors). Its environment keeps only what a shell, a proxy and Claude Code need, so tokens in your shell do not reach it; the values of what it does get that are named like a key, token, password, header or proxy are blanked out of what the run saves. The judges' sessions are not saved by Claude Code (their prompts hold the expected answers), and the agent's own saved session is deleted after its case, so a later agent finds neither. Settings come from the project only, so the person's own plugins and skills stay out; Claude Code's built-in skills and the user-level `CLAUDE.md` still load. Every request ends with `prompts/suffix.md` ("go ahead and draw it, in FastDraw's default look"), because a headless run cannot answer the skill's plan confirmation or style gate. The sandbox needs `bwrap` and `socat` on Linux.
3. Runs `fastdraw check` and `fastdraw render` on every new `.fdraw` file, offline as the agent was.
4. Scores the PNG with sessions that never see the `.fdraw` file or the agent's reasoning:
   - **Reader** (`prompts/reader.md`): sees only the picture and answers the case's questions; **the marker** (`prompts/marker.md`, text only) marks each answer correct, partial (half) or wrong against the expected one.
   - **Review** (`prompts/reviewer.md`): sees the picture and the request, and passes or fails four criteria: *claim* (one point that answers the request), *mechanism* (shows how, not only what), *focus* (the eye lands on what matters) and *economy* (nothing to remove, nothing missing). Craft (overlaps, crossings, the grid) is left to `check`.
   - **Craft**: `check` errors and warnings, counted by the benchmark rather than reported by the agent.

The workspace is deleted before the judges start (in the rare case it cannot be, it stays, and the judges still read only their own folder), and they may read only their own folder of pictures. A judge reply of the wrong shape is asked for again once; a judge that still gives no usable answer is the machinery failing, and the case is not counted.

A case where the agent writes no diagram scores zero and still counts, so a change that makes the agent stop drawing scores lower. So does a case where the agent's session ends in an error the skill causes (a response past the output limit; Claude Code's reason is in the failure), a workspace holding a link or anything else that is not a plain file or folder, and a diagram whose look file is outside the workspace: what the agent left is read outside the sandbox, so nothing outside the workspace is followed. A workspace the agent made read-only is given write permission back to be removed; a folder that still will not go is denied to every later agent, and the case still counts. A case the machinery fails (a usage limit, any other session error, a session with no result, an error in the benchmark's own setup of the case, `fastdraw` calls that never reached this checkout, a judge with no usable answer) is not counted and is listed apart; after a usage limit, the agent's or a judge's, the run starts no more cases.

A run copies the plugin and reads the prompts once, when it starts, so editing them mid-run does not change it; the CLI, its fonts and the cases' material are read live, and a change to them during the run is printed, recorded in `results.json` and flagged by `--compare`. A plugin holding a link is refused (a `--plugin` path that is itself a link is followed to its folder first). With `--runs N`, a case's runs never overlap. A label already used is refused. `results.json` also records the timeout, a hash of the user-level `CLAUDE.md` and of the variables that change what a session does (model, provider, endpoint, output limit), and the commit; `--compare` flags a difference in the first three. A session stopped by `--timeout` counts against the skill. A plugin with hooks (in `hooks/`, its `plugin.json` or a skill's front matter), MCP or LSP servers is refused: they would run outside the sandbox. One run at a time: a second one refuses to start while the first is going. `--compare` totals both runs over the cases and run numbers they share, leaving out of both any case the machinery failed in either, and says, exiting 1, when the runs were not measured the same way: cases only one run has, different cases, judge prompts or runner (a fingerprint in `results.json`), models, Claude Code version, the agent's output limit (`CLAUDE_CODE_MAX_OUTPUT_TOKENS`), or cases not counted. A different skill (`--plugin`, recorded with a hash of its files) is printed, not counted as a problem: it is what a comparison is for.

## Results

`bench/results/<label>/` (not in git): `report.md` (totals, then each case with the reviewer's critique and every answer), `results.json`, `index.html` (the contact sheet) and per case the `.fdraw` files, PNGs, `check.txt`, `judges.json` and the agent's `transcript.jsonl`.

## Known limits

Found by review rounds 58–63 and left as they are, each Low; the line after each says what reopens it.

- How a session error counts rests on Claude Code's `errors[]`, which no saved run has shown yet: a reply past the output limit anywhere in it counts against the skill, so one followed by an API failure would too. *Reopens when* a saved run has an error result: settle the rule on its real shape.
- An error in the benchmark's own file writes during a case (a full disk) scores that case zero instead of leaving it out. *Reopens when* it happens once.
- When git refuses to list files (a checkout it calls "dubious ownership"), the run reads as changed with no reason given. *Reopens when* it happens once.
- A leftover workspace or saved session is denied to later agents without a message (the case folder prints one), and that denial has no test. *Reopens when* the cleanup code changes again.
- `--blind` removes its folder without `removeTree`.
- On macOS the temporary folder is reached through a link (`/var` → `/private/var`), and the saved sessions may be named by the resolved path, which the cleanup and the denials do not use. *Reopens when* someone runs it on a Mac.
- A diagram whose look is a web address the person has opened before scores zero ("outside the workspace"), because the check finds the person's cached copy. *Reopens when* an agent under test writes a web look.

- Round 63, each needing an unusual setup or an agent doing what no diagram asks for; reopen any when it happens once:
  - Claude Code updating itself during a long run: later cases run the new version, `results.json` records the old one.
  - A render that hangs has no timeout of its own, and stopping the run with Ctrl-C keeps no scores (`results.json` is written at the end).
  - Two runs from two checkouts at once: the lock is per checkout. A worktree made during a run is not in that run's denials.
  - A secret the agent reads from a file (a shell rc file) is saved as read: only environment values are blanked. `~/.config/.wrangler` and the shared `/tmp/claude-<uid>/` are not denied by name.
  - A retried rate-limit line in stderr can mark a timeout or an output overflow as a usage limit.
  - A skill's front-matter `hooks:` is found only in a file with `\n` line endings and an unquoted key.
  - The recorded environment hash covers a list of variables, not every one passed on.
  - Whether the agent could widen its own permissions by writing `.claude/settings.json` in its workspace mid-session is unverified.

## Grading for calibration

Two pages, both saved as a file you download:

- A run's `index.html` shows each diagram with the reviewer's four verdicts and critiques. Mark whether the reviewer is right on each, say why when it is wrong, and press **Download grades** (`grades.json`). Where you disagree is what the reviewer gets wrong.
- `--pair a b` writes `results/pair-a-vs-b/index.html`: each case's two diagrams side by side, half the cases with each run on the left, and nothing on the page (the pictures are copied in under names that say only the side) says which is which. Pick the better one with a sentence on why, and press **Download picks** (`picks.json`, which names the run behind each side).

Put each file in a folder of `bench/calibration/` named after its run (`bench/calibration/2026-12-08-baseline/grades.json`), with that run's `.fdraw` files next to it as `<case>-<run>--<file>.fdraw`. They are the examples a reviewer inside the skill will be calibrated on, and they show whether the benchmark's own judges agree with a person.

## Writing a case

A folder in `cases/` with `case.md` and the material in `files/`:

```markdown
# Request flow: checkout

## Request

Draw how a checkout request moves through our system. The details are in docs/checkout.md.

## Questions

1. Which service calls the payment provider, and which provider is it?
   Answer: tillpoint calls Adyen.
```

The request is what a person would type. Any file it names must be in `files/` (a test checks). Write 4 questions whose answers are specific names, numbers or structure from the material, and make the material differ from how such systems are usually built (an unusual queue, a person who approves, a number nobody would guess). Otherwise a reader answers from what it already knows, and the score measures that instead of the diagram.

`--blind` asks every question with no diagram. A question answered right that way prints `FIX` and makes the command fail: rewrite it. One answered partly right prints `note`: it raises every run's floor by the same amount, so it can stay.
