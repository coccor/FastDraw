// Hero directions for fastdraw.dev, as static pages drawn with the real renderer and the site's own CSS.
// usage: node docs/design/hero/build.ts   (writes now.html, a.html to d.html and index.html next to this file)
import { readFileSync, writeFileSync } from 'node:fs';
import { buildScene } from '../../../src/scene.ts';
import { renderBody } from '../../../src/render.ts';

const here = new URL('.', import.meta.url).pathname, root = here + '../../../';
const read = (p: string) => readFileSync(p, 'utf8');
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
type Box = { x: number; y: number; w: number; h: number };
const svg = (text: string, box?: Box, extra = '') => {
  const sc = buildScene(text, null), b = box ?? sc;
  return { html: `<svg viewBox="${b.x} ${b.y} ${b.w} ${b.h}" aria-hidden="true">${renderBody(sc)}${extra}</svg>`, box: { x: b.x, y: b.y, w: b.w, h: b.h } };
};

const FONTS = [['Geist', 400, 'Geist-Regular'], ['Geist', 500, 'Geist-Medium'], ['Geist', 600, 'Geist-SemiBold'], ['Geist', 700, 'Geist-Bold'],
  ['Geist Mono', 400, 'GeistMono-Regular'], ['Geist Mono', 500, 'GeistMono-Medium'], ['Instrument Serif', 400, 'InstrumentSerif-Regular'],
  ['Instrument Serif', 400, 'InstrumentSerif-Italic'], ['Libre Caslon Display', 400, 'LibreCaslonDisplay-Regular']]
  .map(([f, w, file]) => `@font-face{font-family:'${f}';font-weight:${w};font-style:${String(file).endsWith('Italic') ? 'italic' : 'normal'};src:url('../../../fonts/${file}.ttf')}`).join('\n');

const CMD = `<div class="command"><code>npx skills add coccor/fastdraw</code><button class="copy">Copy</button></div>`;
const LEDE = `<p class="lede">Ask your coding agent for a diagram. It writes a small text file and checks the layout, and you edit the same file on a canvas in your browser.</p>`;
const FOR = `<p class="small muted for">Installs the FastDraw skill for Claude Code, Codex, OpenCode, Cursor and other agents. <a href="#setup">Copilot and chat assistants</a> have their own steps.</p>`;
const TOP = `<header class="top"><a class="brand" href="#"><img src="../../../editor/public/favicon.svg" alt="" width="28" height="28">FastDraw</a><nav><a href="#">Looks</a><a href="#">Kinds</a><a href="#">Set up</a><a href="#">GitHub</a><a class="btn focal" href="#">Open the editor</a></nav></header>`;

// what every new direction shares: the command fits a phone, and it is the one thing to press
const SHARED = `.start{width:100%}.for{max-width:56ch}.hero h1{margin-top:0}@media(max-width:600px){.command code{font-size:13px}.command{padding-left:14px}}`;
const page = (name: string, body: string, css: string, js = '') => writeFileSync(here + name, `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${name}</title><link rel="stylesheet" href="../../../editor/src/landing/landing.css"><style>${FONTS}\n${css}</style></head><body>${TOP}${body}${js ? `<script>${js}</script>` : ''}</body></html>\n`);

// ---- now: the page as it stands on this branch
page('now.html', `<main><section class="hero"><span class="kicker">Open source · for Claude Code, Codex, OpenCode and Copilot</span><h1>Create diagrams <br><em>with AI</em></h1>${LEDE}
<div class="start">${CMD}<a class="btn focal big" href="#">Open the editor</a></div><p class="small muted">The command adds the FastDraw skill to the coding agents it finds, such as Claude Code, Codex, OpenCode and Cursor. There are <a href="#">separate steps for Claude Code's plugin, Copilot and chat assistants</a>.</p>
<video class="herovideo" src="../../../editor/public/demo.mp4" poster="../../../editor/public/demo-poster.jpg" muted playsinline width="1920" height="1080"></video></section></main>`, '');

