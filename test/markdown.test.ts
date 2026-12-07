import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { defaultLook } from '../src/look.ts';
import { splitRuns, plainText, needsRuns } from '../src/runs.ts';
import { buildScene, wrapLines } from '../src/scene.ts';
import { renderSvg } from '../src/render.ts';
import { check } from '../src/check.ts';

const look = defaultLook();
// each run as its text, with the properties Markdown sets
const runs = (t: string) => splitRuns(look, t).map((r) => [r.t, ...['weight', 'italic', 'font', 'color'].filter((k) => r.p?.[k] !== undefined).map((k) => `${k}=${r.p![k]}`)].join(' '));

test('Markdown: **bold**, *italic*, ***both*** and `code` are runs', () => {
  assert.deepEqual(runs('The **Web app** sends'), ['The ', 'Web app weight=600', ' sends']);
  assert.deepEqual(runs('an *italic* word'), ['an ', 'italic italic=1', ' word']);
  assert.deepEqual(runs('***both*** here'), ['both weight=600 italic=1', ' here']);
  assert.deepEqual(runs('call `charge_card()` now'), ['call ', 'charge_card() font=mono', ' now']);
  assert.deepEqual(runs('*really.*'), ['really. italic=1']);
  // the words in a code span are drawn as written, stars and all
  assert.deepEqual(runs('`a *b* c`'), ['a *b* c font=mono']);
  assert.equal(plainText(look, 'The **Web app** sends `x` *now*'), 'The Web app sends x now');
});

test('Markdown: stars that are not around words stay as written', () => {
  for (const t of ['Ships **(beta)**, then *(async)*.', 'Ships *.log and app-[0-9]*.log to S3', '^.*[0-9]*$', '(a)*(b) + (c)*(d)', 'SELECT COUNT(*) FROM orders WHERE COUNT(*) > 1', '^/api/.*/orders/.*$', 'src/*.ts (*.d.ts excluded)', '0..* and 1..*', 'src/*.ts, lib/*.js', '*.ts and *.js', 'a * b * c', '2*3*4', 'def f(*args, **kwargs)', '*/5 * * * *', 'order.* topics', 'src/**/*.ts', 'user_id', '**unclosed bold', '`` and ****', 'one ` tick']) {
    assert.deepEqual(splitRuns(look, t), [{ t }], t);
    assert.equal(needsRuns(look, t), false, t);
  }
  // a closing mark pairs with the nearest opening one, so a mark that never closes does not take a later span's
  assert.deepEqual(runs('Ships **(beta)**, then **GA** in May'), ['Ships **(beta)**, then ', 'GA weight=600', ' in May']);
  assert.deepEqual(runs('Uploads *.csv to S3, then *archives* them'), ['Uploads *.csv to S3, then ', 'archives italic=1', ' them']);
  assert.deepEqual(runs('handler(**kwargs) is **deprecated**'), ['handler(**kwargs) is ', 'deprecated weight=600']);
  // code comes first: stars inside it are drawn as written, and a lone backtick leaves the stars alone
  assert.deepEqual(runs('`a *b* c` and *d*'), ['a *b* c font=mono', ' and ', 'd italic=1']);
  assert.deepEqual(runs('a ` b *c*'), ['a ` b ', 'c italic=1']);
  // inside code a backslash is a backslash, so code may end in one; a star beside code sees the backtick
  assert.deepEqual(runs('Install to `C:\\Apps\\` and `\\*`'), ['Install to ', 'C:\\Apps\\ font=mono', ' and ', '\\* font=mono']);
  assert.deepEqual(runs('Use *.txt (*`.log`)'), ['Use *.txt (*', '.log font=mono', ')']);
});

test('Markdown: a backslash keeps a star or backtick as written', () => {
  // the text as the file gives it, once the string's own escapes are read: "\\*not\\*" in the file
  assert.deepEqual(splitRuns(look, '\\*not italic\\* and \\`not code\\`'), [{ t: '*not italic* and `not code`', esc: true }]);
  assert.equal(needsRuns(look, '\\*x\\*'), true);
  // the backslash is dropped wherever it is, inside a span too, and two keep one (a Windows path)
  assert.deepEqual(splitRuns(look, '*Files named \\*draft\\* are skipped.*'), [{ t: 'Files named *draft* are skipped.', p: { italic: '1' } }]);
  assert.deepEqual(splitRuns(look, 'C:\\logs\\*.log and *notes*'), [{ t: 'C:\\logs*.log and ', esc: true }, { t: 'notes', p: { italic: '1' } }]);
  assert.deepEqual(splitRuns(look, 'C:\\logs\\\\*.log'), [{ t: 'C:\\logs\\*.log', esc: true }]);
  const svg = renderSvg(buildScene('text "a \\\\*b\\\\* c" at 40,40', null));
  assert.match(svg, />a \*b\* c</);
});

