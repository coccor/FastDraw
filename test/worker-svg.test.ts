import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { handle, fontCss, type Deps } from '../worker/svg.ts';
import { encodeShared, decodeShared, sharedInHash } from '../editor/src/embed/share.ts';

const example = readFileSync(new URL('../assets/example.fdraw', import.meta.url), 'utf8');
const RAW = 'https://raw.githubusercontent.com/acme/app/main/';

// a repository on raw.githubusercontent.com as a map of addresses, and the fonts from fonts/
function deps(files: Record<string, string>, seen: string[] = []): Deps {
  return {
    editor: 'https://fastdraw.dev/edit/',
    async fetchText(url) { seen.push(url); return files[url] ?? null; },
    async font(f) { try { return new Uint8Array(readFileSync(new URL(`../fonts/${f}`, import.meta.url))); } catch { return null; } },
  };
}
const get = (path: string, d: Deps) => handle(new Request('https://fastdraw.dev' + path), d);
const text = async (r: Response | null) => { assert.ok(r); return r.text(); };

test('other paths are left to the static site', async () => {
  assert.equal(await get('/edit/', deps({})), null);
  assert.equal(await get('/ghost', deps({})), null);
});

test('a .fdraw file in a public repository comes back as an SVG with its fonts inside', async () => {
  const seen: string[] = [];
  const r = await get('/gh/acme/app/main/docs/arch.fdraw', deps({ [RAW + 'docs/arch.fdraw']: example }, seen));
  assert.ok(r);
  assert.equal(r.status, 200);
  assert.match(r.headers.get('Content-Type')!, /^image\/svg\+xml/);
  assert.match(r.headers.get('Cache-Control')!, /max-age=300/);
  assert.deepEqual(seen, [RAW + 'docs/arch.fdraw']);
  const svg = await r.text();
  assert.match(svg, /^<svg /);
  assert.match(svg, /@font-face\{font-family:'Geist';font-weight:\d+;font-style:normal;src:url\(data:font\/ttf;base64,/);
  assert.doesNotMatch(svg, /could not draw/);
  // the fonts are cut to the diagram's characters: each far smaller than its file
  for (const [, data] of svg.matchAll(/base64,([A-Za-z0-9+/=]+)\)/g)) assert.ok(data.length * 0.75 < 70_000, `${Math.round(data.length * 0.75)} bytes`);
});

test('?theme=dark and ?dark draw the dark version of the look', async () => {
  const d = deps({ [RAW + 'a.fdraw']: example });
  const light = await text(await get('/gh/acme/app/main/a.fdraw', d));
  const dark = await text(await get('/gh/acme/app/main/a.fdraw?theme=dark', d));
  assert.notEqual(light, dark);
  assert.equal(await text(await get('/gh/acme/app/main/a.fdraw?dark', d)), dark);
});

test('a look file next to the diagram is read from the same repository', async () => {
  const seen: string[] = [];
  const look = 'color ink #123456\nstyle node fill=#fafafa stroke=ink';
  const svg = await text(await get('/gh/acme/app/main/docs/a.fdraw', deps({
    [RAW + 'docs/a.fdraw']: 'look "../team.look"\na: node "A"', [RAW + 'team.look']: look,
  }, seen)));
  assert.deepEqual(seen, [RAW + 'docs/a.fdraw', RAW + 'team.look']);
  assert.match(svg, /#123456/);
});

test('a look named by its address on GitHub is read from there', async () => {
  const seen: string[] = [];
  const at = 'https://raw.githubusercontent.com/coccor/fastdraw-looks/main/t.look';
  const svg = await text(await get('/gh/acme/app/main/a.fdraw', deps({ [RAW + 'a.fdraw']: `look "${at}"\na: node "A"`, [at]: 'color ink #123456\nstyle node fill=#fafafa stroke=ink' }, seen)));
  assert.match(svg, /#123456/);
  assert.deepEqual(seen, [RAW + 'a.fdraw', at]);
});

test('look reference and reference-dark, which shipped in 0.7.0, draw as the built-in look and Night', async () => {
  const body = 'a: node "A" at 40,40\n';
  const d = deps({ [RAW + 'ref.fdraw']: 'look reference\n' + body, [RAW + 'refd.fdraw']: 'look reference-dark\n' + body, [RAW + 'none.fdraw']: body, [RAW + 'night.fdraw']: 'look night\n' + body });
  // the drawing without the diagram text it carries, which differs by its look line
  const svg = async (f: string) => (await text(await get(`/gh/acme/app/main/${f}`, d))).replace(/<metadata[\s\S]*?<\/metadata>|data-fastdraw="[^"]*"/g, '');
  assert.doesNotMatch(await svg('ref.fdraw'), /could not draw/);
  assert.equal(await svg('ref.fdraw'), await svg('none.fdraw'));
  assert.equal(await svg('ref.fdraw?dark'), await svg('none.fdraw?dark'));
  assert.equal(await svg('refd.fdraw'), await svg('night.fdraw'));
});

test('a look outside the repository, or not a .look file, is not read', async () => {
  for (const ref of ['../../../other/repo/main/x.look', 'https://evil.example/x.look', '../secrets.txt']) {
    const seen: string[] = [];
    const svg = await text(await get('/gh/acme/app/main/a.fdraw', deps({ [RAW + 'a.fdraw']: `look "${ref}"\na: node "A"` }, seen)));
    assert.match(svg, /could not draw/, ref);
    assert.deepEqual(seen, [RAW + 'a.fdraw'], ref);
  }
});

test('a path with a space or other escaped character is read once-encoded from GitHub', async () => {
  const seen: string[] = [];
  const r = await get('/gh/acme/app/main/my%20docs/arch%23v2.fdraw', deps({ [RAW + 'my%20docs/arch%23v2.fdraw']: example }, seen));
  assert.deepEqual(seen, [RAW + 'my%20docs/arch%23v2.fdraw']);
  assert.doesNotMatch(await text(r), /could not draw/);
  assert.match(await text(await get('/gh/acme/app/main/a%E0%A4%A.fdraw', deps({}))), /broken %-escape/);
  // GitHub resolves .. around an escaped slash, so one is refused before anything is fetched
  const climbed: string[] = [];
  assert.match(await text(await get('/gh/acme/app/main/a%2F..%2F..%2Fx.fdraw', deps({}, climbed))), /escaped &quot;\/&quot; \(%2F\)/);
  assert.deepEqual(climbed, []);
});

test('bad addresses, missing files and diagram errors answer with an image that says so', async () => {
  const d = deps({ [RAW + 'bad.fdraw']: 'a: node "A"\na -> nowhere' });
  for (const [path, says] of [
    ['/gh/acme/app', '/gh/&lt;owner&gt;'],
    ['/gh/acme/app/main/a//x.fdraw', 'has an empty'],
    ['/gh/acme/app/main/readme.md', 'must end in .fdraw'],
    ['/gh/acme/app/main/gone.fdraw', 'gone.fdraw was not found'],
    ['/gh/acme/app/main/bad.fdraw', 'bad.fdraw has errors'],
    ['/s/not-a-diagram', 'does not hold a diagram'],
  ]) {
    const r = await get(path, d);
    assert.ok(r, path);
    assert.equal(r.status, 200, path);
    assert.match(r.headers.get('Cache-Control')!, /max-age=30$/, path);
    assert.ok((await r.text()).includes(says), `${path} says ${says}`);
  }
});

test('GitHub not answering is shown in the image', async () => {
  const d = { ...deps({}), fetchText: async () => { throw new Error('rate limited'); } };
  assert.match(await text(await get('/gh/acme/app/main/a.fdraw', d)), /could not be read: rate limited/);
});

test('a diagram carried in the address is drawn, for private repositories', async () => {
  const data = await encodeShared({ name: 'x.fdraw', text: example });
  const svg = await text(await get(`/s/${data}`, deps({})));
  assert.doesNotMatch(svg, /could not draw/);
  assert.equal(await text(await get(`/s/${data}.svg`, deps({}))), svg);
});

test('?edit redirects to the editor with the diagram and its look', async () => {
  const look = 'color ink #123456';
  const r = await get('/gh/acme/app/main/a.fdraw?edit', deps({ [RAW + 'a.fdraw']: 'look "./t.look"\na: node "A"', [RAW + 't.look']: look }));
  assert.ok(r);
  assert.equal(r.status, 302);
  const to = new URL(r.headers.get('Location')!);
  assert.equal(to.origin + to.pathname, 'https://fastdraw.dev/edit/');
  const s = await decodeShared(sharedInHash(to.hash)!);
  assert.deepEqual(s, { name: 'a.fdraw', text: 'look "./t.look"\na: node "A"', look: { path: './t.look', text: look } });
});

test('only the faces the text uses are embedded', async () => {
  const css = await fontCss(`<svg><text font-family="'Geist', sans-serif" font-weight="600">a</text><text font-family="'Newsreader', serif" font-style="italic">b</text></svg>`, deps({}));
  const faces = [...css.matchAll(/font-family:'([^']+)';font-weight:(\d+);font-style:(\w+)/g)].map((m) => m.slice(1).join(' '));
  assert.deepEqual(faces, ['Geist 600 normal', 'Newsreader 400 italic']);
});

test('other methods are refused', async () => {
  const r = await handle(new Request('https://fastdraw.dev/gh/acme/app/main/a.fdraw', { method: 'POST' }), deps({}));
  assert.equal(r?.status, 405);
});

test('icon files carried in the address are drawn, and passed on by ?edit', async () => {
  const icon = 'data:image/svg+xml;base64,' + Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1 1"><rect width="1" height="1"/></svg>').toString('base64');
  const shared = { name: 'x.fdraw', text: 'look "./t.look"\na: rect "A" at 20,20 160x60 icon=team-thing\nb: rect "B" at 20,120 160x60 icon=virtual-machine', look: { path: './t.look', text: 'icondir "./icons"' }, icons: { 'team-thing': icon } };
  const data = await encodeShared(shared);
  const svg = await text(await get(`/s/${data}`, deps({})));
  assert.doesNotMatch(svg, /could not draw/);
  assert.equal((svg.match(/<image /g) ?? []).length, 1); // the one carried; virtual-machine gets a built-in stand-in
  const r = await get(`/s/${data}?edit`, deps({}));
  const back = await decodeShared(sharedInHash(new URL(r!.headers.get('Location')!).hash)!);
  assert.deepEqual(Object.keys(back?.icons ?? {}), ['team-thing']);
});

test('a look that names a shipped font gets it; one that names another font gets the stand-in', async () => {
  const draw = async (font: string) => text(await get(`/s/${await encodeShared({ name: 'x.fdraw', text: 'look "./t.look"\na: rect "Hello" at 20,20 160x60', look: { path: './t.look', text: `font sans "${font}"` } })}`, deps({})));
  const franklin = await draw('Libre Franklin');
  assert.match(franklin, /@font-face\{font-family:'Libre Franklin'/);
  assert.doesNotMatch(franklin, /font-family:'Geist'/);
  const other = await draw('Acme Grotesk');
  assert.match(other, /@font-face\{font-family:'Geist'/);
  assert.match(other, /font-family="'Acme Grotesk', 'Geist', sans-serif"/);
});

test('a look that names icons and fonts by web address: fastdraw.dev fetches nothing and draws stand-ins', async () => {
  const real = globalThis.fetch;
  let asked = 0;
  globalThis.fetch = (async (...a: Parameters<typeof fetch>) => { asked++; return real(...a); }) as typeof fetch;
  try {
    const look = 'icondir "https://cdn.example.com/set@1.0.0/{name}.svg"\nfont sans "Inter" "https://cdn.example.com/inter@5.3.0/latin-{weight}-{style}.ttf"';
    const svg = await text(await get(`/s/${await encodeShared({ name: 'x.fdraw', text: 'look "./t.look"\na: rect "Fn" at 20,20 160x60 icon=lambda', look: { path: './t.look', text: look } })}`, deps({})));
    assert.equal(asked, 0);
    assert.doesNotMatch(svg, /cdn\.example\.com/);
    assert.match(svg, /@font-face\{font-family:'Geist'/);
    assert.match(svg, /font-family="'Inter', 'Geist', sans-serif"/);
  } finally { globalThis.fetch = real; }
});
