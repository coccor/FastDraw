// The diagram benchmark's parts that can be tested on their own: reading a case, pulling JSON out of a model's reply,
// scoring a run, writing its report and pages, and the few file steps a test can check on a temporary folder (links,
// the plugin's copy, the change check). bench/run.ts runs the sessions and holds the rest.

import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cpSync, existsSync, lstatSync, readdirSync, readFileSync, realpathSync, rmSync } from 'node:fs';
import { join } from 'node:path';

export interface Question { n: number; text: string; answer: string }
export interface Case { id: string; title: string; request: string; questions: Question[] }

/** A case file: `# Title`, then `## Request` (what the person types) and `## Questions` (a numbered list, each
 *  question followed by an indented `Answer:` line). Throws with the file's problem, so a broken case stops the run. */
export function parseCase(id: string, text: string): Case {
  const title = /^#\s+(.+)$/m.exec(text)?.[1].trim();
  if (!title) throw new Error(`${id}: the case needs a "# Title" line`);
  const sections = new Map<string, string>();
  for (const part of text.split(/^##\s+/m).slice(1)) {
    const nl = part.indexOf('\n');
    sections.set(part.slice(0, nl).trim().toLowerCase(), part.slice(nl + 1).trim());
  }
  const request = sections.get('request');
  if (!request) throw new Error(`${id}: the case needs a "## Request" section`);
  const qs = sections.get('questions');
  if (!qs) throw new Error(`${id}: the case needs a "## Questions" section`);
  // Every line is a question, its answer, or blank: a question or an answer wrapped onto a second line would
  // otherwise be cut short without a word, and the marker would grade against half of it.
  const questions: Question[] = [];
  let open: { n: number; text: string } | undefined;
  for (const [i, line] of qs.split('\n').entries()) {
    const q = /^(\d+)\.\s+(.+)$/.exec(line);
    const a = /^\s+Answer:\s*(.+)$/.exec(line);
    if (q) {
      if (open) throw new Error(`${id}: question ${open.n} has no "Answer:" line under it`);
      open = { n: Number(q[1]), text: q[2].trim() };
    } else if (a && open) {
      questions.push({ ...open, answer: a[1].trim() });
      open = undefined;
    } else if (line.trim()) {
      throw new Error(`${id}: line ${i + 1} of the questions is neither "N. question" nor an indented "Answer: ..." (keep each on one line)`);
    }
  }
  if (open) throw new Error(`${id}: question ${open.n} has no "Answer:" line under it`);
  // The judges' replies are checked question by question, 1 to N.
  questions.forEach((q, i) => { if (q.n !== i + 1) throw new Error(`${id}: question ${q.n} should be numbered ${i + 1}; number the questions 1, 2, 3 in order`); });
  if (!questions.length) throw new Error(`${id}: no questions found; write "1. Question?" then an indented "Answer: ..." line`);
  return { id, title, request, questions };
}

/** The last JSON object in a reply, fenced or bare. Models wrap JSON in prose or a ```json block; either works. */
export function extractJson<T = unknown>(reply: string): T {
  const fenced = [...reply.matchAll(/```(?:json)?\s*\n([\s\S]*?)```/g)].map(m => m[1]);
  for (const body of fenced.reverse()) {
    try { return JSON.parse(body) as T; } catch { /* try the next one */ }
  }
  // Bare: from each "{" backwards from the end, the first slice that parses.
  const end = reply.lastIndexOf('}');
  for (let i = reply.lastIndexOf('{', end); i >= 0; i = reply.lastIndexOf('{', i - 1)) {
    try { return JSON.parse(reply.slice(i, end + 1)) as T; } catch { /* widen */ }
    if (i === 0) break;
  }
  throw new Error(`no JSON object in the reply: ${reply.slice(0, 200)}`);
}

/** The counts from `fastdraw check`'s last line ("2 error(s), 1 warning(s), 0 hint(s)"); "ok: no problems found" is zero. */
export function parseCheck(out: string): { errors: number; warnings: number; hints: number } {
  const m = /(\d+) error\(s\), (\d+) warning\(s\), (\d+) hint\(s\)/.exec(out);
  if (m) return { errors: Number(m[1]), warnings: Number(m[2]), hints: Number(m[3]) };
  if (/no problems found/.test(out)) return { errors: 0, warnings: 0, hints: 0 };
  return { errors: 1, warnings: 0, hints: 0 }; // check did not finish: count it as an error, never as clean
}

export const CRITERIA = ['claim', 'mechanism', 'focus', 'economy'] as const;
export type Criterion = typeof CRITERIA[number];

export interface Mark { n: number; verdict: 'correct' | 'partial' | 'wrong'; note?: string }
export interface Review { summary?: string; criteria: Record<Criterion, { pass: boolean; critique?: string }>; fix?: string }

export interface CaseResult {
  id: string; run: number;
  /** Why the case produced no score (no diagram written, the agent failed, a judge failed); absent when scored. */
  failed?: string;
  /** The failure was the machinery's, not the skill's (a usage limit, a session error, the CLI not reached): the case
   *  is left out of the totals and counted apart, so it cannot read as a change in the skill. */
  infra?: boolean;
  /** How many questions the case had when it ran, so a later edit to the case does not rescore an old run. */
  questions?: number;
  files: string[];
  check: { errors: number; warnings: number; hints: number };
  answers?: { n: number; answer: string }[];
  marks?: Mark[];
  review?: Review;
  agent: { seconds: number; costUsd: number; turns: number; usedSkill: boolean; model?: string };
}

const VALUE = { correct: 1, partial: 0.5, wrong: 0 } as const;

/** Reader score: the share of questions answered, a partial answer counting half. 0 when the case failed. */
export function readerScore(r: CaseResult, questions: number): number {
  const total = r.questions ?? questions;
  if (!r.marks || !total) return 0;
  // One mark per question, the first given; a mark for a question the case does not have counts for nothing.
  const byQuestion = new Map<number, Mark>();
  for (const m of r.marks) if (m.n >= 1 && m.n <= total && !byQuestion.has(m.n)) byQuestion.set(m.n, m);
  return [...byQuestion.values()].reduce((s, m) => s + (VALUE[m.verdict] ?? 0), 0) / total;
}

export function reviewPasses(r: CaseResult): number {
  if (!r.review?.criteria) return 0;
  return CRITERIA.filter(c => r.review!.criteria[c]?.pass === true).length;
}

// ---------- the judges' replies ----------

const isObj = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x);

