import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, existsSync, lstatSync, writeFileSync, chmodSync, mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  type CaseResult, agentEnv, compareMarkdown, contactSheet, extractJson, pairSheet, fastdrawCommands, fastdrawShim, isLimitMessage, marksProblem, npxShim, parseCase,
  copyPlugin, linksUnder, readerProblem, redact, removeTree, reviewProblem, runApart, treeState, sessionFailure, sharedRuns, parseCheck, readerScore, reportMarkdown, reviewPasses, summarize,
} from '../bench/lib.ts';

const CASE = `# Request flow

## Request

Draw the flow in docs/flow.md.

## Questions

1. Who calls the bank?
   Answer: tillpoint.
2. Where is the key kept?
   Answer: dedupe.
`;

test('bench: a case reads its title, request and questions with answers', () => {
  const c = parseCase('flow', CASE);
  assert.equal(c.title, 'Request flow');
  assert.equal(c.request, 'Draw the flow in docs/flow.md.');
  assert.deepEqual(c.questions, [
    { n: 1, text: 'Who calls the bank?', answer: 'tillpoint.' },
    { n: 2, text: 'Where is the key kept?', answer: 'dedupe.' },
  ]);
});

test('bench: a question without an answer line stops the case', () => {
  const broken = CASE.replace('   Answer: dedupe.\n', '');
  assert.throws(() => parseCase('flow', broken), /question 2 has no "Answer:" line/);
  // An answer wrapped onto a second line would be cut short without a word.
  const wrapped = CASE.replace('   Answer: tillpoint.', '   Answer: tillpoint, which then\n   calls Adyen.');
  assert.throws(() => parseCase('flow', wrapped), /line \d+ of the questions is neither/);
  assert.throws(() => parseCase('flow', CASE.replace('## Request', '## Ask')), /needs a "## Request" section/);
  assert.throws(() => parseCase('flow', CASE.replace('# Request flow', '')), /needs a "# Title" line/);
});

test('bench: every case in bench/cases parses, with its material present', () => {
  const dir = join(import.meta.dirname, '..', 'bench', 'cases');
  // A folder with a case.md is a case; anything else (a README, a .DS_Store) is not.
  const ids = readdirSync(dir).filter(id => existsSync(join(dir, id, 'case.md')));
  assert.ok(ids.length >= 10);
  for (const id of ids) {
    const c = parseCase(id, readFileSync(join(dir, id, 'case.md'), 'utf8'));
    assert.ok(c.questions.length >= 3, `${id} has too few questions`);
    // A request that names a file must ship it, or the agent draws from nothing.
    for (const m of c.request.matchAll(/(?:^|\s)((?:[\w.-]+\/)+[\w.-]*\w)/g)) {
      assert.ok(existsSync(join(dir, id, 'files', m[1])), `${id} names ${m[1]}, which is not in its files/`);
    }
  }
});

test('bench: JSON comes out of a fenced block, the last one that parses, or bare text', () => {
  assert.deepEqual(extractJson('Here:\n```json\n{"a": 1}\n```\nand\n```json\n{"a": 2}\n```'), { a: 2 });
  assert.deepEqual(extractJson('```json\n{"a": 1}\n```\n```\nnot json\n```'), { a: 1 });
  assert.deepEqual(extractJson('I think {"answers": [{"n": 1, "answer": "x"}]}'), { answers: [{ n: 1, answer: 'x' }] });
  assert.deepEqual(extractJson('{"a": {"b": 1}}'), { a: { b: 1 } });
  assert.throws(() => extractJson('no json here'), /no JSON object/);
});

test('bench: check counts come from the summary line; output without one counts as an error', () => {
  assert.deepEqual(parseCheck('x.fdraw:3  warning  ...\n\n0 error(s), 2 warning(s), 1 hint(s)\n'), { errors: 0, warnings: 2, hints: 1 });
  assert.deepEqual(parseCheck('ok: no problems found\n'), { errors: 0, warnings: 0, hints: 0 });
  assert.deepEqual(parseCheck('TypeError: boom'), { errors: 1, warnings: 0, hints: 0 });
});