// ---- A: the recorded session. Its three prompts, word for word, and the diagram after each one.
const CHECKOUT = read(here + 'checkout.fdraw');
const full = svg(CHECKOUT);
const without = (...ids: string[]) => CHECKOUT.split('\n').filter((l) => !ids.some((id) => l.startsWith(id + ':') || l.includes(`-> ${id}.`))).join('\n');
const PROMPTS = [
  ['Draw an architecture diagram of our checkout: a shopper calls the Orders API over HTTPS, and the API stores orders in Postgres.', without('cache', 'stripe')],
  ['Add a Redis cache that the Orders API checks before it reads Postgres.', without('stripe')],
  ['When an order is placed the API also charges the card through Stripe. Add that.', CHECKOUT],
];
page('a.html', `<main class="wide"><section class="hero ask"><div class="say"><h1>Create diagrams <br>with AI</h1>${LEDE}<div class="start">${CMD}</div>${FOR}</div>
<div class="talk"><ol>${PROMPTS.map(([p], i) => `<li><button data-i="${i}"${i === 2 ? ' class="on"' : ''}>${esc(p!)}</button></li>`).join('')}</ol>
<div class="art">${PROMPTS.map(([, t], i) => `<div class="${i === 2 ? 'on' : ''}">${svg(t!, full.box).html}</div>`).join('')}</div></div></section></main>`,
SHARED + `
.wide{max-width:1360px}
.ask{display:grid;grid-template-columns:minmax(0,5fr) minmax(0,7fr);gap:64px;align-items:center;text-align:left;padding:72px 0}
.ask h1{font-size:clamp(44px,4.9vw,70px)}@media(max-width:980px){.ask h1{font-size:44px}}.ask .lede{margin:24px 0 0}.ask .start{justify-content:flex-start;margin:32px 0 12px}
.talk{background:#f5f5f5;border-radius:20px;padding:20px 20px 8px}
.talk ol{list-style:none;margin:0;padding:0;display:grid;gap:8px;justify-items:end}
.talk button{text-align:left;max-width:52ch;border:1px solid var(--stroke);background:var(--box);border-radius:16px 16px 4px 16px;padding:10px 16px;font-size:15px;line-height:1.45;color:var(--muted)}
.talk button.on{background:var(--ink);border-color:var(--ink);color:#fff}
.art{display:grid;margin-top:4px}.art>div{grid-area:1/1;opacity:0;transition:opacity .35s}.art>div.on{opacity:1}
.art svg{display:block;width:100%;height:auto}.art .fd-page{fill:none}
@media(prefers-reduced-motion:reduce){.art>div{transition:none}}
@media(max-width:980px){.ask{grid-template-columns:minmax(0,1fr);gap:32px;padding:36px 0}.talk{padding:12px 12px 4px}.talk button{font-size:14px;padding:8px 12px}}`,
`const b=[...document.querySelectorAll('.talk button')],a=[...document.querySelectorAll('.art>div')];let timer;
const show=i=>{b.forEach((x,j)=>x.classList.toggle('on',j===i));a.forEach((x,j)=>x.classList.toggle('on',j===i))};
b.forEach((x,i)=>x.onclick=()=>{clearTimeout(timer);show(i)});
if(!matchMedia('(prefers-reduced-motion: reduce)').matches&&!location.search.includes('still')){show(0);const step=i=>{timer=setTimeout(()=>{show(i);if(i<2)step(i+1)},2600)};step(1)}`);

// ---- B: the first screen is one sheet of diagram paper, and the diagram on it says how FastDraw works
page('b.html', `<main class="sheet"><section class="hero"><h1>Create diagrams with AI</h1>${LEDE}<div class="start">${CMD}</div>${FOR}</section>
<div class="how wide-only">${svg(read(here + 'how.fdraw')).html}</div><div class="how tall-only">${svg(read(here + 'how-tall.fdraw')).html}</div></main>`,
SHARED + `
.sheet{max-width:none;background:#f5f5f5 radial-gradient(circle,rgba(45,49,66,.13) 1.1px,transparent 1.4px) 0 0/28px 28px;padding-bottom:48px;min-height:calc(100vh - 69px)}
.sheet .hero{padding:64px 0 8px}.sheet h1{font-size:clamp(44px,6.6vw,96px)}.sheet .start{margin:28px 0 10px}.sheet .command{background:#fff}
.how{max-width:1240px;margin:0 auto}.how svg{display:block;width:100%;height:auto}.how .fd-page{fill:none}.tall-only{display:none}
@media(max-width:700px){.wide-only{display:none}.tall-only{display:block}.sheet .hero{padding:36px 0 0}}`);

