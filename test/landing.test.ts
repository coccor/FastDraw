// The landing page shows what `fastdraw check` prints for its checkout diagram, before and after a fix.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';

const root = new URL('..', import.meta.url).pathname;
const check = (text: string): string => {
  const dir = mkdtempSync(join(tmpdir(), 'fastdraw-landing-'));
  try {
    writeFileSync(join(dir, 'checkout.fdraw'), text);
    const r = spawnSync(process.execPath, ['--experimental-strip-types', '--disable-warning=ExperimentalWarning', join(root, 'src/cli.ts'), 'check', join(dir, 'checkout.fdraw')], { encoding: 'utf8' });
    return r.stdout + r.stderr;
  } finally { rmSync(dir, { recursive: true, force: true }); }
};

test('the checker lines on the landing page are what the checker prints', () => {
  const page = readFileSync(join(root, 'editor/src/landing/Landing.tsx'), 'utf8');
  const good = readFileSync(join(root, 'editor/src/landing/checkout.fdraw'), 'utf8');
  const bad = good.replace('at 768,256 icon=cache', 'at 640,300 icon=cache');
  assert.notEqual(bad, good);
  const shown = /className="bad">\{'([^']+)'\}/.exec(page)?.[1], ok = /className="ok">([^<]+)</.exec(page)?.[1];
  assert.ok(shown && ok);
  assert.equal(check(bad).split('\n')[0], shown);
  assert.equal(check(good).trim(), ok);
});