const scored = (over: Partial<CaseResult> = {}): CaseResult => ({
  id: 'flow', run: 1, files: ['docs__diagrams__flow.fdraw'], check: { errors: 0, warnings: 0, hints: 0 },
  answers: [{ n: 1, answer: 'tillpoint' }, { n: 2, answer: 'redis' }],
  marks: [{ n: 1, verdict: 'correct' }, { n: 2, verdict: 'partial' }],
  review: {
    summary: 'A checkout flow.', fix: 'Label the arrows.',
    criteria: {
      claim: { pass: true, critique: 'ok' }, mechanism: { pass: false, critique: 'unlabelled' },
      focus: { pass: true, critique: 'ok' }, economy: { pass: true, critique: 'ok' },
    },
  },
  agent: { seconds: 120, costUsd: 1.5, turns: 20, usedSkill: true },
  ...over,
});

test('bench: a partial answer counts half; a failed case scores zero and still counts in the totals', () => {
  const cases = new Map([['flow', parseCase('flow', CASE)]]);
  assert.equal(readerScore(scored(), 2), 0.75);
  assert.equal(reviewPasses(scored()), 3);
  const failed = scored({ failed: 'the agent wrote no .fdraw file', marks: undefined, review: undefined, files: [] });
  const s = summarize([scored(), failed], cases);
  assert.equal(s.cases, 2);
  assert.equal(s.scored, 1);
  assert.equal(s.reader, 0.375);
  assert.equal(s.review, 1.5);
  assert.equal(s.clean, 0.5);
  assert.equal(s.perCriterion.mechanism, 0);
  assert.equal(s.perCriterion.claim, 0.5);
  assert.equal(s.costUsd, 3);
});

test('bench: the report, contact sheet and comparison carry the scores', () => {
  const cases = new Map([['flow', parseCase('flow', CASE)]]);
  const md = reportMarkdown('base', [scored()], cases);
  assert.match(md, /Reader: questions answered from the picture \| 75% \|/);
  assert.match(md, /\*\*mechanism\*\* FAIL: unlabelled/);
  assert.match(md, /partial · Where is the key kept\? — read: "redis"; expected: "dedupe."/);
  const html = contactSheet('base', [scored()], cases);
  assert.match(html, /<img src="flow\/1\/docs__diagrams__flow.png"/);
  assert.match(html, /data-key="flow#1"/);
  // Each of the reviewer's verdicts is shown with its critique, to agree or disagree with.
  assert.match(html, /<b>mechanism<\/b> .*the reviewer says <span class="fail">fail<\/span>\. unlabelled/);
  assert.equal(html.match(/name="flow#1:\w+" value="disagree"/g)?.length, 4);
  const s = summarize([scored()], cases);
  const cmp = compareMarkdown({ label: 'a', summary: s }, { label: 'b', summary: { ...s, reader: 1 } });
  assert.match(cmp, /\| Reader \| 75% \| 100% \| \+25% \|/);
});

