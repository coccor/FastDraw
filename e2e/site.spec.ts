import { test, expect, type Page } from '@playwright/test';
import { kept } from './helpers.ts';

// Where a point of the diagram (in its own coordinates) is on the screen.
const onScreen = (page: Page, x: number, y: number) => page.evaluate(([px, py]) => {
  const svg = document.querySelector<SVGSVGElement>('.wb-canvas svg')!;
  const q = new DOMPoint(px, py).matrixTransform(svg.getScreenCTM()!);
  return { x: q.x, y: q.y };
}, [x, y]);

test('the landing page says what FastDraw is and sets up an agent', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Create diagrams with AI');
  // the one command sits under the headline
  await expect(page.locator('.hero .command code')).toHaveText('npx skills add coccor/fastdraw');
  // the setup tabs switch the command
  await expect(page.locator('#setup-panel .command code').first()).toHaveText('/plugin install fastdraw --marketplace coccor/fastdraw');
  await page.getByRole('tab', { name: 'GitHub Copilot' }).click();
  await expect(page.locator('#setup-panel .command code').first()).toHaveText('npx fastdraw setup copilot');
  expect(errors).toEqual([]);
});

test('dragging a box in the small editor changes that box\'s line and no other', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/');
  const status = page.locator('.wb-status'), lines = page.locator('.wb-ln');
  await expect(status).toHaveText('Nothing has changed yet. Drag a box on the canvas.');
  await expect(lines).toHaveCount(16);
  await expect(page.locator('.wb-ln.hit')).toHaveCount(0);
  // measure the canvas only once web fonts have loaded and it is on screen, so the page cannot reflow mid-drag
  await page.evaluate(() => document.fonts.ready);
  await page.locator('.wb-canvas svg').scrollIntoViewIfNeeded();
  // Payments is at 984,112 and 144x64: take it by its middle and pull it 144px down
  const from = await onScreen(page, 984 + 72, 112 + 32), to = await onScreen(page, 984 + 72, 256 + 32);
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(from.x, (from.y + to.y) / 2, { steps: 5 });
  await page.mouse.move(to.x, to.y, { steps: 5 });
  await page.mouse.up();
  await expect(status).toHaveText('Line 10 changed. The other 15 lines are as they were.');
  const hit = page.locator('.wb-ln.hit');
  await expect(hit).toHaveCount(1);
  await expect(hit.locator('del')).toHaveText('984,112');
  await expect(hit.locator('ins')).toHaveText('984,256');
  // the arrow keys move the selected box too, and Reset puts the file back
  await page.locator('.wb-canvas svg').press('ArrowRight');
  await expect(hit.locator('ins')).toHaveText('992,256');
  await page.getByRole('button', { name: 'Add a box' }).click();
  await expect(lines).toHaveCount(17);
  await expect(lines.last()).toContainText('box: node "New box" at 40,384');
  await page.getByRole('button', { name: 'Reset' }).click();
  await expect(lines).toHaveCount(16);
  await expect(page.locator('.wb-ln.hit')).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('a look writes one line into the file, a kind loads its example, and the full editor takes over the diagram', async ({ page }) => {
  await page.goto('/');
  const canvas = page.locator('.wb-canvas svg'), first = page.locator('.wb-ln').first();
  const before = await canvas.innerHTML();
  await expect(page.getByRole('radio')).toHaveCount(5);
  await expect(page.getByRole('radio', { name: 'Built-in' })).toHaveAttribute('aria-checked', 'true');
  await page.getByRole('radio', { name: 'Shade' }).click();
  await expect(first).toHaveText('1look shade');
  expect(await canvas.innerHTML()).not.toBe(before);
  await expect(page.locator('.lookabout')).toContainText('Shade.');
  // every kind is in the index; choosing one puts its example in the editor
  await expect(page.locator('.kinds button')).toHaveCount(44);
  await page.getByRole('button', { name: 'Swimlane diagram' }).click();
  await expect(page.locator('.wb-file')).toHaveText('swimlane.fdraw');
  await expect(canvas).toContainText('Hiring a new engineer');
  await expect(page.locator('.wb-status')).toHaveText('Nothing has changed yet. Drag a box on the canvas.');
  // with a look chosen, the full editor opens on the same text
  await page.getByRole('radio', { name: 'Sketch' }).click();
  await page.getByRole('link', { name: 'Open in the full editor' }).click();
  await expect(page).toHaveURL(/\/edit\/$/);
  await expect(page.locator('svg.canvas')).toContainText('Hiring a new engineer');
});

test('Open the editor in the top bar takes over a changed diagram, and opens the editor as it was when nothing changed', async ({ page }) => {
  const open = page.getByRole('link', { name: 'Open the editor' }), canvas = page.locator('svg.canvas');
  await page.goto('/');
  // an example that was only looked at stays on the page
  await page.getByRole('button', { name: 'Swimlane diagram' }).click();
  await open.click();
  await expect(page).toHaveURL(/\/edit\/$/);
  await expect(page.getByText('Paste diagram text').first()).toBeVisible();
  await expect(canvas).toHaveCount(0);
  // a changed line goes along
  await page.goto('/');
  await page.getByRole('button', { name: 'Add a box' }).click();
  await open.click();
  await expect(page).toHaveURL(/\/edit\/$/);
  await expect(canvas).toContainText('New box');
  // so does a diagram with only its look changed
  await page.goto('/');
  await page.getByRole('button', { name: 'Swimlane diagram' }).click();
  await page.getByRole('radio', { name: 'Sketch' }).click();
  await open.click();
  await expect(page).toHaveURL(/\/edit\/$/);
  await expect(canvas).toContainText('Hiring a new engineer');
});

test('the wall of examples fills a wide window, and clicking one opens it in the small editor', async ({ page }) => {
  await page.setViewportSize({ width: 2560, height: 1200 });
  await page.goto('/');
  await expect(page.locator('.walltile svg')).toHaveCount(12);
  // each row starts at or before the left edge and ends at or past the right one
  for (const row of await page.locator('.wallrow').all()) {
    expect((await row.locator('.walltile').first().boundingBox())!.x).toBeLessThanOrEqual(0);
    const last = (await row.locator('.walltile').last().boundingBox())!;
    expect(last.x + last.width).toBeGreaterThanOrEqual(2560);
  }
  await page.getByTitle('Sankey diagram').click();
  await expect(page.locator('.wb-file')).toHaveText('sankey.fdraw');
  await expect(page.locator('.wb-canvas svg')).toBeInViewport();
});

test('a diagram changed in the small editor can be gone back to after another example is opened', async ({ page }) => {
  await page.goto('/');
  const file = page.locator('.wb-file'), status = page.locator('.wb-status');
  const back = page.getByRole('button', { name: 'Back to your' });
  // nothing changed: nothing to go back to
  await page.getByTitle('Sankey diagram').click();
  await expect(file).toHaveText('sankey.fdraw');
  await expect(back).toHaveCount(0);
  await page.getByRole('button', { name: 'Swimlane diagram' }).click();
  await page.getByRole('button', { name: 'Move a box' }).click();
  await expect(status).toContainText('changed');
  const mine = await page.locator('.wb-src').innerText();
  await page.getByTitle('Database schema diagram').first().click();
  await expect(file).toHaveText('db-schema.fdraw');
  // both changed: going back twice returns to the second
  await page.getByRole('button', { name: 'Add a box' }).click();
  await page.getByRole('button', { name: 'Back to your swimlane.fdraw' }).click();
  await expect(file).toHaveText('swimlane.fdraw');
  expect(await page.locator('.wb-src').innerText()).toBe(mine);
  await page.getByRole('button', { name: 'Back to your db-schema.fdraw' }).click();
  await expect(page.locator('.wb-ln').last()).toContainText('New box');
});

test('a diagram whose look is its only change is kept, and going back to the last one moves the focus to the canvas', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('radio', { name: 'Shade' }).click();
  await page.getByRole('button', { name: 'Swimlane diagram' }).click();
  await expect(page.locator('.wb-file')).toHaveText('swimlane.fdraw');
  const back = page.getByRole('button', { name: 'Back to your checkout.fdraw' });
  await back.focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('.wb-file')).toHaveText('checkout.fdraw');
  await expect(page.locator('.wb-ln').first()).toHaveText('1look shade');
  await expect(back).toHaveCount(0);
  await expect(page.locator('.wb-canvas svg')).toBeFocused();
});