/** Why a reader's reply is unusable, or undefined when it is fine: answers as {n, answer}, one per question. */
export function readerProblem(x: unknown, questions: number): string | undefined {
  if (!isObj(x) || !Array.isArray(x.answers)) return 'no "answers" list';
  for (const a of x.answers) if (!isObj(a) || typeof a.n !== 'number' || typeof a.answer !== 'string') return 'an answer is not {n, answer}';
  const ns = new Set(x.answers.map(a => (a as { n: number }).n));
  for (let n = 1; n <= questions; n++) if (!ns.has(n)) return `no answer to question ${n}`;
}

/** Marks: exactly one per question, each correct, partial or wrong. */
export function marksProblem(x: unknown, questions: number): string | undefined {
  if (!isObj(x) || !Array.isArray(x.marks)) return 'no "marks" list';
  const seen = new Set<number>();
  for (const m of x.marks) {
    if (!isObj(m) || typeof m.n !== 'number' || !(m.verdict === 'correct' || m.verdict === 'partial' || m.verdict === 'wrong')) {
      return 'a mark is not {n, verdict: correct|partial|wrong}';
    }
    if (seen.has(m.n)) return `question ${m.n} is marked twice`;
    seen.add(m.n);
  }
  for (let n = 1; n <= questions; n++) if (!seen.has(n)) return `question ${n} is not marked`;
  if (seen.size !== questions) return 'a mark for a question the case does not have';
}

/** A review: the four criteria, each with a true or false pass. The summary, critiques and fix are read by people,
 *  not scored, so a reply without them is still usable. */
export function reviewProblem(x: unknown): string | undefined {
  if (!isObj(x) || !isObj(x.criteria)) return 'no "criteria" object';
  for (const c of CRITERIA) {
    const v = (x.criteria as Record<string, unknown>)[c];
    if (!isObj(v) || typeof v.pass !== 'boolean') return `criterion ${c} has no pass: true|false`;
  }
}

/** A message that says the account is out of usage: the run stops starting cases. */
export const isLimitMessage = (text: string) => /usage limit|rate limit|hit your limit|limit reached|out of (extra )?usage/i.test(text);