// ---- C: the first screen is the file and its drawing, the small editor the page already has
const lines = CHECKOUT.trimEnd().split('\n');
const boxes = lines.map((l, i) => { const m = /^(\w+): .* at (\d+),(\d+) (\d+)x(\d+)/.exec(l); return m ? `<rect data-n="${i}" x="${+m[2]! - 4}" y="${+m[3]! - 4}" width="${+m[4]! + 8}" height="${+m[5]! + 8}" rx="3"/>` : ''; }).join('');
const colour = (l: string) => esc(l).replace(/&quot;.*?&quot;/g, (q) => `<q>${q}</q>`).replace(/\b(\d+,\d+|\d+x\d+)\b/g, '<i>$1</i>');
page('c.html', `<main class="wide"><section class="hero file"><div class="row"><h1>Create diagrams with AI</h1><div class="act">${CMD}</div></div>
<p class="lede">Your coding agent writes a text file and FastDraw draws it. When you move a box, its line in the file changes.</p>
<div class="split"><div class="src">${lines.map((l, i) => `<div class="wb-ln" data-n="${i}"><span>${i + 1}</span><code>${colour(l)}</code></div>`).join('')}</div><div class="draw">${svg(CHECKOUT, undefined, `<g class="hits">${boxes}</g>`).html}</div></div></section></main>`,
SHARED + `
.wide{max-width:1488px}.file{text-align:left;display:block;padding:44px 0}
.row{display:flex;align-items:center;justify-content:space-between;gap:32px;flex-wrap:wrap}.file h1{font-size:clamp(44px,4.7vw,68px)}.act .command{margin:0}
.file .lede{margin:14px 0 28px;max-width:none}
.split{display:grid;grid-template-columns:minmax(0,4fr) minmax(0,8fr);border-radius:20px;overflow:hidden;border:1px solid var(--stroke)}
.src{background:var(--box);padding:20px 0;font:13px/1.85 var(--mono);font-variant-ligatures:none;border-right:1px solid var(--hair)}
.draw{background:#f5f5f5;display:grid;align-items:center;padding:16px}.draw svg{display:block;width:100%;height:auto}.draw .fd-page{fill:none}
.hits rect{fill:transparent;stroke:none;cursor:grab}.hits rect.hit{stroke:var(--accent);stroke-width:1.5}
@media(max-width:980px){.split{grid-template-columns:minmax(0,1fr)}.draw{order:-1;padding:4px}.src{border:0;border-top:1px solid var(--hair);font-size:12px}.file{padding:32px 0}.act{width:100%}}`,
`const all=[...document.querySelectorAll('[data-n]')];const hit=n=>all.forEach(e=>e.classList.toggle('hit',e.dataset.n===n));
all.forEach(e=>e.addEventListener('pointerenter',()=>hit(e.dataset.n)));hit('2');`);

