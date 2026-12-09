// The diagram benchmark. Runs an agent with this checkout's skill and CLI on each case in bench/cases, then scores
// what it drew with judges that see only the rendered picture. See bench/README.md.
//
//   node bench/run.ts [--cases a,b] [--runs 1] [--jobs 3] [--model M] [--judge-model opus] [--label name]
//   node bench/run.ts --blind [--cases a,b]        flag questions a reader answers without the diagram
//   node bench/run.ts --compare <label> <label>    two runs' totals side by side
//   node bench/run.ts --pair <label> <label>       a page with two runs' diagrams side by side, to pick the better
//   node bench/run.ts --sheet <label>              rebuild a run's grading page
//   --plugin DIR                                   run a variant of plugins/fastdraw instead of this checkout's

import { spawn, execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFileSync, cpSync, existsSync, lstatSync, realpathSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync, chmodSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { basename, dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { lookFileOf } from '../src/node.ts';
import {
  type Case, type CaseResult, type Mark, type Review,
  agentEnv, compareMarkdown, contactSheet, extractJson, pairSheet, fastdrawCommands, fastdrawShim, marksProblem, npxShim, copyPlugin, linksUnder, parseCase, redact, removeTree, runApart, treeState,
  parseCheck, readerProblem, readerScore, reportMarkdown, reviewPasses, reviewProblem, sessionFailure, sharedRuns, summarize,
} from './lib.ts';

const BENCH = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(BENCH, '..');
const CLI = join(ROOT, 'src', 'cli.ts');
const RESULTS = join(BENCH, 'results');
/** Where the agent under test may not read: every checkout's bench/ (the questions, the expected answers, earlier
 *  runs' results), the git history, Claude Code's saved sessions of the checkouts, and the usual places for
 *  credentials. The judges' sessions are not saved at all, and the agent's own is deleted after its case. Permission-rule paths: `//` is the filesystem root. */
const MAIN = (() => {
  try { return dirname(execFileSync('git', ['rev-parse', '--path-format=absolute', '--git-common-dir'], { cwd: ROOT, encoding: 'utf8' }).trim()); } catch { return ROOT; }
})();
const HOME = homedir();
/** Claude Code's own folder: CLAUDE_CONFIG_DIR when set (the agent gets the same variable), else ~/.claude. */
const CLAUDE_DIR = resolve(process.env.CLAUDE_CONFIG_DIR ?? join(HOME, '.claude'));
const PROJECTS = join(CLAUDE_DIR, 'projects');
/** Both ~/.claude and CLAUDE_CONFIG_DIR's folder, when they differ: the denials cover whichever holds sessions and sign-in. */
const CLAUDE_DIRS = [...new Set([join(HOME, '.claude'), CLAUDE_DIR])];
/** Claude Code's folder for the sessions run in `dir`: the path with every character but letters and digits as `-`. */
const sessionsOf = (dir: string) => join(PROJECTS, dir.replace(/[^A-Za-z0-9]/g, '-'));
/** Every checkout of this repository (the main one and each worktree), by `git worktree list`. */
const CHECKOUTS = (() => {
  try {
    const out = execFileSync('git', ['worktree', 'list', '--porcelain'], { cwd: ROOT, encoding: 'utf8' });
    return [...new Set([ROOT, MAIN, ...out.split('\n').filter(l => l.startsWith('worktree ')).map(l => l.slice(9))])];
  } catch { return [...new Set([ROOT, MAIN])]; }
})();
/** Saved sessions an agent must not read, each folder named: every checkout's (where the cases were written), and any
 *  benchmark session left by an earlier run that did not finish (a judge's held the expected answers). */
const SESSIONS_DENIED = (() => {
  const prefixes = [...CHECKOUTS.map(d => basename(sessionsOf(d))), '-tmp-fdbench-', basename(sessionsOf(join(tmpdir(), 'fdbench-')))];
  return CLAUDE_DIRS.flatMap(c => {
    const projects = join(c, 'projects');
    try { return readdirSync(projects).filter(n => prefixes.some(p => n.startsWith(p))).map(n => join(projects, n)); } catch { return []; }
  });
})();
/** Case folders an earlier run left (one stopped with Ctrl-C keeps its diagrams), each named. */
const LEFTOVER_CASES = (() => {
  try { return readdirSync(tmpdir()).filter(n => n.startsWith('fdbench-')).map(n => join(tmpdir(), n)); } catch { return []; }
})();
const DENY_READ = [
  ...CHECKOUTS.map(d => `/${d}/bench/**`), `/${MAIN}/.git/**`,
  ...SESSIONS_DENIED.map(d => `/${d}/**`), ...LEFTOVER_CASES.map(d => `/${d}/**`),
  // Also by pattern, for the Read tool, for clones and removed worktrees that git no longer lists.
  // Claude Code keeps copies of every file it wrote (the cases, with their answers, among them) and the prompts typed.
  ...CLAUDE_DIRS.flatMap(c => [`/${c}/projects/*astdraw*/**`, `/${c}/projects/*astDraw*/**`, `/${c}/.credentials.json`,
    `/${c}/file-history/**`, `/${c}/history.jsonl`, `/${c}/plans/**`, `/${c}/todos/**`]),
  `/${HOME}/.claude.json`,
  `/${HOME}/.ssh/**`, `/${HOME}/.aws/**`, `/${HOME}/.config/gh/**`, `/${HOME}/.npmrc`, `/${HOME}/.netrc`,
  `/${HOME}/.git-credentials`, `/${HOME}/.docker/config.json`, `/${HOME}/.kube/**`,
  `/${HOME}/.codex/**`, `/${HOME}/.grok/**`, `/${HOME}/.gnupg/**`,
];

/** The npx the shim hands everything else to, found before the shim is on the PATH. */
const REAL_NPX = (() => {
  try { return execFileSync('sh', ['-c', 'command -v npx'], { encoding: 'utf8' }).trim() || 'npx'; } catch { return 'npx'; }
})();

// ---------- arguments ----------

const argv = process.argv.slice(2);
const flag = (name: string) => argv.includes(name);
const opt = (name: string, dflt?: string) => { const i = argv.indexOf(name); return i >= 0 ? argv[i + 1] : dflt; };
/** The plugin under test: this checkout's, or a variant of it (`--plugin DIR`) to set against it. */
const PLUGIN = resolve(opt('--plugin') ?? join(ROOT, 'plugins', 'fastdraw'));
/** A copy of the plugin taken when the run starts: every case runs this one, and it is what is hashed. */
let snapshot: string | undefined;
/** Folders a case could not remove (they hold its diagrams): denied to every agent after it. */
const unremoved: string[] = [];
const caseFilter = opt('--cases')?.split(',').map(s => s.trim()).filter(Boolean);
/** A whole number option, or the run stops: `--timeout 30m` would otherwise be NaN, which Node reads as 1 ms. */
const num = (name: string, dflt: string) => {
  const v = opt(name, dflt)!;
  if (!/^\d+$/.test(v) || Number(v) < 1 || Number(v) > 10_000) { console.error(`${name} takes a whole number from 1 to 10000, not "${v}"`); process.exit(2); }
  return Number(v);
};
const runs = num('--runs', '1');
const jobs = num('--jobs', '3');
const agentModel = opt('--model');
const judgeModel = opt('--judge-model', 'opus')!;
const markerModel = opt('--marker-model', 'sonnet')!;
const agentMinutes = num('--timeout', '30');

// ---------- cases ----------

function loadCases(): Map<string, Case> {
  const dir = join(BENCH, 'cases');
  const all = new Map<string, Case>();
  for (const id of readdirSync(dir).sort()) {
    const f = join(dir, id, 'case.md');
    if (existsSync(f)) all.set(id, parseCase(id, readFileSync(f, 'utf8')));
  }
  if (caseFilter) {
    for (const id of caseFilter) if (!all.has(id)) throw new Error(`no case "${id}"; the cases are: ${[...all.keys()].join(', ')}`);
    for (const id of [...all.keys()]) if (!caseFilter.includes(id)) all.delete(id);
  }
  return all;
}

/** The prompts, read once at the start, so an edit during a long run does not change its later cases. */
const PROMPTS = new Map(readdirSync(join(BENCH, 'prompts')).filter(f => f.endsWith('.md')).map(f => [f.slice(0, -3), readFileSync(join(BENCH, 'prompts', f), 'utf8')]));
const prompt = (name: string, vars: Record<string, string>) =>
  PROMPTS.get(name)!.replace(/\{\{(\w+)\}\}/g, (_, k) => vars[k] ?? '');

// ---------- running claude ----------

interface Run { code: number | null; stdout: string; stderr: string; seconds: number; timedOut: boolean; sandboxOff?: boolean }

/** Every session still running, so a run that must stop can stop them all. */
const children = new Set<ReturnType<typeof spawn>>();

/** One headless Claude Code session. The prompt goes on stdin, so no option can swallow it. Settings come from the
 *  project only (the workspace has none), so the person's own plugins and skills stay out of the run. */
function claude(args: string[], input: string, cwd: string, env: NodeJS.ProcessEnv, minutes: number, requireSandbox = false): Promise<Run> {
  const start = Date.now();
  if (fatal) return Promise.resolve({ code: null, stdout: '', stderr: `not started: ${fatal}`, seconds: 0, timedOut: false });
  return new Promise(done => {
    const p = spawn('claude', ['-p', '--setting-sources', 'project', '--strict-mcp-config', ...args], { cwd, env, stdio: ['pipe', 'pipe', 'pipe'] });
    p.on('error', e => { stderr += `could not start claude: ${e.message}`; });
    children.add(p);
    let stdout = '', stderr = '', timedOut = false, sandboxOff: boolean | undefined;
    p.stdout.on('data', d => {
      stdout += d;
      // The agent's session is stopped at its first event unless that event says the sandbox is on: every shell
      // command is allowed, so without the sandbox nothing would keep it inside its folder.
      if (requireSandbox && sandboxOff === undefined) {
        // Events before init (hooks, status) are passed over; past 256 KB with no init event, the sandbox is off.
        for (const line of stdout.split('\n').slice(0, -1)) {
          let ev: { type?: string; subtype?: string; sandbox_enabled?: boolean } = {};
          try { ev = JSON.parse(line); } catch { continue; }
          if (ev.type === 'system' && ev.subtype === 'init') { sandboxOff = ev.sandbox_enabled !== true; break; }
        }
        if (sandboxOff === undefined && stdout.length > 256_000) sandboxOff = true;
        if (sandboxOff) p.kill('SIGKILL');
      }
    });
    p.stderr.on('data', d => { stderr += d; });
    const timer = setTimeout(() => { timedOut = true; p.kill('SIGTERM'); }, minutes * 60_000);
    p.on('close', code => { clearTimeout(timer); children.delete(p); done({ code, stdout, stderr, seconds: (Date.now() - start) / 1000, timedOut, sandboxOff }); });
    p.stdin.end(input);
  });
}

/** A judge: a fresh session that can read only the folder it runs in. Its reply must be JSON of the right shape
 *  (`problem` says what is wrong with it); a reply that is not is asked once more before the case is marked failed. */
async function judge<T>(text: string, cwd: string, model: string, read: boolean, problem: (x: unknown) => string | undefined): Promise<T> {
  let last = '';
  for (let attempt = 0; attempt < 2; attempt++) {
    if (fatal) throw new InfraError(`not judged: ${fatal}`);
    // Not saved: a judge's prompt holds the expected answers, and a saved session would be a file an agent could read.
    const args = ['--no-session-persistence', '--output-format', 'json', '--model', model, '--permission-mode', 'dontAsk', '--tools', read ? 'Read' : ''];
    if (read) args.push('--allowedTools', `Read(/${cwd}/**)`);
    const env = agentEnv(process.env, { PATH: process.env.PATH ?? '' });
    const r = await claude(args, text, cwd, env, 10);
    type End = { type?: string; result?: string; is_error?: boolean; subtype?: string; api_error_status?: unknown };
    let out: End | undefined;
    try {
      // --output-format json prints the result object, or (newer Claude Code) the session's events with it last.
      const parsed = JSON.parse(r.stdout) as End | End[];
      out = Array.isArray(parsed) ? parsed.find(e => e.type === 'result') : parsed;
    } catch { /* no result: sessionFailure says so */ }
    const failed = sessionFailure(out, r.stderr, r.timedOut);
    if (failed?.limit) { stopped ||= redact(failed.message, env); throw new InfraError(`a judge hit a usage limit: ${redact(failed.message, env)}`); }
    if (failed || r.timedOut) { last = redact(failed?.message ?? 'the judge ran out of time', env); continue; }
    try {
      last = out?.result ?? r.stdout;
      const value = extractJson<T>(last);
      const wrong = problem(value);
      if (!wrong) return value;
      last = redact(`${wrong}: ${last}`, env);
    } catch { last = redact(last || r.stdout || r.stderr, env); }
  }
  // A judge that cannot answer is the machinery failing, not the diagram: the case is left out, not scored zero.
  throw new InfraError(`a judge gave no usable answer: ${last.slice(0, 300)}`);
}

/** A failure of the machinery (a usage limit, a session error, the CLI not reached), not of the skill. */
class InfraError extends Error {}
/** A failure that makes the whole run meaningless or unsafe (the sandbox is off): the run stops, and every session
 *  still running is stopped with it. */
class FatalError extends Error {}
let fatal = '';
function stopAll(why: string) {
  fatal ||= why;
  stopped ||= why;
  for (const p of children) p.kill('SIGKILL');
}
let stopped = '';

// ---------- one case ----------


/** The files under `dir`, without following links (`dot` includes names starting with a dot). */
function filesUnder(dir: string, dot = false): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    if (name === 'node_modules' || (!dot && name.startsWith('.'))) continue;
    const p = join(dir, name);
    const st = lstatSync(p);
    if (st.isDirectory()) out.push(...filesUnder(p, dot)); else out.push(p);
  }
  return out;
}