test('bench: the npx shim sends fastdraw, at any version, to the checkout CLI and everything else to npx', () => {
  const dir = mkdtempSync(join(tmpdir(), 'npxshim-'));
  try {
    const shim = join(dir, 'npx');
    writeFileSync(shim, npxShim('echo LOCAL', '/bin/echo'));
    chmodSync(shim, 0o755);
    const run = (...args: string[]) => execFileSync(shim, args, { encoding: 'utf8' }).trim();
    assert.equal(run('-y', 'fastdraw', 'check', 'a b.fdraw'), 'LOCAL check a b.fdraw');
    assert.equal(run('-y', 'fastdraw@latest', 'guide'), 'LOCAL guide');
    assert.equal(run('fastdraw', 'render', 'x.fdraw'), 'LOCAL render x.fdraw');
    assert.equal(run('-y', 'prettier', 'x'), '-y prettier x');
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('bench: a judge reply of the wrong shape is caught before it is scored', () => {
  assert.equal(readerProblem({ answers: [{ n: 1, answer: 'a' }, { n: 2, answer: 'b' }] }, 2), undefined);
  assert.match(readerProblem({ answers: [{ n: 1, answer: 'a' }] }, 2)!, /no answer to question 2/);
  assert.match(readerProblem({ answer: [] }, 2)!, /no "answers" list/);
  assert.equal(marksProblem({ marks: [{ n: 1, verdict: 'correct' }, { n: 2, verdict: 'wrong' }] }, 2), undefined);
  assert.match(marksProblem({ marks: [{ n: 1, verdict: 'Correct' }, { n: 2, verdict: 'wrong' }] }, 2)!, /not \{n, verdict/);
  assert.match(marksProblem({ marks: [{ n: 1, verdict: 'correct' }, { n: 1, verdict: 'wrong' }] }, 2)!, /marked twice/);
  assert.match(marksProblem({ marks: [{ n: 1, verdict: 'correct' }, { n: 2, verdict: 'wrong' }, { n: 3, verdict: 'wrong' }] }, 2)!, /does not have/);
  const crit = { pass: true, critique: 'ok' };
  const review = { summary: 's', fix: 'f', criteria: { claim: crit, mechanism: crit, focus: crit, economy: crit } };
  assert.equal(reviewProblem(review), undefined);
  assert.match(reviewProblem({ ...review, criteria: { ...review.criteria, focus: { pass: 'false', critique: 'x' } } })!, /focus/);
  assert.match(reviewProblem({ summary: 's', fix: 'f' })!, /no "criteria" object/);
  // The summary, critiques and fix are for people; a reply without them still scores.
  assert.equal(reviewProblem({ criteria: { claim: { pass: true }, mechanism: { pass: false }, focus: { pass: true }, economy: { pass: true } } }), undefined);
});

test('bench: scores count one mark per question, never above 100%, and only a true pass', () => {
  const r = scored({ marks: [{ n: 1, verdict: 'correct' }, { n: 1, verdict: 'correct' }, { n: 2, verdict: 'correct' }, { n: 7, verdict: 'correct' }] });
  assert.equal(readerScore(r, 2), 1);
  // The case's question count when it ran wins over today's: editing a case does not rescore an old run.
  assert.equal(readerScore({ ...r, questions: 4 }, 2), 0.5);
  const odd = scored();
  (odd.review!.criteria.claim as { pass: unknown }).pass = 'false';
  assert.equal(reviewPasses(odd), 2);
});

test('bench: a machinery failure is left out of the totals and counted apart', () => {
  const cases = new Map([['flow', parseCase('flow', CASE)]]);
  const infra = scored({ failed: 'the agent hit a usage limit', infra: true, marks: undefined, review: undefined, files: [] });
  const s = summarize([scored(), infra], cases);
  assert.equal(s.cases, 2);
  assert.equal(s.infra, 1);
  assert.equal(s.reader, 0.75);
  assert.match(reportMarkdown('x', [scored(), infra], cases), /1 not counted: the machinery failed/);
  assert.ok(isLimitMessage("You've hit your usage limit · resets 7pm"));
  assert.ok(!isLimitMessage('wrote docs/diagrams/flow.fdraw'));
});

test('bench: the commands that run fastdraw are found however they are written', () => {
  assert.deepEqual(fastdrawCommands([
    'fastdraw check a.fdraw', 'cd docs && npx -y fastdraw@latest render a.fdraw', '(fastdraw guide 2>/dev/null || npx -y fastdraw guide)',
    'ls plugin/skills/fastdraw', 'cat docs/fastdraw.md', 'mkdir -p docs/diagrams', 'which fastdraw', 'grep -n fastdraw SKILL.md',
    'for f in docs/diagrams/*.fdraw; do fastdraw check "$f"; done', 'if fastdraw check x.fdraw; then echo ok; fi',
    'timeout 120 fastdraw render x.fdraw', 'NO_COLOR=1 fastdraw check x.fdraw', 'echo `fastdraw sizes`', 'v=$(fastdraw --version)',
  ]), ['fastdraw check a.fdraw', 'cd docs && npx -y fastdraw@latest render a.fdraw', '(fastdraw guide 2>/dev/null || npx -y fastdraw guide)',
    'for f in docs/diagrams/*.fdraw; do fastdraw check "$f"; done', 'if fastdraw check x.fdraw; then echo ok; fi',
    'timeout 120 fastdraw render x.fdraw', 'NO_COLOR=1 fastdraw check x.fdraw', 'echo `fastdraw sizes`', 'v=$(fastdraw --version)']);
});

test('bench: the fastdraw shim logs each call and refuses setup and open', () => {
  const dir = mkdtempSync(join(tmpdir(), 'fdshim-'));
  try {
    const shim = join(dir, 'fastdraw');
    const log = join(dir, 'calls');
    writeFileSync(shim, fastdrawShim('echo RAN', log));
    chmodSync(shim, 0o755);
    assert.equal(execFileSync(shim, ['check', 'a b.fdraw'], { encoding: 'utf8' }).trim(), 'RAN check a b.fdraw');
    assert.throws(() => execFileSync(shim, ['setup', 'claude', '--global'], { stdio: 'pipe' }));
    assert.equal(readFileSync(log, 'utf8'), 'check a b.fdraw\nsetup claude --global\n');
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('bench: questions are numbered 1, 2, 3 in order', () => {
  assert.throws(() => parseCase('flow', CASE.replace('2. Where is the key kept?', '3. Where is the key kept?')), /question 3 should be numbered 2/);
});

test("bench: the agent's environment keeps what a shell and Claude Code need, and no tokens", () => {
  const env = agentEnv({ HOME: '/h', PATH: '/bin', LANG: 'en_US.UTF-8', GH_TOKEN: 'x', NPM_TOKEN: 'y', CLOUDFLARE_API_TOKEN: 'z', ANTHROPIC_API_KEY: 'k', CLAUDE_CONFIG_DIR: '/c' }, { PATH: '/shim:/bin' });
  assert.deepEqual(env, { HOME: '/h', PATH: '/shim:/bin', LANG: 'en_US.UTF-8', ANTHROPIC_API_KEY: 'k', CLAUDE_CONFIG_DIR: '/c' });
  // An IDE's connection for one window does not pass to a headless agent.
  assert.equal(agentEnv({ CLAUDE_CODE_SSE_PORT: '41234', CLAUDECODE: '1' }, {}).CLAUDE_CODE_SSE_PORT, undefined);
});

test("bench: a session's failure is the machinery's unless the skill caused it, and never read from the model's words", () => {
  assert.equal(sessionFailure({ is_error: false, result: 'the edge is labelled "retry limit reached"' }, '', false), undefined);
  assert.equal(sessionFailure(undefined, 'killed', false)?.infra, true);
  assert.equal(sessionFailure({ is_error: true, subtype: 'error', result: "You've hit your usage limit" }, '', false)?.limit, true);
  assert.equal(sessionFailure({ is_error: true, subtype: 'error', result: 'Overloaded', api_error_status: 529 }, '', false)?.infra, true);
  // A connection that dropped mid-reply, with no HTTP status, is the machinery's.
  assert.equal(sessionFailure({ is_error: true, subtype: 'error_during_execution', result: 'API Error: terminated', api_error_status: null }, '', false)?.infra, true);
  // A response past the output limit is the skill's doing, though Claude Code calls it an API error.
  const own = sessionFailure({ is_error: true, subtype: 'error_during_execution', result: "API Error: Claude's response exceeded the 32000 output token maximum.", api_error_status: null }, '', false);
  assert.equal(own?.infra, false);
  assert.match(own!.message, /^error_during_execution: API Error/);
  assert.equal(sessionFailure({ is_error: true, subtype: 'error_during_execution', result: '', terminal_reason: 'max_output_tokens' }, '', false)?.infra, false);
  // The message may come in `errors` instead of `result`; the variable's name in stderr is not the failure itself.
  assert.equal(sessionFailure({ is_error: true, subtype: 'error_during_execution', errors: ["Claude's response exceeded the 32000 output token maximum"] }, '', false)?.infra, false);
  assert.equal(sessionFailure({ is_error: true, subtype: 'error_during_execution', errors: ['boom'] }, 'CLAUDE_CODE_MAX_OUTPUT_TOKENS is set', false)?.infra, true);
  // Only the last error decides: an earlier one Claude Code recovered from does not.
  const two = sessionFailure({ is_error: true, subtype: 'error_during_execution', errors: ['429: exceeded the rate limit, retrying', "Claude's response exceeded the 32000 output token maximum"] }, '', false);
  assert.equal(two?.infra, false);
  assert.equal(two?.limit, false);
  // The overflow counts against the skill wherever it stands among the errors.
  assert.equal(sessionFailure({ is_error: true, subtype: 'error_during_execution', errors: ["Claude's response exceeded the 32000 output token maximum", 'boom'] }, '', false)?.infra, false);
  assert.equal(sessionFailure(undefined, '', true), undefined);
  assert.equal(sessionFailure(undefined, "You've hit your usage limit", true)?.limit, true);
});

test('bench: two runs compare over the case runs both have', () => {
  const a = [scored(), scored({ id: 'other' })], b = [scored(), scored({ run: 2 })];
  const s = sharedRuns(a, b);
  assert.equal(s.a.length, 1);
  assert.equal(s.b.length, 1);
  assert.deepEqual(s.onlyA, ['other#1']);
  assert.deepEqual(s.onlyB, ['flow#2']);
  // A case the machinery failed in either run leaves both totals.
  const m = sharedRuns([scored(), scored({ id: 'x' })], [scored({ infra: true, failed: 'limit' }), scored({ id: 'x' })]);
  assert.deepEqual(m.a.map(r => r.id), ['x']);
  assert.deepEqual(m.b.map(r => r.id), ['x']);
  assert.deepEqual(m.machinery, ['flow#1']);
});

test('bench: the environment\'s secrets are blanked out of saved output, and nothing else', () => {
  const env = {
    ANTHROPIC_API_KEY: 'sk-ant-123456789', ANTHROPIC_CUSTOM_HEADERS: 'X-Auth: abc123', HTTPS_PROXY: 'http://me:pw@proxy:3128',
    HOME: '/home/someone', PATH: '/usr/bin',
  };
  assert.equal(redact('k=sk-ant-123456789 h=X-Auth: abc123 p=http://me:pw@proxy:3128 home=/home/someone path=/usr/bin', env),
    'k=[ANTHROPIC_API_KEY] h=[ANTHROPIC_CUSTOM_HEADERS] p=[HTTPS_PROXY] home=/home/someone path=/usr/bin');
  // Not a port or a number that also appears in Claude Code's own output; a two-line header as JSON writes it; the
  // longer of two overlapping values first, so no part of the proxy's password is left.
  assert.equal(redact('"maxOutputTokens":128000', { CLAUDE_CODE_MAX_OUTPUT_TOKENS: '128000' }), '"maxOutputTokens":128000');
  const more = { CLAUDE_CODE_SSE_PORT: '41234', ANTHROPIC_CUSTOM_HEADERS: 'X-A: secret-one\nX-B: secret-two', no_proxy: 'localhost', HTTPS_PROXY: 'http://u:pw@localhost:3128' };
  assert.equal(redact('{"port":41234,"h":"X-A: secret-one\\nX-B: secret-two"} http://u:pw@localhost:3128', more),
    '{"port":41234,"h":"[ANTHROPIC_CUSTOM_HEADERS]"} [HTTPS_PROXY]');
});

test('bench: the side-by-side page pairs the runs by case and names neither run', () => {
  const cases = new Map([['flow', parseCase('flow', CASE)]]);
  const a = { label: 'before', results: [scored(), scored({ id: 'gone', infra: true, failed: 'limit' })] };
  const b = { label: 'after', results: [scored(), scored({ id: 'gone' }), scored({ id: 'only-after' })] };
  const { html, images } = pairSheet(a, b, cases);
  // Only cases both runs scored; each run's picture is copied under a name that says only the side.
  assert.equal(html.match(/<section /g)?.length, 1);
  assert.deepEqual(images.map(i => i.to).sort(), ['img/flow-1-left.png', 'img/flow-1-right.png']);
  assert.deepEqual(images.map(i => i.from).sort(), ['after/flow/1/docs__diagrams__flow.png', 'before/flow/1/docs__diagrams__flow.png']);
  const sides = html.match(/data-left="(\w+)" data-right="(\w+)"/)!;
  assert.deepEqual(new Set([sides[1], sides[2]]), new Set(['before', 'after']));
  assert.doesNotMatch(html.replace(/data-(left|right)="\w+"|\["before","after"\]/g, ''), /before|after/);
  // The same page every time it is built.
  assert.equal(pairSheet(a, b, cases).html, html);
  // A picture that is missing (a diagram that did not render) is said, not copied.
  const missing = pairSheet(a, b, cases, f => !f.startsWith('after/'));
  assert.equal(missing.images.length, 1);
  assert.match(missing.html, /did not render/);
});

test('bench: two runs of one case never overlap, and a failed one lets the next start', async () => {
  const running = new Set<string>();
  let overlap = false;
  const order: string[] = [];
  const task = (key: string, n: number, fail = false) => ({ key, run: async () => {
    if (running.has(key)) overlap = true;
    running.add(key);
    await new Promise(r => setTimeout(r, 5));
    running.delete(key);
    order.push(`${key}${n}`);
    if (fail) throw new Error('x');
    return `${key}${n}`;
  } });
  const out = await runApart([task('a', 1), task('b', 1), task('a', 2), task('b', 2), task('a', 3)], 5);
  assert.equal(overlap, false);
  assert.deepEqual(out, ['a1', 'b1', 'a2', 'b2', 'a3']);
  assert.ok(order.indexOf('a1') < order.indexOf('a2') && order.indexOf('a2') < order.indexOf('a3'));
  order.length = 0;
  await assert.rejects(runApart([task('a', 1, true), task('a', 2)], 2));
  await new Promise(r => setTimeout(r, 20));
  assert.deepEqual(order, ['a1', 'a2']);
});

test('bench: links anywhere under a folder are found, without following them', () => {
  const dir = mkdtempSync(join(tmpdir(), 'links-'));
  mkdirSync(join(dir, 'skills', 'deep'), { recursive: true });
  writeFileSync(join(dir, 'skills', 'SKILL.md'), 'x');
  assert.deepEqual(linksUnder(dir), []);
  symlinkSync('/etc', join(dir, 'skills', 'deep', 'x'));
  assert.deepEqual(linksUnder(dir), [join(dir, 'skills', 'deep', 'x')]);
  // A folder reached through a link is read as the folder it points to, and its own links are still found.
  const outer = mkdtempSync(join(tmpdir(), 'links-'));
  symlinkSync(dir, join(outer, 'plugin'));
  assert.deepEqual(linksUnder(realpathSync(join(outer, 'plugin'))), [join(realpathSync(dir), 'skills', 'deep', 'x')]);
  rmSync(dir, { recursive: true }); rmSync(outer, { recursive: true });
});

test("bench: the plugin is copied as plain files, through a link to it, and one holding a link is refused", () => {
  const dir = mkdtempSync(join(tmpdir(), 'plugin-'));
  mkdirSync(join(dir, 'real', 'skills'), { recursive: true });
  writeFileSync(join(dir, 'real', 'skills', 'SKILL.md'), 'v1');
  symlinkSync(join(dir, 'real'), join(dir, 'current'));
  assert.equal(copyPlugin(join(dir, 'current'), join(dir, 'copy')), realpathSync(join(dir, 'real')));
  // The copy is a folder of its own: an edit to the plugin after the copy does not reach it.
  assert.equal(lstatSync(join(dir, 'copy')).isDirectory(), true);
  writeFileSync(join(dir, 'real', 'skills', 'SKILL.md'), 'v2');
  assert.equal(readFileSync(join(dir, 'copy', 'skills', 'SKILL.md'), 'utf8'), 'v1');
  symlinkSync('/etc', join(dir, 'real', 'skills', 'x'));
  assert.throws(() => copyPlugin(join(dir, 'current'), join(dir, 'copy2')), /holds a link .*skills\/x/);
  rmSync(join(dir, 'real', 'skills', 'x'));
  // Hooks would run outside the sandbox.
  mkdirSync(join(dir, 'real', 'hooks'));
  assert.throws(() => copyPlugin(join(dir, 'current'), join(dir, 'copy3')), /brings hooks/);
  rmSync(join(dir, 'real', 'hooks'), { recursive: true });
  // So would hooks declared in a skill's front matter.
  writeFileSync(join(dir, 'real', 'skills', 'SKILL.md'), '---\nname: x\nhooks:\n  PostToolUse: []\n---\nbody\n');
  assert.throws(() => copyPlugin(join(dir, 'current'), join(dir, 'copy4')), /hooks in the front matter of skills\/SKILL.md/);
  writeFileSync(join(dir, 'real', 'skills', 'SKILL.md'), '---\nname: x\n---\nhooks: in the body is fine\n');
  copyPlugin(join(dir, 'current'), join(dir, 'copy5'));
  rmSync(dir, { recursive: true });
});

test('bench: the change check hashes every listed file by content, and is unknown outside git', () => {
  const dir = mkdtempSync(join(tmpdir(), 'tree-'));
  // Git must not find a repository above the temporary folder, wherever that is.
  const ceiling = process.env.GIT_CEILING_DIRECTORIES;
  process.env.GIT_CEILING_DIRECTORIES = tmpdir();
  try { assert.equal(treeState(dir, ['.']), undefined); }
  finally { if (ceiling === undefined) delete process.env.GIT_CEILING_DIRECTORIES; else process.env.GIT_CEILING_DIRECTORIES = ceiling; }
  execFileSync('git', ['init', '-q', '--template='], { cwd: dir });
  writeFileSync(join(dir, 'café.md'), 'one');
  const before = treeState(dir, ['.']);
  assert.equal(typeof before, 'string');
  writeFileSync(join(dir, 'café.md'), 'two');
  assert.notEqual(treeState(dir, ['.']), before);
  rmSync(dir, { recursive: true });
});

test('bench: a read-only folder is removed all the same', () => {
  const dir = mkdtempSync(join(tmpdir(), 'ro-'));
  mkdirSync(join(dir, 'docs', 'diagrams'), { recursive: true });
  writeFileSync(join(dir, 'docs', 'diagrams', 'a.fdraw'), 'x');
  chmodSync(join(dir, 'docs', 'diagrams'), 0o555);
  assert.equal(removeTree(dir), true);
  assert.equal(existsSync(dir), false);
});
