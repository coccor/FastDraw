// The diagram benchmark. Runs an agent with this checkout's skill and CLI on each case in bench/cases, then scores
// what it drew with judges that see only the rendered picture. See bench/README.md.
//
//   node bench/run.ts [--cases a,b] [--runs 1] [--jobs 3] [--model M] [--judge-model opus] [--label name]
//   node bench/run.ts --blind [--cases a,b]        flag questions a reader answers without the diagram
//   node bench/run.ts --compare <label> <label>    two runs' totals side by side

import { spawn, execFileSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync, chmodSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  type Case, type CaseResult, type Mark, type Review,
  CRITERIA, compareMarkdown, contactSheet, extractJson, npxShim, parseCase, parseCheck, readerScore, reportMarkdown, summarize,
} from './lib.ts';

const BENCH = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(BENCH, '..');
const CLI = join(ROOT, 'src', 'cli.ts');
const PLUGIN = join(ROOT, 'plugins', 'fastdraw');
const RESULTS = join(BENCH, 'results');
/** The npx the shim hands everything else to, found before the shim is on the PATH. */
const REAL_NPX = (() => {
  try { return execFileSync('sh', ['-c', 'command -v npx'], { encoding: 'utf8' }).trim() || 'npx'; } catch { return 'npx'; }
})();

// ---------- arguments ----------

const argv = process.argv.slice(2);
const flag = (name: string) => argv.includes(name);
const opt = (name: string, dflt?: string) => { const i = argv.indexOf(name); return i >= 0 ? argv[i + 1] : dflt; };
const caseFilter = opt('--cases')?.split(',').map(s => s.trim()).filter(Boolean);
const runs = Number(opt('--runs', '1'));
const jobs = Number(opt('--jobs', '3'));
const agentModel = opt('--model');
const judgeModel = opt('--judge-model', 'opus')!;
const markerModel = opt('--marker-model', 'sonnet')!;
const agentMinutes = Number(opt('--timeout', '30'));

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

const prompt = (name: string, vars: Record<string, string>) =>
  readFileSync(join(BENCH, 'prompts', `${name}.md`), 'utf8').replace(/\{\{(\w+)\}\}/g, (_, k) => vars[k] ?? '');

// ---------- running claude ----------

interface Run { code: number | null; stdout: string; stderr: string; seconds: number; timedOut: boolean }

/** One headless Claude Code session. The prompt goes on stdin, so no option can swallow it. Settings come from the
 *  project only (the workspace has none), so the person's own plugins and skills stay out of the run. */
function claude(args: string[], input: string, cwd: string, env: NodeJS.ProcessEnv, minutes: number): Promise<Run> {
  const start = Date.now();
  return new Promise(done => {
    const p = spawn('claude', ['-p', '--setting-sources', 'project', ...args], { cwd, env, stdio: ['pipe', 'pipe', 'pipe'] });
    let stdout = '', stderr = '', timedOut = false;
    p.stdout.on('data', d => { stdout += d; });
    p.stderr.on('data', d => { stderr += d; });
    const timer = setTimeout(() => { timedOut = true; p.kill('SIGTERM'); }, minutes * 60_000);
    p.on('close', code => { clearTimeout(timer); done({ code, stdout, stderr, seconds: (Date.now() - start) / 1000, timedOut }); });
    p.stdin.end(input);
  });
}

/** A judge: a fresh session that can only read the images in its own folder. Its reply is parsed as JSON; a reply
 *  without valid JSON is asked once more before the case is marked failed. */
async function judge<T>(text: string, cwd: string, model: string, tools: string): Promise<T> {
  let last = '';
  for (let attempt = 0; attempt < 2; attempt++) {
    const args = ['--output-format', 'json', '--model', model, '--permission-mode', 'dontAsk', '--tools', tools];
    if (tools) args.push('--allowedTools', tools);
    const r = await claude(args, text, cwd, process.env, 10);
    try {
      // --output-format json prints the result object, or (newer Claude Code) the session's events with it last.
      const parsed = JSON.parse(r.stdout) as { type?: string; result?: string } | { type?: string; result?: string }[];
      const out = Array.isArray(parsed) ? parsed.find(e => e.type === 'result') : parsed;
      last = out?.result ?? r.stdout;
      return extractJson<T>(last);
    } catch { last = last || r.stdout || r.stderr; }
  }
  throw new Error(`the judge gave no usable answer: ${last.slice(0, 300)}`);
}

// ---------- one case ----------

function filesUnder(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    if (name === 'node_modules' || name.startsWith('.')) continue;
    const p = join(dir, name);
    if (statSync(p).isDirectory()) out.push(...filesUnder(p)); else out.push(p);
  }
  return out;
}

const fastdraw = (args: string[], cwd: string) => {
  try {
    return { ok: true, out: execFileSync(process.execPath, ['--disable-warning=ExperimentalWarning', CLI, ...args], { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }) };
  } catch (e) {
    const err = e as { stdout?: string; stderr?: string };
    return { ok: false, out: `${err.stdout ?? ''}${err.stderr ?? ''}` };
  }
};