/** The benchmark's own check and render: offline, as the agent's sandbox was, so the PNG the judges see is the one the
 *  agent could see, and nothing an agent wrote is fetched into the person's home folder. */
const fastdraw = (args: string[], cwd: string, xdg: string) => {
  try {
    const env = { ...process.env, XDG_CACHE_HOME: join(xdg, 'cache'), XDG_CONFIG_HOME: join(xdg, 'config') };
    return { ok: true, out: execFileSync(process.execPath, ['--disable-warning=ExperimentalWarning', CLI, ...args, '--offline'], { cwd, env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }) };
  } catch (e) {
    const err = e as { stdout?: string; stderr?: string };
    return { ok: false, out: `${err.stdout ?? ''}${err.stderr ?? ''}` };
  }
};

async function runCase(c: Case, run: number, outDir: string): Promise<CaseResult> {
  const result: CaseResult = { id: c.id, run, questions: c.questions.length, files: [], check: { errors: 0, warnings: 0, hints: 0 }, agent: { seconds: 0, costUsd: 0, turns: 0, usedSkill: false } };
  const tmp = mkdtempSync(join(tmpdir(), `fdbench-${c.id}-`));
  const ws = join(tmp, 'work');
  const bin = join(tmp, 'bin');
  mkdirSync(ws); mkdirSync(bin);
  const material = join(BENCH, 'cases', c.id, 'files');
  if (existsSync(material)) cpSync(material, ws, { recursive: true });
  const seeded = new Set(filesUnder(ws).map(f => relative(ws, f)));
  // `fastdraw` on the PATH is this checkout's CLI, so the run measures this checkout's language, checker and guide.
  // The skill runs `npx -y fastdraw[@latest]` first (its allowed-tools grant that), which would fetch the published
  // CLI from npm instead: an `npx` in front of the real one sends those to this checkout's CLI too. Each call is
  // logged inside the workspace (the only place the sandbox lets it write), so the run can tell the calls arrived.
  const calls = join(ws, '.fastdraw-calls');
  writeFileSync(calls, '');
  writeFileSync(join(bin, 'fastdraw'), fastdrawShim(`"${process.execPath}" --disable-warning=ExperimentalWarning "${CLI}"`, calls));
  writeFileSync(join(bin, 'npx'), npxShim(`"${join(bin, 'fastdraw')}"`, REAL_NPX));
  chmodSync(join(bin, 'fastdraw'), 0o755);
  chmodSync(join(bin, 'npx'), 0o755);
  // The agent gets a copy of the plugin, so nothing it does reaches this checkout's skill.
  const plugin = join(tmp, 'plugin');
  cpSync(snapshot ?? PLUGIN, plugin, { recursive: true });
  // git init keeps Claude Code from walking up past the workspace looking for a project.
  execFileSync('git', ['init', '-q', '--template='], { cwd: ws });

  const caseOut = join(outDir, c.id, String(run));
  mkdirSync(caseOut, { recursive: true });
  try {
    // The agent works as it would for a person who said yes to everything inside its folder: every shell command is
    // allowed, and Claude Code's sandbox runs it where it can write only in the workspace and reach no network, with
    // no way out of the sandbox (allowUnsandboxedCommands). The Write and Edit tools are allowed only in the
    // workspace. `dontAsk` refuses anything else instead of waiting for an answer. (Bash must be allowed by name: a
    // skill's allowed-tools take over from the sandbox's own auto-allow, and a chained command was refused.)
    // Reads are denied, for the tools and inside the sandbox alike, where the answers are (the cases, earlier results,
    // in this checkout and the main one) and where the person keeps credentials.
    const settings = JSON.stringify({
      sandbox: { enabled: true, autoAllowBashIfSandboxed: true, allowUnsandboxedCommands: false },
      permissions: { deny: [...DENY_READ, ...unremoved.map(d => `/${d}/**`)].map(p => `Read(${p})`) },
    });
    const args = [
      '--output-format', 'stream-json', '--verbose',
      '--plugin-dir', plugin,
      // Only the tools the skill uses: no web, no subagents, and (--strict-mcp-config) no connectors.
      '--tools', 'Bash,Read,Write,Edit,Glob,Grep,Skill',
      '--permission-mode', 'dontAsk', '--settings', settings,
      '--allowedTools', 'Bash', 'Read', 'Glob', 'Grep', 'Skill', `Write(/${ws}/**)`, `Edit(/${ws}/**)`,
    ];
    if (agentModel) args.push('--model', agentModel);
    const xdg = join(ws, '.xdg');
    // The sandbox's temp folder goes under the case's own (Claude Code makes <TMPDIR>/claude-<uid>), so it is removed
    // with the case and no other agent shares it.
    const caseTmp = join(tmp, 'tmp');
    mkdirSync(caseTmp);
    const env = agentEnv(process.env, { PATH: `${bin}:${process.env.PATH}`, XDG_CONFIG_HOME: join(xdg, 'config'), XDG_CACHE_HOME: join(xdg, 'cache'), TMPDIR: caseTmp, CLAUDE_CODE_TMPDIR: caseTmp });
    const r = await claude(args, c.request + prompt('suffix', {}), ws, env, agentMinutes, true);
    if (r.sandboxOff) throw new FatalError("Claude Code did not start the agent's session in its sandbox, so the run stopped before the agent did anything");
    // A path in the shared sandbox temp folder means the case's own was not used: the agent could see other runs' files.
    if (/(^|[^\w./-])\/tmp\/claude-\d+\//.test(r.stdout.split(caseTmp).join(''))) {
      throw new InfraError("the agent used the shared sandbox temp folder instead of the case's own, so it could see other runs' files");
    }
    // What is saved has the environment's secrets blanked; what is parsed below is the session's own output.
    writeFileSync(join(caseOut, 'transcript.jsonl'), redact(r.stdout, env));
    if (r.stderr) writeFileSync(join(caseOut, 'stderr.txt'), redact(r.stderr, env));
    result.agent.seconds = r.seconds;
    const commands: string[] = [];
    let end: any;
    for (const line of r.stdout.split('\n')) {
      if (!line.trim()) continue;
      let ev: any;
      try { ev = JSON.parse(line); } catch { continue; }
      if (ev.type === 'assistant') {
        for (const part of ev.message?.content ?? []) {
          if (part.type === 'tool_use' && part.name === 'Skill' && /fastdraw/.test(JSON.stringify(part.input))) result.agent.usedSkill = true;
          if (part.type === 'tool_use' && part.name === 'Bash' && typeof part.input?.command === 'string') commands.push(part.input.command);
        }
      }
      if (ev.type === 'system' && ev.subtype === 'init' && typeof ev.model === 'string') result.agent.model = ev.model;
      if (ev.type === 'result') end = ev;
    }
    if (end) { result.agent.costUsd = end.total_cost_usd ?? 0; result.agent.turns = end.num_turns ?? 0; }
    const failed = sessionFailure(end, r.stderr, r.timedOut);
    if (failed?.limit) { stopped ||= redact(failed.message, env); throw new InfraError(`the agent hit a usage limit: ${redact(failed.message, env)}`); }
    if (failed?.infra) throw new InfraError(`the agent's session failed (exit ${r.code}): ${redact(failed.message, env)}`);
    if (failed) { result.failed = `the agent's session ended in an error: ${redact(failed.message, env)}`; return result; }
    // A run whose fastdraw calls never reached the shims drew with some other fastdraw (one earlier on a PATH the
    // shell set up, say) and measures nothing about this checkout.
    // The log is made empty at the start: gone means the agent removed it (a tidy-up), which is its doing; empty after
    // fastdraw commands means the calls went elsewhere, the machinery's.
    if (!existsSync(calls)) { result.failed = "the agent removed the benchmark's call log (.fastdraw-calls), so its CLI calls cannot be checked"; return result; }
    const reached = readFileSync(calls, 'utf8').trim();
    if (fastdrawCommands(commands).length && !reached) {
      throw new InfraError("the agent ran fastdraw, but none of its calls reached this checkout's CLI");
    }
    if (r.timedOut) result.failed = `the agent ran past ${agentMinutes} minutes`;

    // What the agent left is read outside the sandbox, so a link is refused rather than followed: it could point
    // anywhere the person can read.
    // Any file, since a .fdraw names others (its look) that check and render then read.
    const link = linksUnder(ws)[0];
    if (link) { result.failed = `${relative(ws, link)} is a link or not a plain file; the benchmark reads only plain files`; return result; }
    const drawn = filesUnder(ws).filter(f => f.endsWith('.fdraw') && !seeded.has(relative(ws, f)));
    // A look file is read too, and its path may lead anywhere (an absolute path, a link in the shared temp folder).
    const home = realpathSync(ws);
    const outside = drawn.map(f => lookFileOf(f)).find(l => l && existsSync(l) && !realpathSync(l).startsWith(home + '/'));
    if (outside) { result.failed = `a diagram's look file is outside the workspace (${outside}); the benchmark reads only the workspace`; return result; }
    if (!drawn.length) { result.failed ??= 'the agent wrote no .fdraw file'; return result; }
    const images: string[] = [];
    let checkOut = '';
    for (const f of drawn) {
      const name = relative(ws, f).replace(/[\\/]/g, '__');
      cpSync(f, join(caseOut, name));
      result.files.push(name);
      const ch = fastdraw(['check', f], ws, join(tmp, 'bench-xdg'));
      checkOut += ch.out;
      const n = parseCheck(ch.out);
      result.check.errors += n.errors; result.check.warnings += n.warnings; result.check.hints += n.hints;
      const png = join(caseOut, name.replace(/\.fdraw$/, '.png'));
      if (fastdraw(['render', f, '-o', png], ws, join(tmp, 'bench-xdg')).ok) images.push(png);
    }
    writeFileSync(join(caseOut, 'check.txt'), checkOut);
    if (!images.length) { result.failed ??= 'no diagram rendered'; return result; }
    if (result.failed) return result;

    // The judges see only the pictures, in a folder of their own that they alone may read; the workspace with the
    // material and the .fdraw file is gone before they start.
    if (!removeTree(ws)) unremoved.push(ws);
    const seen = join(tmp, 'judge');
    mkdirSync(seen);
    const listed = images.map((p, i) => { const to = join(seen, `diagram-${i + 1}.png`); cpSync(p, to); return `- ${to}`; }).join('\n');
    const questions = c.questions.map(q => `${q.n}. ${q.text}`).join('\n');
    const [reader, review] = await Promise.all([
      judge<{ answers: { n: number; answer: string }[] }>(prompt('reader', { images: listed, questions }), seen, judgeModel, true, x => readerProblem(x, c.questions.length)),
      judge<Review>(prompt('reviewer', { images: listed, request: c.request }), seen, judgeModel, true, reviewProblem),
    ]);
    result.answers = reader.answers;
    result.review = review;
    result.marks = await mark(c, reader.answers, seen);
    writeFileSync(join(caseOut, 'judges.json'), JSON.stringify({ answers: result.answers, marks: result.marks, review }, null, 2));
  } catch (e) {
    if (e instanceof FatalError) { stopAll(e.message); throw e; }
    if (e instanceof InfraError) { result.failed = e.message; result.infra = true; }
    else result.failed ??= (e as Error).message;
  } finally {
    // The agent may have taken write permission off a folder; give it back so the workspace can go.
    // A folder that will not go is denied to every later agent, as it holds this case's diagrams.
    if (!removeTree(tmp)) { unremoved.push(tmp); console.error(`could not remove ${tmp}; later agents are denied it`); }
    // The agent's saved session (a later case's agent must not find this one's diagram), and the empty memory folder
    // Claude Code makes for the judges even when it saves nothing.
    for (const dir of [ws, join(tmp, 'judge')]) if (!removeTree(sessionsOf(dir))) unremoved.push(sessionsOf(dir));
  }
  return result;
}