test('Open the editor takes a changed diagram that was left for another example, in a new tab too', async ({ page, context }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Add a box' }).click();
  await page.getByRole('button', { name: 'Swimlane diagram' }).click();
  const open = page.getByRole('link', { name: 'Open the editor' });
  await expect(open).toHaveAttribute('href', /#fdraw=/);
  const [tab] = await Promise.all([context.waitForEvent('page'), open.click({ button: 'middle' })]);
  await expect(tab.locator('svg.canvas')).toContainText('New box');
  await expect(tab).toHaveURL(/\/edit\/$/);
});

test('Open the editor carries a diagram until the editor has stored it, and not a second time after that', async ({ page }) => {
  await page.goto('/');
  const open = page.getByRole('link', { name: 'Open the editor' });
  // The test browser keeps no page for Back: each return here is a new load, and the same change makes the same text.
  const change = async () => { await page.getByRole('button', { name: 'Move a box' }).click(); await expect(open).toHaveAttribute('href', /#fdraw=/); };
  await change();
  // a click that never got to the editor changes nothing
  await page.evaluate(() => document.addEventListener('click', (e) => e.preventDefault(), { capture: true, once: true }));
  await open.click();
  await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true })));
  await expect(open).toHaveAttribute('href', /#fdraw=/);
  await open.click();
  await expect(page.locator('svg.canvas')).toBeVisible();
  await expect.poll(() => kept(page)).toEqual({ tabs: ['checkout'], active: 'checkout' });
  await page.goto('/');
  await page.getByRole('button', { name: 'Move a box' }).click();
  await expect(open).toHaveAttribute('href', 'edit/');
  // changed further, it goes along again
  await change();
});

