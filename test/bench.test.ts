import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, existsSync, writeFileSync, chmodSync, mkdtempSync, rmSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  type CaseResult, compareMarkdown, contactSheet, extractJson, npxShim, parseCase, parseCheck, readerScore, reportMarkdown, reviewPasses, summarize,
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
  assert.throws(() => parseCase('flow', broken), /1 question\(s\) have no "Answer:" line/);
  assert.throws(() => parseCase('flow', CASE.replace('## Request', '## Ask')), /needs a "## Request" section/);
  assert.throws(() => parseCase('flow', CASE.replace('# Request flow', '')), /needs a "# Title" line/);
});

test('bench: every case in bench/cases parses, with its material present', () => {
  const dir = join(import.meta.dirname, '..', 'bench', 'cases');
  const ids = readdirSync(dir);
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