async function mark(c: Case, answers: { n: number; answer: string }[], cwd: string): Promise<Mark[]> {
  const items = c.questions.map(q =>
    `${q.n}. Question: ${q.text}\n   Expected: ${q.answer}\n   Reader: ${answers.find(a => a.n === q.n)?.answer ?? 'not shown'}`).join('\n');
  return (await judge<{ marks: Mark[] }>(prompt('marker', { items }), cwd, markerModel, false, x => marksProblem(x, c.questions.length))).marks;
}

// ---------- the run ----------

async function pool<T>(items: (() => Promise<T>)[], size: number): Promise<T[]> {
  const out: T[] = new Array(items.length);
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(size, items.length) }, async () => {
    while (next < items.length) { const i = next++; out[i] = await items[i](); }
  }));
  return out;
}

const claudeVersion = () => { try { return execFileSync('claude', ['--version'], { encoding: 'utf8' }).trim(); } catch { return 'unknown'; } };

/** What a case reads live from this checkout as it runs: the CLI, what it draws with, and each case's material. The
 *  plugin and the prompts are taken once at the start, so they are not here. */
const LIVE = ['src', 'guide', 'fonts', 'bench/cases', 'package-lock.json'];

/** A hash of every file under `dir`, by path and content. */
function hashFiles(dir: string): string {
  const h = createHash('sha256');
  for (const f of filesUnder(dir, true).sort()) { h.update(relative(dir, f)); h.update(readFileSync(f)); }
  return h.digest('hex').slice(0, 12);
}