/** The agent's shell commands that run fastdraw, through npx or not. */
export function fastdrawCommands(commands: string[]): string[] {
  // fastdraw as the command of a segment (the start, or after ; & | ( ` $( or a newline), directly or through npx,
  // after any shell keyword (do, then, if, !), wrapper (time, timeout 120, env, exec, command, xargs -0) or VAR=value:
  // not a word in an argument, as in `grep fastdraw SKILL.md` or `which fastdraw`.
  const lead = String.raw`(?:(?:do|then|else|if|elif|while|until|!|time|exec|command|env|nohup|timeout\s+\S+|xargs(?:\s+-\S+)*|[A-Za-z_][A-Za-z0-9_]*=\S*)\s+)*`;
  const re = new RegExp(String.raw`(^|[;&|(\n\`]|\$\()\s*` + lead + String.raw`(npx\s+(-\S+\s+)*)?fastdraw(@\S+)?(\s|$|\)|\`|;)`);
  return commands.filter(c => re.test(c));
}

export interface Summary {
  cases: number; scored: number; infra: number;
  reader: number; review: number; clean: number;
  perCriterion: Record<Criterion, number>;
  minutes: number; costUsd: number; skill: number;
}

/** Totals over a run. A case the skill failed scores zero rather than dropping out, so a skill that stops drawing
 *  scores lower; a case the machinery failed (infra) is left out and counted in `infra`. */
export function summarize(all: CaseResult[], cases: Map<string, Case>): Summary {
  const results = all.filter(r => !r.infra);
  const n = results.length || 1;
  const perCriterion = Object.fromEntries(CRITERIA.map(c => [c, results.filter(r => r.review?.criteria?.[c]?.pass === true).length / n])) as Record<Criterion, number>;
  return {
    cases: all.length,
    scored: results.filter(r => !r.failed).length,
    infra: all.length - results.length,
    reader: results.reduce((s, r) => s + readerScore(r, cases.get(r.id)?.questions.length ?? 0), 0) / n,
    review: results.reduce((s, r) => s + reviewPasses(r), 0) / n,
    clean: results.filter(r => !r.failed && r.check.errors === 0 && r.check.warnings === 0).length / n,
    perCriterion,
    minutes: results.reduce((s, r) => s + r.agent.seconds, 0) / 60 / n,
    costUsd: results.reduce((s, r) => s + r.agent.costUsd, 0),
    skill: results.filter(r => r.agent.usedSkill).length / n,
  };
}

const pct = (x: number) => `${Math.round(x * 100)}%`;

export function reportMarkdown(label: string, results: CaseResult[], cases: Map<string, Case>): string {
  const s = summarize(results, cases);
  const lines = [
    `# Diagram benchmark: ${label}`,
    '',
    `${s.scored} of ${s.cases} runs scored.${s.infra ? ` **${s.infra} not counted: the machinery failed (see below), so these totals cover ${s.cases - s.infra}.**` : ''}`,
    '',
    '| Measure | Score |',
    '|---|---|',
    `| Reader: questions answered from the picture | ${pct(s.reader)} |`,
    `| Review: criteria passed, of 4 | ${s.review.toFixed(2)} |`,
    ...CRITERIA.map(c => `| — ${c} | ${pct(s.perCriterion[c])} |`),
    `| Craft: no check errors or warnings | ${pct(s.clean)} |`,
    `| Agent used the skill | ${pct(s.skill)} |`,
    `| Agent minutes per diagram | ${s.minutes.toFixed(1)} |`,
    `| Agent cost, whole run (USD, as reported) | ${s.costUsd.toFixed(2)} |`,
    '',
    '## Cases',
    '',
  ];
  for (const r of results) {
    const c = cases.get(r.id);
    lines.push(`### ${r.id}${r.run > 1 ? ` (run ${r.run})` : ''}${c ? `: ${c.title}` : ''}`, '');
    if (r.failed) { lines.push(`${r.infra ? 'Not counted (machinery)' : 'Not scored, counts as zero'}: ${r.failed}`, ''); continue; }
    lines.push(`Reader ${pct(readerScore(r, c?.questions.length ?? 0))} · review ${reviewPasses(r)}/4 · check ${r.check.errors} errors, ${r.check.warnings} warnings · ${(r.agent.seconds / 60).toFixed(1)} min`, '');
    if (r.review) {
      if (r.review.summary) lines.push(`The reviewer reads it as: ${r.review.summary}`, '');
      for (const k of CRITERIA) {
        const v = r.review.criteria[k];
        if (v) lines.push(`- **${k}** ${v.pass === true ? 'pass' : 'FAIL'}${v.critique ? `: ${v.critique}` : ''}`);
      }
      if (r.review.fix) lines.push(`- **Most important fix:** ${r.review.fix}`);
      lines.push('');
    }
    for (const q of c?.questions ?? []) {
      const a = r.answers?.find(x => x.n === q.n)?.answer ?? '(no answer)';
      const m = r.marks?.find(x => x.n === q.n);
      lines.push(`- ${m?.verdict ?? 'unmarked'} · ${q.text} — read: "${a}"; expected: "${q.answer}"`);
    }
    lines.push('');
  }
  return lines.join('\n');
}