test('back on a page the browser kept, Open the editor takes the changed diagrams the editor does not have, latest first', async ({ page }) => {
  await page.goto('/');
  const open = page.getByRole('link', { name: 'Open the editor' });
  // the diagram the link carries, by its text
  const carried = async () => {
    const data = new URL((await open.getAttribute('href'))!, 'http://x/').hash.replace('#fdraw=', '');
    return data ? page.evaluate(async (d) => {
      const bytes = Uint8Array.from(atob(d.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
      return JSON.parse(await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).text()) as { name: string; text: string };
    }, data) : null;
  };
  // what the editor notes once it has stored a diagram, and the event the browser's Back sends
  const storedThere = (text: string) => page.evaluate((t) => {
    sessionStorage.setItem('fastdraw-received', JSON.stringify([...JSON.parse(sessionStorage.getItem('fastdraw-received') ?? '[]'), t]));
    window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true }));
  }, text);
  await page.getByRole('button', { name: 'Add a box' }).click();
  await page.getByRole('button', { name: 'Swimlane diagram' }).click();
  await page.getByRole('button', { name: 'Move a box' }).click();
  await expect.poll(async () => (await carried())?.name).toBe('swimlane.fdraw');
  await storedThere((await carried())!.text);
  await expect.poll(async () => (await carried())?.name).toBe('checkout.fdraw');
  await storedThere((await carried())!.text);
  await expect(open).toHaveAttribute('href', 'edit/');
});

test('a drag whose last move and release come together ends at the last move', async ({ page }) => {
  await page.goto('/');
  await page.evaluate(() => document.fonts.ready);
  await page.locator('.wb-canvas svg').scrollIntoViewIfNeeded();
  const from = await onScreen(page, 984 + 72, 112 + 32), to = await onScreen(page, 984 + 72, 256 + 32);
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.evaluate(([a, b]) => {
    const svg = document.querySelector('.wb-canvas svg')!;
    const send = (type: string, y: number) => svg.dispatchEvent(new PointerEvent(type, { bubbles: true, pointerId: 1, clientX: a.x, clientY: y }));
    send('pointermove', (a.y + b.y) / 2);
    send('pointermove', b.y);
    send('pointerup', b.y);
  }, [from, to]);
  await page.mouse.up();
  await expect(page.locator('.wb-ln.hit ins')).toHaveText('984,256');
});

test('every drawing on the page has pattern names of its own', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('.walltile svg')).toHaveCount(12);
  const ids = await page.locator('svg pattern').evaluateAll((all) => all.map((p) => p.id));
  expect(ids.length).toBeGreaterThan(12);
  expect(new Set(ids).size).toBe(ids.length);
});

test('the page does not scroll sideways on a phone, and the small editor still works there', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
  // the install command keeps the page's side margins
  const cmd = (await page.locator('.hero .command').boundingBox())!;
  expect(cmd.x).toBeGreaterThanOrEqual(16);
  expect(cmd.x + cmd.width).toBeLessThanOrEqual(374);
  expect(await page.locator('.hero .command code').evaluate((c) => c.scrollWidth - c.clientWidth)).toBeLessThanOrEqual(0);
  await page.getByRole('button', { name: 'Move a box' }).click();
  await expect(page.locator('.wb-status')).toHaveText('Line 10 changed. The other 15 lines are as they were.');
  // a narrower phone still shows the whole command
  await page.setViewportSize({ width: 360, height: 740 });
  expect(await page.locator('.hero .command code').evaluate((c) => c.scrollWidth - c.clientWidth)).toBeLessThanOrEqual(0);
});

test('the guide is served for agents: llms.txt points to the skill, and the look guide is served', async ({ request }) => {
  const llms = await (await request.get('/llms.txt')).text();
  expect(llms).toContain('npx fastdraw');
  expect(llms).toContain('https://github.com/coccor/FastDraw/tree/main/plugins/fastdraw/skills/fastdraw');
  expect(llms).toContain('shape styles');
  expect(llms).not.toContain('/guide/swimlane.md'); // the kind guides were retired in 0.8
  const look = await request.get('/guide/look.md');
  expect(look.ok()).toBe(true);
  expect(await look.text()).toMatch(/^# /);
});

test('the site follows a dark system setting, and the toggle switches and remembers the theme', async ({ browser }) => {
  const ctx = await browser.newContext({ colorScheme: 'dark' });
  const page = await ctx.newPage();
  await page.goto('/');
  const html = page.locator('html');
  await expect(html).toHaveAttribute('data-theme', 'dark');
  // a dark page, and the diagram is drawn in the Night look without the file saying so
  expect(await page.evaluate(() => getComputedStyle(document.body).backgroundColor)).toBe('rgb(11, 18, 38)');
  await expect(page.locator('.wb-canvas svg rect.fd-page').first()).toHaveAttribute('fill', '#2d3142');
  await expect(page.locator('.wb-ln').first()).not.toContainText('look');
  await page.getByRole('button', { name: 'Light theme' }).click();
  await expect(html).toHaveAttribute('data-theme', 'light');
  // the choice outlives the system setting, on this page and in the editor
  await page.goto('/edit/');
  await expect(html).toHaveAttribute('data-theme', 'light');
  await ctx.close();
});