// ---- D: the first screen is what comes out, at a size that reads, running off both edges
const tile = (k: string) => { const s = svg(read(root + `examples/trial/${k}.fdraw`)); return `<div class="tile" style="--r:${(s.box.w / s.box.h).toFixed(3)}">${s.html}</div>`; };
page('d.html', `<main class="wall"><section class="hero"><h1>Create diagrams with AI</h1>${LEDE}<div class="start">${CMD}</div></section>
<div class="rows"><div>${['swimlane', 'db-schema', 'sankey', 'radar', 'gantt'].map(tile).join('')}</div><div>${['timeline', 'state', 'deployment', 'venn', 'waterfall', 'org-chart'].map(tile).join('')}</div></div>
<p class="small muted cap">All of these were written by a coding agent. <a href="#kinds">See the 44 examples</a></p></main>`,
SHARED + `
.wall{max-width:none;padding:0;overflow:hidden}.wall .hero{padding:52px 24px 28px}.wall h1{font-size:clamp(44px,5.6vw,80px)}.wall .start{margin:24px 0 0}
.rows{display:grid;grid-template-columns:minmax(0,1fr);gap:14px}.rows>div{display:flex;gap:14px;justify-content:center}
.tile{flex:none;height:300px;width:calc(300px*var(--r));border-radius:12px;overflow:hidden;background:#f5f5f5}.tile svg{display:block;width:100%;height:100%}
.cap{text-align:center;padding:20px}
@media(max-width:600px){.wall .hero{padding:36px 16px 24px}.tile{height:210px;width:calc(210px*var(--r))}}`);

// ---- the document
const DIRS: [string, string, string, string][] = [
  ['now', 'Now', 'A headline, a command, a button and the recording. The recording sits at the bottom edge of the first screen and starts on an empty terminal, so a visitor waits to see a diagram. The command and the red button ask for attention equally.', 'The baseline to beat.'],
  ['a', 'A. The conversation', 'The three prompts from the recorded session, word for word, and the diagram after each one. They play once when the page opens, then a visitor can click any of them. The recording moves further down the page.', 'It shows what to type and what comes back. It says less about the file and the editor.'],
  ['b', 'B. The sheet', 'The whole first screen is FastDraw paper. The diagram on it is a real .fdraw file that says how the tool works. A phone gets its own, taller file.', 'It explains the most without a click. The diagram is about FastDraw, so a visitor does not see one of their own kind until they scroll.'],
  ['c', 'C. The file', 'The small editor that sits lower on the page today moves up and becomes the hero. The text is on the left, the drawing on the right, and pointing at either marks the other. In the built version the boxes drag.', 'It shows what sets FastDraw apart from an image generator. The text can look like work to someone who only wants a picture.'],
  ['d', 'D. The wall', 'Eleven of the 44 example diagrams, running off both edges of the screen.', 'It shows the range fastest. It does not show how a diagram gets made, and the small text in the drawings does not read on a phone.'],
];
writeFileSync(here + 'index.html', `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>FastDraw hero: four directions</title><link rel="stylesheet" href="../../../editor/src/landing/landing.css"><style>${FONTS}
body{background:#e9eaee}.doc{max-width:1360px;margin:0 auto;padding:56px 24px 96px}.doc h1{font-size:48px}.doc>p{max-width:70ch;margin-top:16px}
.dir{margin-top:72px}.dir h2{font-size:30px;letter-spacing:-.03em}.dir p{max-width:76ch;margin-top:8px;color:var(--muted)}
.frames{display:flex;gap:20px;margin-top:20px;align-items:flex-start}.f{overflow:hidden;background:#fff;border-radius:10px;flex:none}
.f iframe{border:0;transform-origin:0 0;display:block}.f.d{width:1008px;height:630px}.f.d iframe{width:1440px;height:900px;transform:scale(.7)}.f.p{width:273px;height:591px}.f.p iframe{width:390px;height:844px;transform:scale(.7)}</style></head><body><div class="doc"><h1>FastDraw hero: four directions</h1>
<p><b>Picked on 2026-12-24: D, the wall.</b></p>
<p>Each frame is a live page cut at the first screen, 1440 by 900 on the left and a 390 by 844 phone on the right. The headline, the colours and the typefaces stay as they are. The directions differ in what the first screen is made of. In all four the install command is the one main action, and the editor keeps its button in the top bar.</p>
${DIRS.map(([f, t, what, trade]) => `<section class="dir"><h2>${t}</h2><p>${what}</p><p>${trade} <a href="${f}.html">Open the page</a></p><div class="frames"><div class="f d"><iframe src="${f}.html?still" title="${t}, desktop" loading="eager"></iframe></div><div class="f p"><iframe src="${f}.html?still" title="${t}, phone"></iframe></div></div></section>`).join('\n')}
</div></body></html>\n`);