const esc = (s: string) => s.replace(/[&<>"]/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch]!));

/** The contact sheet: every diagram of the run with its scores, and a good/bad choice and a sentence per diagram.
 *  "Download grades" saves grades.json, which goes to bench/calibration/. */
const CRITERION_TEXT: Record<Criterion, string> = {
  claim: 'it makes one point that answers the request',
  mechanism: 'it shows how it works, not only what the parts are',
  focus: 'the eye lands on what matters first',
  economy: 'nothing to remove, nothing missing',
};

export function contactSheet(label: string, results: CaseResult[], cases: Map<string, Case>): string {
  const cards = results.map(r => {
    const c = cases.get(r.id);
    const key = `${r.id}#${r.run}`;
    const imgs = r.files.map(f => `<img src="${esc(r.id)}/${r.run}/${esc(f.replace(/\.fdraw$/, '.png'))}" alt="">`).join('');
    const score = r.failed ? `Not scored: ${esc(r.failed)}` :
      `Reader ${pct(readerScore(r, c?.questions.length ?? 0))} · review ${reviewPasses(r)}/4 · check ${r.check.errors}E ${r.check.warnings}W`;
    // Each of the reviewer's verdicts, for the person to agree or disagree with: where they differ is what the
    // reviewer is calibrated on.
    const verdicts = r.review ? CRITERIA.map(k => {
      const v = r.review!.criteria?.[k];
      if (!v) return '';
      const name = `${key}:${k}`;
      return `<div class="verdict" data-criterion="${k}" data-pass="${v.pass === true}">
<p><b>${k}</b> <span class="def">(${CRITERION_TEXT[k]})</span>: the reviewer says <span class="${v.pass === true ? 'pass' : 'fail'}">${v.pass === true ? 'pass' : 'fail'}</span>. ${esc(v.critique ?? '')}</p>
<div class="grade"><label><input type="radio" name="${esc(name)}" value="agree"> The reviewer is right</label>
<label><input type="radio" name="${esc(name)}" value="disagree"> The reviewer is wrong</label>
<input type="text" placeholder="If it is wrong: why" size="70"></div></div>`;
    }).join('\n') : '';
    return `<section data-key="${esc(key)}" data-files="${esc(r.files.join(','))}">
<h2>${esc(c?.title ?? r.id)}</h2>
<p class="req">${esc(c?.request ?? '')}</p>
<div class="imgs">${imgs || '<p>No diagram.</p>'}</div>
<p class="score">${score}</p>
${r.review?.summary ? `<p class="summary">The reviewer reads it as: ${esc(r.review.summary)}</p>` : ''}
${verdicts}
${r.review?.fix ? `<p class="fix">Its most important fix: ${esc(r.review.fix)}</p>` : ''}
<div class="grade overall"><input type="text" placeholder="Anything the reviewer missed (optional)" size="90"></div>
</section>`;
  }).join('\n');
  return `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><title>Diagram benchmark: ${esc(label)}</title>
<style>
body{font:15px/1.5 system-ui,sans-serif;margin:24px auto;max-width:1200px;padding:0 16px;color:#222}
section{border-top:1px solid #ccc;padding:16px 0 24px}
h2{margin:0 0 4px;font-size:18px} .req{color:#555;white-space:pre-wrap;margin:0 0 12px}
.imgs img{max-width:100%;border:1px solid #ddd;margin:0 0 8px;display:block}
.score{font-family:ui-monospace,monospace;font-size:13px} .summary,.fix{color:#444}
.def{color:#666} .verdict{margin:8px 0 12px} .verdict p{margin:0 0 4px} .pass{color:#1a7f37;font-weight:600} .fail{color:#c62828;font-weight:600}
.grade{display:flex;gap:16px;align-items:center}
button{font:inherit;padding:6px 14px;position:sticky;top:8px}
</style></head><body>
<h1>Diagram benchmark: ${esc(label)}</h1>
<p>A reviewer (a separate Claude session that saw only the picture and the request) passed or failed each diagram on four criteria. Under each diagram are its verdicts. For each one, say whether the reviewer is right, and why when it is wrong, then download the grades.</p>
<button id="save">Download grades</button>
${cards}
<script>
document.getElementById('save').onclick = () => {
  const grades = [...document.querySelectorAll('section')].map(s => ({
    key: s.dataset.key, files: s.dataset.files.split(',').filter(Boolean),
    verdicts: Object.fromEntries([...s.querySelectorAll('.verdict')].map(v => [v.dataset.criterion, {
      reviewer: v.dataset.pass === 'true' ? 'pass' : 'fail',
      person: v.querySelector('input[type=radio]:checked')?.value ?? null,
      why: v.querySelector('input[type=text]').value.trim(),
    }])),
    missed: s.querySelector('.overall input').value.trim(),
  })).filter(g => g.missed || Object.values(g.verdicts).some(v => v.person));
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([JSON.stringify({ run: ${JSON.stringify(label)}, grades }, null, 2)], { type: 'application/json' }));
  a.download = 'grades.json'; a.click();
};
</script></body></html>
`;
}

/** Two runs' diagrams of each case side by side, for a person to pick the better. Which run is on the left is decided
 *  per case from a hash of its key and both labels, half each way, so the sides are mixed but the page is the same
 *  each time it is built. Nothing a person sees names a run: the pictures are copied (`images`, paths relative to the
 *  results folder and to the page's folder) under names that say only the case and the side, and the downloaded picks
 *  name the run of each side. */
export function pairSheet(a: { label: string; results: CaseResult[] }, b: { label: string; results: CaseResult[] }, cases: Map<string, Case>, has: (picture: string) => boolean = () => true):
  { html: string; images: { from: string; to: string }[] } {
  const byKey = new Map(b.results.map(r => [`${r.id}#${r.run}`, r]));
  const both = a.results.filter(r => byKey.has(`${r.id}#${r.run}`) && !r.infra && !byKey.get(`${r.id}#${r.run}`)!.infra);
  const hash = (k: string) => createHash('sha256').update(`${a.label}\n${b.label}\n${k}`).digest('hex');
  const keys = both.map(r => `${r.id}#${r.run}`);
  const flipped = new Set([...keys].sort((x, y) => hash(x).localeCompare(hash(y))).slice(0, Math.floor(keys.length / 2)));
  const images: { from: string; to: string }[] = [];
  const imgs = (label: string, r: CaseResult, side: string) => r.files.length ? r.files.map((f, i) => {
    const to = `img/${r.id}-${r.run}-${side}${r.files.length > 1 ? `-${i + 1}` : ''}.png`;
    const from = `${label}/${r.id}/${r.run}/${f.replace(/\.fdraw$/, '.png')}`;
    if (!has(from)) return '<p>A diagram that did not render.</p>';
    images.push({ from, to });
    return `<img src="${esc(to)}" alt="">`;
  }).join('') : '<p>No diagram.</p>';
  const cards = both.map(ra => {
    const key = `${ra.id}#${ra.run}`;
    const rb = byKey.get(key)!;
    const c = cases.get(ra.id);
    const [left, right] = flipped.has(key) ? [{ s: b, r: rb }, { s: a, r: ra }] : [{ s: a, r: ra }, { s: b, r: rb }];
    return `<section data-key="${esc(key)}" data-left="${esc(left.s.label)}" data-right="${esc(right.s.label)}">
<h2>${esc(c?.title ?? ra.id)}</h2>
<p class="req">${esc(c?.request ?? '')}</p>
<div class="pair"><div><h3>Left</h3>${imgs(left.s.label, left.r, 'left')}</div><div><h3>Right</h3>${imgs(right.s.label, right.r, 'right')}</div></div>
<div class="grade"><label><input type="radio" name="${esc(key)}" value="left"> Left is better</label>
<label><input type="radio" name="${esc(key)}" value="right"> Right is better</label>
<label><input type="radio" name="${esc(key)}" value="same"> About the same</label>
<input type="text" placeholder="Why, in one sentence" size="70"></div>
</section>`;
  }).join('\n');
  const html = `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><title>Diagram benchmark: which is better</title>
<style>
body{font:15px/1.5 system-ui,sans-serif;margin:24px auto;max-width:1800px;padding:0 16px;color:#222}
section{border-top:1px solid #ccc;padding:16px 0 24px}
h2{margin:0 0 4px;font-size:18px} h3{margin:0 0 4px;font-size:14px;color:#555} .req{color:#555;white-space:pre-wrap;margin:0 0 12px}
.pair{display:grid;grid-template-columns:1fr 1fr;gap:16px;align-items:start}
.pair img{max-width:100%;border:1px solid #ddd;margin:0 0 8px;display:block}
.grade{display:flex;gap:16px;align-items:center;margin-top:8px}
button{font:inherit;padding:6px 14px;position:sticky;top:8px}
</style></head><body>
<h1>Which diagram is better?</h1>
<p>Each case shows two diagrams drawn for the same request. The sides are mixed from case to case. Pick the one you would rather have, say why, then download the picks.</p>
<button id="save">Download picks</button>
${cards}
<script>
document.getElementById('save').onclick = () => {
  const picks = [...document.querySelectorAll('section')].map(s => {
    const side = s.querySelector('input[type=radio]:checked')?.value ?? null;
    return { key: s.dataset.key, left: s.dataset.left, right: s.dataset.right, side,
      better: side === 'left' ? s.dataset.left : side === 'right' ? s.dataset.right : side,
      why: s.querySelector('input[type=text]').value.trim() };
  }).filter(p => p.side);
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([JSON.stringify({ runs: ${JSON.stringify([a.label, b.label])}, picks }, null, 2)], { type: 'application/json' }));
  a.download = 'picks.json'; a.click();
};
</script></body></html>
`;
  return { html, images };
}

/** The runs both results have (by case and run number), and those only one has. Totals compare only over the first. */
export function sharedRuns(a: CaseResult[], b: CaseResult[]):
  { a: CaseResult[]; b: CaseResult[]; onlyA: string[]; onlyB: string[]; machinery: string[] } {
  const key = (r: CaseResult) => `${r.id}#${r.run}`;
  const inA = new Set(a.map(key)), inB = new Set(b.map(key));
  // A case the machinery failed in either run is left out of both, so the two totals cover the same cases.
  const machinery = new Set([...a, ...b].filter(r => r.infra).map(key));
  const keep = (r: CaseResult, other: Set<string>) => other.has(key(r)) && !machinery.has(key(r));
  return {
    a: a.filter(r => keep(r, inB)), b: b.filter(r => keep(r, inA)),
    onlyA: [...inA].filter(k => !inB.has(k)), onlyB: [...inB].filter(k => !inA.has(k)),
    machinery: [...machinery].filter(k => inA.has(k) && inB.has(k)),
  };
}

/** Two runs side by side: each measure's value in both and the change. */
export function compareMarkdown(a: { label: string; summary: Summary }, b: { label: string; summary: Summary }): string {
  const row = (name: string, x: number, y: number, fmt: (v: number) => string) =>
    `| ${name} | ${fmt(x)} | ${fmt(y)} | ${y - x >= 0 ? '+' : ''}${fmt(y - x)} |`;
  const A = a.summary, B = b.summary;
  return [
    `| Measure | ${a.label} | ${b.label} | Change |`,
    '|---|---|---|---|',
    row('Reader', A.reader, B.reader, pct),
    row('Review (of 4)', A.review, B.review, v => v.toFixed(2)),
    ...CRITERIA.map(c => row(`— ${c}`, A.perCriterion[c], B.perCriterion[c], pct)),
    row('Craft clean', A.clean, B.clean, pct),
    row('Minutes per diagram', A.minutes, B.minutes, v => v.toFixed(1)),
    `| Runs scored | ${A.scored}/${A.cases} | ${B.scored}/${B.cases} | |`,
    `| Not counted (machinery) | ${A.infra} | ${B.infra} | |`,
    '',
  ].join('\n');
}

/** A shell script standing in for `npx`: `npx [-y] fastdraw[@version] …` runs `command …` (this checkout's CLI), and
 *  anything else goes to the real npx unchanged. */
export function npxShim(command: string, realNpx: string): string {
  return [
    '#!/bin/sh',
    'n=0',
    'for a in "$@"; do',
    '  case "$a" in',
    '    -y|--yes|-q|--quiet) n=$((n+1)) ;;',
    `    fastdraw|fastdraw@*) shift $((n+1)); exec ${command} "$@" ;;`,
    '    *) break ;;',
    '  esac',
    'done',
    `exec "${realNpx}" "$@"`,
    '',
  ].join('\n');
}

/** The `fastdraw` on the agent's PATH: logs each call to `log` (which shows the calls reached this checkout's CLI),
 *  refuses `setup` and `open` (they write to the home folder or start a server), and runs `command` with the rest. */
export function fastdrawShim(command: string, log: string): string {
  return [
    '#!/bin/sh',
    `printf '%s\\n' "$*" >> "${log}"`,
    'case "$1" in',
    '  setup|open) echo "fastdraw $1 is not available in this benchmark run" >&2; exit 2 ;;',
    'esac',
    `exec ${command} "$@"`,
    '',
  ].join('\n');
}

/** The environment the agent's session gets: what a shell and Claude Code need, and nothing else, so tokens in the
 *  person's shell (GH_TOKEN, NPM_TOKEN and the like) never reach a command the agent runs. Claude Code signs in from
 *  its own files; ANTHROPIC_* and CLAUDE_* pass for those who sign in by variable, and `redact` keeps their values
 *  out of what the run saves. Proxy and certificate settings pass so Claude Code reaches the API behind a proxy. */
export function agentEnv(from: NodeJS.ProcessEnv, set: Record<string, string>): NodeJS.ProcessEnv {
  const keep = /^(HOME|USER|LOGNAME|SHELL|LANG|LANGUAGE|LC_[A-Z]+|TERM|TMPDIR|TZ|XDG_RUNTIME_DIR|ANTHROPIC_[A-Z_]+|CLAUDE_[A-Z_]+|(HTTPS?|NO|ALL)_PROXY|(https?|no|all)_proxy|NODE_EXTRA_CA_CERTS|SSL_CERT_(FILE|DIR))$/;
  const env: NodeJS.ProcessEnv = {};
  // An IDE's connection for this one window: a headless agent must not attach to the person's editor.
  const sessionBound = /^(CLAUDE_CODE_SSE_PORT|CLAUDE_CODE_ENTRYPOINT|CLAUDECODE)$/;
  for (const [k, v] of Object.entries(from)) if (keep.test(k) && !sessionBound.test(k) && v !== undefined) env[k] = v;
  return { ...env, ...set };
}

/** What ended a session that produced no usable result, from its result event (if any) and its stderr: the
 *  machinery's unless it is a failure the skill causes (below), with a usage limit read only from the error text,
 *  never from the model's own reply. */
export function sessionFailure(end: { is_error?: boolean; subtype?: string; result?: string; errors?: unknown; api_error_status?: unknown; terminal_reason?: unknown } | undefined, stderr: string, timedOut: boolean):
  { infra: boolean; limit: boolean; message: string } | undefined {
  // A session stopped for time counts against the skill, unless it was waiting out a usage limit.
  if (timedOut) return isLimitMessage(stderr) ? { infra: true, limit: true, message: `timed out at a usage limit: ${stderr.trim().slice(-300)}` } : undefined;
  if (end && !end.is_error) return undefined;
  // An error result may carry its message in `result` or in `errors`, depending on the Claude Code version. A usage
  // limit is read from the last error only: earlier ones may be errors Claude Code recovered from (a retried 429).
  const errors = Array.isArray(end?.errors) ? end.errors.map(String) : [];
  const text = `${errors.at(-1) ?? end?.result ?? ''}\n${stderr}`.trim();
  const limit = isLimitMessage(text);
  const status = end?.api_error_status;
  // The rule: a session error is the machinery's (the network, the API, Claude Code), listed apart and flagged by
  // --compare, unless it is one the skill causes. The one known is a response past the output limit, which Claude Code
  // also words as an "API Error"; add others here as they are met.
  // The skill's own failure, wherever Claude Code reports it: any error, the result or the reason.
  const all = [...errors, end?.result ?? '', stderr].join('\n');
  const own = end?.terminal_reason === 'max_output_tokens' || /exceeded the \d+ output token maximum/i.test(all);
  const infra = !own;
  const why = [end ? end.subtype ?? 'error' : 'no result', end?.terminal_reason, status ? `API ${status}` : undefined].filter(Boolean).join(', ');
  return { infra, limit, message: `${why}: ${text.slice(-300)}` };
}

/** `text` with the values of the environment's secrets blanked: any variable named like a key, token, password,
 *  header or proxy (a proxy address can hold a password), longest value first so one never leaves part of another,
 *  each also as JSON writes it and line by line. Only for what is saved: output is parsed before this. */
export function redact(text: string, env: NodeJS.ProcessEnv): string {
  const secret = /KEY|TOKEN|SECRET|PASSWORD|PASSWD|CREDENTIAL|AUTH|HEADER|COOKIE|PROXY|BASE_URL/i;
  const values: [string, string][] = [];
  for (const [k, v] of Object.entries(env)) {
    if (!v || !secret.test(k)) continue;
    for (const part of [v, JSON.stringify(v).slice(1, -1), ...v.split(/\r?\n/)]) {
      // A number (a token count, a port) is not a secret, and blanking it would change Claude Code's own records.
      if (part.trim().length >= 6 && !/^\d+$/.test(part.trim())) values.push([k, part]);
    }
  }
  let out = text;
  for (const [k, v] of values.sort((a, b) => b[1].length - a[1].length)) out = out.split(v).join(`[${k}]`);
  return out;
}

/** Run `tasks` (each with the case it belongs to) `size` at a time, in order, but never two of one case at once: a
 *  case's task waits for that case's last, so two agents drawing the same request never see each other's work. A task
 *  that throws still lets the next of its case start. */
export async function runApart<T>(tasks: { key: string; run: () => Promise<T> }[], size: number): Promise<T[]> {
  const last = new Map<string, Promise<unknown>>();
  const gated = tasks.map(t => async () => {
    const prev = last.get(t.key);
    let finish!: () => void;
    last.set(t.key, new Promise<void>(r => { finish = r; }));
    try { await prev; return await t.run(); } finally { finish(); }
  });
  const out: T[] = new Array(gated.length);
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(size, gated.length) }, async () => {
    while (next < gated.length) { const i = next++; out[i] = await gated[i](); }
  }));
  return out;
}