async function runCase(c: Case, run: number, outDir: string): Promise<CaseResult> {
  const result: CaseResult = { id: c.id, run, files: [], check: { errors: 0, warnings: 0, hints: 0 }, agent: { seconds: 0, costUsd: 0, turns: 0, usedSkill: false } };
  const tmp = mkdtempSync(join(tmpdir(), `fdbench-${c.id}-`));
  const ws = join(tmp, 'work');
  const bin = join(tmp, 'bin');
  mkdirSync(ws); mkdirSync(bin);
  const material = join(BENCH, 'cases', c.id, 'files');
  if (existsSync(material)) cpSync(material, ws, { recursive: true });
  const seeded = new Set(filesUnder(ws).map(f => relative(ws, f)));
  // `fastdraw` on the PATH is this checkout's CLI, so the run measures this checkout's language, checker and guide.
  // The skill runs `npx -y fastdraw[@latest]` first (its allowed-tools grant that), which would fetch the published
  // CLI from npm instead: an `npx` in front of the real one sends those to this checkout's CLI too.
  const node = `"${process.execPath}" --disable-warning=ExperimentalWarning "${CLI}"`;
  writeFileSync(join(bin, 'fastdraw'), `#!/bin/sh\nexec ${node} "$@"\n`);
  writeFileSync(join(bin, 'npx'), npxShim(node, REAL_NPX));
  chmodSync(join(bin, 'fastdraw'), 0o755);
  chmodSync(join(bin, 'npx'), 0o755);
  // The agent gets a copy of the plugin: it may read and write what it is given, and never this checkout's skill.
  const plugin = join(tmp, 'plugin');
  cpSync(PLUGIN, plugin, { recursive: true });
  // git init keeps Claude Code from walking up past the workspace looking for a project.
  execFileSync('git', ['init', '-q'], { cwd: ws });

  const caseOut = join(outDir, c.id, String(run));
  mkdirSync(caseOut, { recursive: true });
  try {
    const args = [
      '--output-format', 'stream-json', '--verbose',
      '--plugin-dir', plugin, '--add-dir', plugin,
      '--permission-mode', 'dontAsk',
      '--allowedTools', 'Bash(fastdraw *)', 'Bash(mkdir *)', 'Bash(ls *)', 'Read', 'Write', 'Edit', 'Glob', 'Grep', 'Skill',
    ];
    if (agentModel) args.push('--model', agentModel);
    const env = { ...process.env, PATH: `${bin}:${process.env.PATH}` };
    const r = await claude(args, c.request + prompt('suffix', {}), ws, env, agentMinutes);
    writeFileSync(join(caseOut, 'transcript.jsonl'), r.stdout);
    result.agent.seconds = r.seconds;
    for (const line of r.stdout.split('\n')) {
      if (!line.trim()) continue;
      let ev: any;
      try { ev = JSON.parse(line); } catch { continue; }
      if (ev.type === 'assistant') {
        for (const part of ev.message?.content ?? []) {
          if (part.type === 'tool_use' && part.name === 'Skill' && /fastdraw/.test(JSON.stringify(part.input))) result.agent.usedSkill = true;
        }
      }
      if (typeof ev.total_cost_usd === 'number') { result.agent.costUsd = ev.total_cost_usd; result.agent.turns = ev.num_turns ?? 0; }
    }
    if (r.timedOut) result.failed = `the agent ran past ${agentMinutes} minutes`;

    const drawn = filesUnder(ws).filter(f => f.endsWith('.fdraw') && !seeded.has(relative(ws, f)));
    if (!drawn.length) { result.failed ??= 'the agent wrote no .fdraw file'; return result; }
    const images: string[] = [];
    let checkOut = '';
    for (const f of drawn) {
      const name = relative(ws, f).replace(/[\\/]/g, '__');
      cpSync(f, join(caseOut, name));
      result.files.push(name);
      const ch = fastdraw(['check', f], ws);
      checkOut += ch.out;
      const n = parseCheck(ch.out);
      result.check.errors += n.errors; result.check.warnings += n.warnings; result.check.hints += n.hints;
      const png = join(caseOut, name.replace(/\.fdraw$/, '.png'));
      if (fastdraw(['render', f, '-o', png], ws).ok) images.push(png);
    }
    writeFileSync(join(caseOut, 'check.txt'), checkOut);
    if (!images.length) { result.failed ??= 'no diagram rendered'; return result; }
    if (result.failed) return result;

    // The judges see only the pictures, in a folder of their own: never the .fdraw file or the agent's reasoning.
    const seen = join(tmp, 'judge');
    mkdirSync(seen);
    const listed = images.map((p, i) => { const to = join(seen, `diagram-${i + 1}.png`); cpSync(p, to); return `- ${to}`; }).join('\n');
    const questions = c.questions.map(q => `${q.n}. ${q.text}`).join('\n');
    const [reader, review] = await Promise.all([
      judge<{ answers: { n: number; answer: string }[] }>(prompt('reader', { images: listed, questions }), seen, judgeModel, 'Read'),
      judge<Review>(prompt('reviewer', { images: listed, request: c.request }), seen, judgeModel, 'Read'),
    ]);
    result.answers = reader.answers;
    result.review = review;
    result.marks = await mark(c, reader.answers, seen);
    writeFileSync(join(caseOut, 'judges.json'), JSON.stringify({ answers: result.answers, marks: result.marks, review }, null, 2));
  } catch (e) {
    result.failed ??= (e as Error).message;
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
  return result;
}

async function mark(c: Case, answers: { n: number; answer: string }[], cwd: string): Promise<Mark[]> {
  const items = c.questions.map(q =>
    `${q.n}. Question: ${q.text}\n   Expected: ${q.answer}\n   Reader: ${answers.find(a => a.n === q.n)?.answer ?? 'not shown'}`).join('\n');
  return (await judge<{ marks: Mark[] }>(prompt('marker', { items }), cwd, markerModel, '')).marks;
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

function defaultLabel(): string {
  const sha = execFileSync('git', ['rev-parse', '--short', 'HEAD'], { cwd: ROOT, encoding: 'utf8' }).trim();
  const dirty = execFileSync('git', ['status', '--porcelain', '--', 'plugins', 'guide', 'src'], { cwd: ROOT, encoding: 'utf8' }).trim() ? '-dirty' : '';
  const stamp = new Date().toISOString().slice(0, 16).replace(/[-:]/g, '').replace('T', '-');
  return `${stamp}-${sha}${dirty}`;
}

async function benchmark() {
  const cases = loadCases();
  const label = opt('--label') ?? defaultLabel();
  const outDir = join(RESULTS, label);
  mkdirSync(outDir, { recursive: true });
  const tasks = [...cases.values()].flatMap(c => Array.from({ length: runs }, (_, i) => async () => {
    console.log(`${c.id} #${i + 1}: drawing`);
    const r = await runCase(c, i + 1, outDir);
    console.log(`${c.id} #${i + 1}: ${r.failed ? `not scored (${r.failed})` : `reader ${Math.round(readerScore(r, c.questions.length) * 100)}%, review ${CRITERIA.filter(k => r.review?.criteria[k]?.pass).length}/4, check ${r.check.errors}E ${r.check.warnings}W`}`);
    return r;
  }));
  const results = await pool(tasks, jobs);
  const meta = { label, date: new Date().toISOString(), agentModel: agentModel ?? 'default', judgeModel, markerModel, runs };
  writeFileSync(join(outDir, 'results.json'), JSON.stringify({ meta, results }, null, 2));
  writeFileSync(join(outDir, 'report.md'), reportMarkdown(label, results, cases));
  writeFileSync(join(outDir, 'index.html'), contactSheet(label, results, cases));
  const s = summarize(results, cases);
  console.log(`\n${label}: reader ${Math.round(s.reader * 100)}%, review ${s.review.toFixed(2)}/4, craft clean ${Math.round(s.clean * 100)}%, ${s.scored}/${s.cases} scored`);
  console.log(`report: ${join(outDir, 'report.md')}\ncontact sheet: ${join(outDir, 'index.html')}`);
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
      const { answers } = await judge<{ answers: { n: number; answer: string }[] }>(prompt('blind', { questions }), cwd, judgeModel, '');
      return { c, answers, marks: await mark(c, answers, cwd) };
    }), jobs);
    for (const { c, answers, marks } of out) {
      for (const m of marks.filter(m => m.verdict !== 'wrong')) {
        if (m.verdict === 'correct') flagged++; else partly++;
        const q = c.questions.find(q => q.n === m.n);
        console.log(`${m.verdict === 'correct' ? 'FIX ' : 'note'} ${c.id} #${m.n} answered ${m.verdict} without the diagram: ${q?.text}\n   guess: ${answers.find(a => a.n === m.n)?.answer}`);
      }
    }
  } finally { rmSync(cwd, { recursive: true, force: true }); }
  // A partly right guess raises every run's floor by the same half point, so it does not hide a change; a fully
  // right one measures nothing and has to be rewritten.
  console.log(`\n${flagged} question(s) answered right without the diagram; ${partly} partly`);
  process.exitCode = flagged ? 1 : 0;
}

function compare(a: string, b: string) {
  const cases = loadCases();
  const load = (label: string) => {
    const f = join(RESULTS, label, 'results.json');
    if (!existsSync(f)) throw new Error(`no results for "${label}" in ${RESULTS}`);
    const { results } = JSON.parse(readFileSync(f, 'utf8')) as { results: CaseResult[] };
    return { label: basename(label), summary: summarize(results, cases) };
  };
  console.log(compareMarkdown(load(a), load(b)));
}

if (flag('--compare')) {
  const i = argv.indexOf('--compare');
  compare(argv[i + 1], argv[i + 2]);
} else if (flag('--blind')) {
  await blind();
} else {
  await benchmark();
}