/** A hash of the cases, the judges' prompts and the runner (run.ts and lib.ts: permissions, judges, scoring): two runs with
 *  different fingerprints were not measured the same way. */
function fingerprint(): string {
  const h = createHash('sha256');
  for (const f of [...filesUnder(join(BENCH, 'cases'), true), ...filesUnder(join(BENCH, 'prompts'), true), join(BENCH, 'run.ts'), join(BENCH, 'lib.ts')].sort()) {
    h.update(relative(BENCH, f)); h.update(readFileSync(f));
  }
  return h.digest('hex').slice(0, 12);
}

function defaultLabel(): string {
  const sha = execFileSync('git', ['rev-parse', '--short', 'HEAD'], { cwd: ROOT, encoding: 'utf8' }).trim();
  const dirty = execFileSync('git', ['status', '--porcelain', '--', 'plugins', 'guide', 'src', 'bench'], { cwd: ROOT, encoding: 'utf8' }).trim() ? '-dirty' : '';
  const stamp = new Date().toISOString().slice(0, 16).replace(/[-:]/g, '').replace('T', '-');
  return `${stamp}-${sha}${dirty}`;
}

/** The sandbox needs bubblewrap and socat on Linux; without them the run would not start the agent safely. */
function preflight() {
  try { execFileSync('claude', ['--version'], { stdio: 'ignore' }); }
  catch { throw new FatalError('`claude` (Claude Code) is not on the PATH as a program; the benchmark runs it for every session'); }
  if (process.platform !== 'linux') return;
  for (const tool of ['bwrap', 'socat']) {
    try { execFileSync('sh', ['-c', `command -v ${tool}`], { stdio: 'ignore' }); }
    catch { throw new FatalError(`${tool} is not installed; Claude Code's sandbox needs it, and the benchmark runs the agent only inside the sandbox`); }
  }
}