/** Every entry under `dir` that is neither a folder nor a plain file (a link, a pipe), at any depth, without following
 *  any. `dir` itself is read through: resolve it first when it may be a link. */
export function linksUnder(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    const st = lstatSync(p);
    if (st.isDirectory()) out.push(...linksUnder(p)); else if (!st.isFile()) out.push(p);
  }
  return out;
}

/** Copy the plugin at `src` (a link to it is followed) to `dest`, as plain files: refused, with the offending path,
 *  when the plugin holds a link, which would put whatever it points to in every agent's workspace. */
export function copyPlugin(src: string, dest: string): string {
  const real = realpathSync(src);
  const links = linksUnder(real);
  if (links.length) throw new Error(`the plugin holds a link or a file that is not plain (${links[0].slice(real.length + 1)}); the benchmark copies only plain files`);
  // Hooks and MCP servers run as the person, outside the sandbox: a plugin under test may not bring them.
  const manifest = join(real, '.claude-plugin', 'plugin.json');
  const hooksInManifest = existsSync(manifest) && /"(hooks|mcpServers|lspServers)"\s*:/.test(readFileSync(manifest, 'utf8'));
  const extra = ['hooks', '.mcp.json', '.lsp.json'].find(f => existsSync(join(real, f)))
    // A skill, agent or command may declare hooks in its front matter.
    ?? filesUnder(real).filter(f => f.endsWith('.md')).map(f => f.slice(real.length + 1)).find(f => /^---\n[\s\S]*?^hooks:/m.test(readFileSync(join(real, f), 'utf8').split(/\n---\n/)[0] + '\n'));
  if (extra || hooksInManifest) throw new Error(`the plugin brings ${extra ? (extra.endsWith('.md') ? `hooks in the front matter of ${extra}` : extra) : 'hooks or servers in its plugin.json'}, which would run outside the sandbox; the benchmark runs skills only`);
  cpSync(real, dest, { recursive: true });
  return real;
}