test('Markdown: marks work inside braces, never across them, and braces keep working', () => {
  assert.deepEqual(runs('{muted: a *quiet* aside} after'), ['a  weight=400 color=muted', 'quiet weight=400 italic=1 color=muted', ' aside weight=400 color=muted', ' after']);
  // a brace that is no run stays as written, and a mark does not pair across it
  assert.deepEqual(runs('a {x: **y} b**'), ['a {x: **y} b**']);
  assert.deepEqual(runs('**a {muted: b} c**'), ['**a ', 'b weight=400 color=muted', ' c**']);
  // the doubled brace still writes a run's shape, joined to the words before it as it always was
  assert.deepEqual(splitRuns(look, 'see {{bold: x} and **y**'), [{ t: 'see {bold: x}', esc: true }, { t: ' and ' }, { t: 'y', p: { weight: '600' } }]);
  // a chip's words are drawn as written
  assert.deepEqual(runs('{badge: *9*}'), ['*9* weight=600 font=mono color=ink']);
});

test('Markdown: a wrapped line may break inside a span; the span closes and opens again', () => {
  const m = (s: string) => s.length * 6;
  assert.deepEqual(wrapLines('A payment that *fails is retried three times* and **the order is cancelled** for `good and all`.', 120, m),
    ['A payment that', '*fails is retried*', '*three times* and', '**the order is**', '**cancelled** for', '`good and all`.']);
  // a closing star after a slash closes nothing (lib/*), so a span does not break after a slash
  assert.deepEqual(wrapLines('*see src/ for details*', 60, m), ['*see*', '*src/ for*', '*details*']);
  // nor after a space (two spaces make an empty word), before a space, or next to a star or a backslash
  for (const [t, w] of [['*one  two three four*', 30], ['**src/* is excluded here**', 60], ['*Paid first.  Shipped later.*', 80], ['`a \\ b c d`', 24], ['*one\t two three four*', 30], ['Run `make ` then `test` before pushing', 40], ['Run ` make` then `test` before', 40]] as const) {
    const lines = wrapLines(t, w, m);
    for (const l of lines) assert.ok(splitRuns(look, l).every((r) => r.p || !/[*`]/.test(r.t)), `${t} -> ${JSON.stringify(lines)}`);
  }
  // an escape means the same on every line, so a line may break anywhere around one and no backslash is drawn
  for (const t of ['Write \\*not italic\\* to keep stars', '*Drafts named \\*(old)\\* are skipped on every nightly run*'])
    for (let w = 30; w <= 240; w += 6) {
      const lines = wrapLines(t, w, m);
      const italic = t.startsWith('*');
      for (const l of lines) assert.ok(splitRuns(look, l).every((r) => !r.t.includes('\\') && (!italic || r.p?.italic === '1')), `${t} at ${w} -> ${JSON.stringify(lines)}`);
    }
  // a lone escaped star glues nothing: the line still wraps between *nix and the path
  const nix = wrapLines('Runs on *nix hosts and writes logs to C:\\logs\\*.log on Windows', 160, m);
  assert.ok(nix.every((l) => m(l) <= 160), JSON.stringify(nix));
  // each wrapped line draws its words in the span's style, with no stars left over
  const svg = renderSvg(buildScene('text "A *slanted sentence that wraps over several lines of the box*" at 40,40 width=120', null));
  assert.doesNotMatch(svg, /\*/);
  assert.ok((svg.match(/font-style="italic"/g) ?? []).length >= 3);
});

test('Markdown is drawn in boxes, second lines, card rows and table cells', () => {
  const svg = renderSvg(buildScene([
    'a: node "**Orders** API" at 40,40 200x72 sub="`POST /orders`"',
    'b: node "Card" at 280,40 240xauto',
    '  | "A row with *italic* words"',
    't: table "Users" at 560,40 200x80',
    '  | id "`uuid`"',
  ].join('\n'), null));
  assert.match(svg, /<tspan [^>]*font-weight="600"[^>]*>Orders<\/tspan>/);
  assert.match(svg, /<tspan font-family="'Geist Mono'[^>]*>POST \/orders<\/tspan>/);
  assert.match(svg, /<tspan [^>]*font-style="italic"[^>]*>italic<\/tspan>/);
  assert.match(svg, /<tspan font-family="'Geist Mono'[^>]*>uuid<\/tspan>/);
  assert.doesNotMatch(svg, /\*\*|`/);
});

test('check: a ** that never closes is a hint; written with a backslash, it is not', () => {
  const hints = (src: string) => check(buildScene(src, null)).filter((i) => /opens bold/.test(i.msg)).map((i) => i.msg);
  assert.match(hints('t: text "The **Web app sends" at 40,40')[0]!, /"\*\*" in t opens bold that no "\*\*" closes, so the stars are drawn as written \("\*\*Web app sends"\)/);
  // stars between punctuation cannot open: no hint, after code too
  assert.deepEqual(hints('t: text "(a+b)**(n-1) and x[**[k]]" at 40,40'), []);
  assert.deepEqual(hints('t: text "`x`**(n-1)" at 40,40'), []);
  // inside code a backslash is a backslash: the code after it pairs as the renderer pairs it
  assert.deepEqual(hints('t: text "Copy to `C:\\\\Apps\\\\` and pass `**kwargs`" at 40,40'), []);
  assert.equal(hints('t: text "Set `C:\\\\Apps\\\\` as the **root of `D:`" at 40,40').length, 1);
  // bold around code is drawn as written
  const near = (src: string) => check(buildScene(src, null)).filter((i) => /next to code/.test(i.msg)).map((i) => i.msg);
  assert.match(near('a: node "**`OrderService`**" at 40,40 200x60')[0]!, /"\*\*" next to code or braces in a is drawn as written/);
  assert.equal(near('t: text "Calls **`send`** twice" at 40,40').length, 1);
  assert.deepEqual(near('t: text "**Orders** publishes `order.placed`" at 40,40'), []);
  // what the hint and the guide say to write instead: bold mono
  assert.deepEqual(splitRuns(look, 'Calls {bold: `send`} twice'), [{ t: 'Calls ' }, { t: 'send', p: { weight: '600', font: 'mono' } }, { t: ' twice' }]);
  assert.equal(hints('a: node "**Orders" at 40,40\n  | "fine"').length, 1);
  assert.deepEqual(hints('t: text "The **Web app** sends, \\\\**kept\\\\** and src/**/*.ts" at 40,40'), []);
  // code is left alone, and a mark ends at its line
  assert.deepEqual(hints('t: table "Cls" at 40,40 200x60\n  | "__init__(self, **kwargs)" "def f(*args, **kw)"'), []);
  assert.equal(hints('a: node "**Order\\nService**" at 40,40').length, 1);
  assert.equal(hints('t: text "Ships **(beta)**, then **GA** in May" at 40,40').length, 1);
});

test('check: marks in a line label, a kicker or a tag are drawn as written, and check says so', () => {
  const msgs = check(buildScene('a: node "A" at 40,40 kicker="*new*"\nb: node "B" at 300,40\na -> b "**reads**"', null)).map((i) => i.msg);
  assert.ok(msgs.some((m) => /kicker="\*new\*" on a is drawn as written/.test(m)), msgs.join('\n'));
  assert.ok(msgs.some((m) => /the label "\*\*reads\*\*" on .* is drawn as written/.test(m)), msgs.join('\n'));
});

test('a text of more runs than any line can show is drawn as written, and a megabyte of closed marks draws quickly', () => {
  const t = '*a*.'.repeat(250_000);
  const t0 = performance.now();
  assert.deepEqual(splitRuns(look, t), [{ t }]);
  assert.match(renderSvg(buildScene(`text "${t.slice(0, 4 * 1001)}" at 0,0`, null)), /\*a\*\.\*a\*/);
  assert.equal(splitRuns(look, '*a*.'.repeat(1000)).length, 1); // 2000 runs: past the cap
  assert.equal(splitRuns(look, '*a*.'.repeat(400)).length, 800); // under it, every mark is a run
  assert.ok(performance.now() - t0 < 20_000);
});

test('Markdown on a huge line of marks that never close takes no longer than plain text', () => {
  // timed against the same work on a line as long with no marks, so a busy machine slows both alike
  const time = (t: string) => {
    const start = performance.now();
    splitRuns(look, t);
    wrapLines(t, 300, (s) => s.length * 6);
    return performance.now() - start;
  };
  const marks = '*a '.repeat(100000) + '**b '.repeat(100000), plain = 'xa '.repeat(100000) + 'xxb '.repeat(100000);
  assert.equal(splitRuns(look, marks).length, 1);
  const tm = time(marks), tp = time(plain);
  // pairing marks one by one against every later mark would take minutes here; one pass takes about as long as plain text
  assert.ok(tm < tp * 4 + 200, `${Math.round(tm)} ms with marks, ${Math.round(tp)} ms without`);
});

test('the skill tells a fastdraw without Markdown by a phrase only the guide with Markdown has', () => {
  const skill = readFileSync(new URL('../plugins/fastdraw/skills/fastdraw/SKILL.md', import.meta.url), 'utf8');
  const phrase = skill.match(/does not say "([^"]+)", draws the marks as written/)?.[1];
  assert.ok(phrase, 'the skill names a phrase');
  assert.ok(readFileSync(new URL('../guide/guide.md', import.meta.url), 'utf8').includes(phrase), phrase);
});