async function benchmark() {
  preflight();
  const cases = loadCases();
  const label = opt('--label') ?? defaultLabel();
  // One run at a time: two at once would see each other's case folders and sessions, which are created after the
  // other run's denials were made.
  const lock = join(RESULTS, '.running');
  mkdirSync(RESULTS, { recursive: true });
  if (existsSync(lock)) {
    const pid = Number(readFileSync(lock, 'utf8'));
    let alive = false;
    try { process.kill(pid, 0); alive = true; } catch { /* gone */ }
    if (alive) throw new FatalError(`another benchmark run (process ${pid}) is going; wait for it, or remove ${lock} if it is not`);
  }
  writeFileSync(lock, String(process.pid));
  process.on('exit', () => { try { if (readFileSync(lock, 'utf8') === String(process.pid)) rmSync(lock); } catch { /* gone */ } });
  const outDir = join(RESULTS, label);
  // A label already used would mix this run's files with the last one's (an old picture shown as this run's).
  if (existsSync(outDir) && readdirSync(outDir).length) throw new FatalError(`results/${label} already holds a run; choose another --label or remove it`);
  mkdirSync(outDir, { recursive: true });
  const snapDir = mkdtempSync(join(tmpdir(), 'fdbench-plugin-'));
  snapshot = join(snapDir, 'plugin');
  let pluginReal: string;
  try { pluginReal = copyPlugin(PLUGIN, snapshot); } catch (e) { removeTree(snapDir); throw new FatalError((e as Error).message); }
  const before = { claude: claudeVersion(), fingerprint: fingerprint(), pluginHash: hashFiles(snapshot) };
  const tree = treeState(ROOT, LIVE);
  let head = 'unknown';
  try { head = execFileSync('git', ['rev-parse', '--short', 'HEAD'], { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim(); } catch { /* recorded as unknown */ }
  // Run 1 of every case, then run 2 of every case; runApart never runs two of one case at once.
  const tasks = Array.from({ length: runs }, (_, i) => [...cases.values()].map(c => ({ key: c.id, run: () => oneRun(c, i) }))).flat();
  const oneRun = async (c: Case, i: number): Promise<CaseResult> => {
    if (stopped) {
      return { id: c.id, run: i + 1, questions: c.questions.length, files: [], check: { errors: 0, warnings: 0, hints: 0 }, failed: 'not run: an earlier case hit a usage limit', infra: true, agent: { seconds: 0, costUsd: 0, turns: 0, usedSkill: false } };
    }
    console.log(`${c.id} #${i + 1}: drawing`);
    // An error the case did not catch (its setup, its cleanup) fails this case, not the run and the cases already done.
    const r = await runCase(c, i + 1, outDir).catch((e: unknown): CaseResult => {
      if (e instanceof FatalError) throw e;
      return { id: c.id, run: i + 1, questions: c.questions.length, files: [], check: { errors: 0, warnings: 0, hints: 0 }, failed: `the benchmark failed on this case: ${(e as Error).message}`, infra: true, agent: { seconds: 0, costUsd: 0, turns: 0, usedSkill: false } };
    });
    console.log(`${c.id} #${i + 1}: ${r.failed ? `${r.infra ? 'not counted' : 'scores zero'} (${r.failed})` : `reader ${Math.round(readerScore(r, c.questions.length) * 100)}%, review ${reviewPasses(r)}/4, check ${r.check.errors}E ${r.check.warnings}W`}`);
    return r;
  };
  const results = await runApart(tasks, jobs).finally(() => removeTree(snapDir));
  // The CLI and the guide are this checkout's, read live: a change to them during the run is said, and recorded.
  const after = treeState(ROOT, LIVE);
  // Unknown at either end (git could not list the files) is reported as changed.
  const changedDuringRun = tree === undefined || after === undefined || after !== tree;
  if (changedDuringRun) console.log('\nwarning: src/, guide/, fonts/, the cases or package-lock.json changed during the run, so later cases may have run other code than earlier ones');
  const models = [...new Set(results.map(r => r.agent.model).filter(Boolean))].join(', ');
  // The folder that ran, through any link the path went by.
  const plugin = relative(ROOT, pluginReal) || '.';
  const maxOutputTokens = process.env.CLAUDE_CODE_MAX_OUTPUT_TOKENS ?? 'default';
  // What else the sessions run under: the user-level CLAUDE.md loads into every session, and Claude and Anthropic
  // variables (a default model, say) pass through. Hashes, so nothing private is saved.
  const hash = (t: string) => createHash('sha256').update(t).digest('hex').slice(0, 12);
  const userInstructions = hash(CLAUDE_DIRS.map(c => { try { return readFileSync(join(c, 'CLAUDE.md'), 'utf8'); } catch { return ''; } }).join('\0'));
  // Only variables that change what a session does (the model, the provider, the endpoint, the output limit): a key, a
  // token or an IDE's port differs between sessions without changing anything measured.
  const behaviour = /^(ANTHROPIC_(MODEL|DEFAULT_[A-Z]+_MODEL|SMALL_FAST_MODEL|BASE_URL)|CLAUDE_CODE_(USE_[A-Z]+|MAX_OUTPUT_TOKENS|SUBAGENT_MODEL)|MAX_THINKING_TOKENS)$/;
  const passedEnv = hash(Object.entries(agentEnv(process.env, {})).filter(([k]) => behaviour.test(k)).sort().map(([k, v]) => `${k}=${v}`).join('\n'));
  const meta = { label, date: new Date().toISOString(), plugin, ...(changedDuringRun ? { changedDuringRun } : {}), maxOutputTokens, timeoutMinutes: agentMinutes, userInstructions, passedEnv, head, liveTree: tree ?? 'unknown', agentModel: models || agentModel || 'unknown', judgeModel, markerModel, runs, ...before };
  writeFileSync(join(outDir, 'results.json'), JSON.stringify({ meta, results }, null, 2));
  writeFileSync(join(outDir, 'report.md'), reportMarkdown(label, results, cases));
  writeFileSync(join(outDir, 'index.html'), contactSheet(label, results, cases));
  const s = summarize(results, cases);
  if (stopped) console.log(`\nstopped early: ${stopped}`);
  console.log(`\n${label}: reader ${Math.round(s.reader * 100)}%, review ${s.review.toFixed(2)}/4, craft clean ${Math.round(s.clean * 100)}%, ${s.scored}/${s.cases} scored${s.infra ? `, ${s.infra} not counted (machinery)` : ''}`);
  console.log(`report: ${join(outDir, 'report.md')}\ncontact sheet: ${join(outDir, 'index.html')}`);
}

function loadRun(label: string) {
  const f = join(RESULTS, label, 'results.json');
  if (!existsSync(f)) throw new Error(`no results for "${label}" in ${RESULTS}`);
  return JSON.parse(readFileSync(f, 'utf8')) as { meta: Record<string, unknown>; results: CaseResult[] };
}

/** Rebuild a run's grading page from its results, after the page changed. */
function sheet(label: string) {
  const out = join(RESULTS, label, 'index.html');
  writeFileSync(out, contactSheet(label, loadRun(label).results, loadCases()));
  console.log(`contact sheet: ${out}`);
}

/** The side-by-side page for two runs, in results/pair-<a>-vs-<b>/. */
function pair(a: string, b: string) {
  const dir = join(RESULTS, `pair-${basename(a)}-vs-${basename(b)}`);
  mkdirSync(dir, { recursive: true });
  const out = join(dir, 'index.html');
  // The pictures are copied in under names that say only the side, so opening one in a tab does not show its run.
  const page = pairSheet({ label: a, results: loadRun(a).results }, { label: b, results: loadRun(b).results }, loadCases(), f => existsSync(join(RESULTS, f)));
  for (const { from, to } of page.images) { mkdirSync(dirname(join(dir, to)), { recursive: true }); copyFileSync(join(RESULTS, from), join(dir, to)); }
  writeFileSync(out, page.html);
  console.log(`side by side: ${out}`);
}

/** Ask every question with no diagram at all. A question a reader gets right blind measures what the reader already
 *  knew, not the diagram: rewrite it around the material's own names. */
async function blind() {
  const cases = loadCases();
  const cwd = mkdtempSync(join(tmpdir(), 'fdbench-blind-'));
  let flagged = 0, partly = 0;
  try {
    const out = await pool([...cases.values()].map(c => async () => {
      const questions = c.questions.map(q => `${q.n}. ${q.text}`).join('\n');
      const { answers } = await judge<{ answers: { n: number; answer: string }[] }>(prompt('blind', { questions }), cwd, judgeModel, false, x => readerProblem(x, c.questions.length));
      return { c, answers, marks: await mark(c, answers, cwd) };
    }), jobs);
    for (const { c, answers, marks } of out) {
      for (const m of marks.filter(m => m.verdict !== 'wrong')) {
        if (m.verdict === 'correct') flagged++; else partly++;
        const q = c.questions.find(q => q.n === m.n);
        console.log(`${m.verdict === 'correct' ? 'FIX ' : 'note'} ${c.id} #${m.n} answered ${m.verdict} without the diagram: ${q?.text}\n   guess: ${answers.find(a => a.n === m.n)?.answer}`);
      }
    }
  } finally { for (const d of [cwd, sessionsOf(cwd)]) rmSync(d, { recursive: true, force: true }); }
  // A partly right guess raises every run's floor by the same half point, so it does not hide a change; a fully
  // right one measures nothing and has to be rewritten.
  console.log(`\n${flagged} question(s) answered right without the diagram; ${partly} partly`);
  process.exitCode = flagged ? 1 : 0;
}

function compare(a: string, b: string) {
  const cases = loadCases();
  const A = loadRun(a), B = loadRun(b);
  // Totals are taken over the runs both have, so a run of two cases is not set against a run of twelve.
  const shared = sharedRuns(A.results, B.results);
  const sa = summarize(shared.a, cases), sb = summarize(shared.b, cases);
  console.log(compareMarkdown({ label: basename(a), summary: sa }, { label: basename(b), summary: sb }));
  const problems: string[] = [];
  if (shared.onlyA.length) problems.push(`only in ${basename(a)}, left out: ${shared.onlyA.join(', ')}`);
  if (shared.onlyB.length) problems.push(`only in ${basename(b)}, left out: ${shared.onlyB.join(', ')}`);
  // The skill is what a comparison is for, so a different one is said, not counted as a problem.
  if (String(A.meta.pluginHash) !== String(B.meta.pluginHash)) console.log(`skill: ${A.meta.plugin} / ${B.meta.plugin} (different)`);
  for (const [label, m] of [[a, A.meta], [b, B.meta]] as const) {
    if (m.changedDuringRun) problems.push(`${label}: the CLI, fonts or cases changed during that run, so its cases did not all run the same code`);
  }
  // The agent's output limit decides whether a long reply fails, which counts against the skill.
  if (String(A.meta.liveTree) !== String(B.meta.liveTree)) console.log(`checkout: ${A.meta.head} / ${B.meta.head} (the CLI, guide, fonts or cases differ)`);
  for (const k of ['judgeModel', 'markerModel', 'agentModel', 'claude', 'maxOutputTokens', 'timeoutMinutes', 'userInstructions', 'passedEnv']) {
    if (String(A.meta[k]) !== String(B.meta[k])) problems.push(`differs between the runs: ${k} (${A.meta[k]} / ${B.meta[k]})`);
  }
  if (shared.machinery.length) problems.push(`left out of both, because the machinery failed in one run: ${shared.machinery.join(', ')}`);
  if (String(A.meta.fingerprint) !== String(B.meta.fingerprint)) problems.push("the cases, the judges' prompts or the runner changed between the runs, so a change in the totals is not the skill's alone");
  for (const p of problems) console.log(p);
  process.exitCode = problems.length ? 1 : 0;
}

try {
  if (flag('--compare')) {
    const i = argv.indexOf('--compare');
    compare(argv[i + 1], argv[i + 2]);
  } else if (flag('--sheet')) {
    sheet(opt('--sheet')!);
  } else if (flag('--pair')) {
    const i = argv.indexOf('--pair');
    pair(argv[i + 1], argv[i + 2]);
  } else if (flag('--blind')) {
    await blind();
  } else {
    await benchmark();
  }
} catch (e) {
  if (!(e instanceof FatalError)) throw e;
  console.error(`stopped: ${e.message}`);
  process.exitCode = 2;
}