/** A hash of the files git lists under `paths` in `root` (tracked and untracked, ignored ones left out), by name and
 *  content; a file that cannot be read is hashed as a marker. Undefined when git cannot list them, which a caller
 *  must read as "unknown", never as "unchanged". */
export function treeState(root: string, paths: string[]): string | undefined {
  let out: string;
  try {
    out = execFileSync('git', ['ls-files', '-z', '-co', '--exclude-standard', '--', ...paths], { cwd: root, encoding: 'utf8', maxBuffer: 64 << 20, stdio: ['ignore', 'pipe', 'ignore'] });
  } catch { return undefined; }
  const h = createHash('sha256');
  for (const f of out.split('\0').filter(Boolean).sort()) {
    h.update(f);
    try { h.update(readFileSync(join(root, f))); } catch { h.update('\0unreadable'); }
  }
  return h.digest('hex');
}

/** Remove `dir` and everything in it, giving back write permission first if a plain remove fails (an agent may have
 *  made a folder read-only, a plugin may hold one). True when it is gone; never throws. */
export function removeTree(dir: string): boolean {
  try { rmSync(dir, { recursive: true, force: true }); return true; } catch { /* try again with permission */ }
  try { execFileSync('chmod', ['-R', 'u+rwX', dir], { stdio: 'ignore' }); } catch { /* some entries may not change */ }
  try { rmSync(dir, { recursive: true, force: true }); return true; } catch { return false; }
}

/** The plain files under `dir`, at any depth, without following links. */
function filesUnder(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    const st = lstatSync(p);
    if (st.isDirectory()) out.push(...filesUnder(p)); else if (st.isFile()) out.push(p);
  }
  return out;
}
