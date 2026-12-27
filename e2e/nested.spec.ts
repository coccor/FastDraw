// Boxes that open another diagram (opens=): the cards under a box go to it, the path in the corner comes back.
import { test, expect, type Page } from '@playwright/test';
import { openFolder, diskText, writeDisk } from './helpers.ts';

const TOP = 'a: node "Compile" at 80,80 opens="./parts/compile.fdraw"\nb: node "Lost" at 320,80 opens="./gone.fdraw"\nc: node "Plain" at 560,80\n';
const COMPILE = 'x: node "Parse" at 80,80\ny: node "Render" at 320,80 opens="render.fdraw"\nz: node "Top" at 560,80 opens="../top.fdraw"\n';
const FILES = { 'top.fdraw': TOP, 'parts/compile.fdraw': COMPILE, 'parts/render.fdraw': 'r: node "Draw it" at 80,80\n' };
const drawn = (page: Page, words: string) => expect(page.locator('svg.canvas text', { hasText: words }).first()).toBeVisible();
const open = async (page: Page) => {
  await openFolder(page, FILES);
  await page.getByLabel('Diagram', { exact: true }).selectOption('top.fdraw');
  await drawn(page, 'Compile');
};

test('the cards under a box open its diagram, two levels down, and the path leads back', async ({ page }) => {
  await open(page);
  await expect(page.locator('.trail')).toHaveCount(0);
  await page.locator('[data-opens=a]').click();
  await drawn(page, 'Parse');
  await expect(page.locator('.trail')).toHaveText('topCompile');
  await page.locator('[data-opens=y]').click();
  await drawn(page, 'Draw it');
  await expect(page.locator('.trail')).toHaveText('topCompileRender');
  await expect(page.locator('.tab')).toHaveCount(1); // the same tab all the way
  await page.locator('.trail').getByRole('button', { name: 'top' }).click();
  await drawn(page, 'Plain');
  await expect(page.locator('.trail')).toHaveCount(0);
});

test('a box that opens a diagram on the way goes back to it', async ({ page }) => {
  await open(page);
  await page.locator('[data-opens=a]').click();
  await drawn(page, 'Parse');
  await page.locator('[data-opens=z]').click();
  await drawn(page, 'Plain');
  await expect(page.locator('.trail')).toHaveCount(0);
});

test('a click on the box selects it, and going in and back keeps the edits and their undo', async ({ page }) => {
  await open(page);
  await page.locator('[data-id=a]').first().click();
  await expect(page.locator('.panel')).toBeVisible();
  await drawn(page, 'Plain');
  await page.keyboard.press('ArrowRight');
  await page.locator('svg.canvas').hover({ position: { x: 900, y: 600 } });
  await page.mouse.wheel(-400, 0); // the drawing out from under the panel, the box still selected
  await page.locator('[data-opens=a]').click();
  await drawn(page, 'Parse');
  expect(await diskText(page, 'top.fdraw')).not.toBe(TOP); // saved before leaving
  await page.locator('.trail').getByRole('button', { name: 'top' }).click();
  await drawn(page, 'Plain');
  await page.keyboard.press('Control+z');
  await expect.poll(() => diskText(page, 'top.fdraw')).toBe(TOP);
});

test('the path is there after a reload', async ({ page }) => {
  await open(page);
  await page.locator('[data-opens=a]').click();
  await drawn(page, 'Parse');
  await page.waitForTimeout(600); // the copy kept in the browser is written 400 ms after a change of view
  await page.reload();
  await drawn(page, 'Parse');
  await expect(page.locator('.trail')).toHaveText('topCompile');
});

test('a box whose file is not in the folder says so', async ({ page }) => {
  await open(page);
  await page.locator('[data-opens=b]').click();
  await expect(page.getByRole('dialog')).toContainText('This box opens gone.fdraw');
  await expect(page.getByRole('dialog')).toContainText('not in the folder');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await drawn(page, 'Plain');
});

test('the panel picks which diagram a box opens', async ({ page }) => {
  await open(page);
  await page.locator('[data-id=c]').first().click();
  await page.getByLabel('File this box opens').selectOption('./parts/render.fdraw');
  await expect.poll(() => diskText(page, 'top.fdraw')).toContain('c: node "Plain" at 560,80 opens=./parts/render.fdraw');
  await page.getByRole('button', { name: 'Go to the file' }).click();
  await drawn(page, 'Draw it');
  await expect(page.locator('.trail')).toHaveText('topPlain');
});

test('a diagram opened without its folder asks for it, then goes in', async ({ page }) => {
  await openFolder(page, FILES);
  await page.getByRole('button', { name: 'Menu' }).click();
  await page.getByRole('menuitem', { name: 'Paste diagram text' }).click();
  await page.locator('.modal textarea').fill(TOP);
  await page.getByRole('button', { name: 'Open', exact: true }).click();
  await drawn(page, 'Plain');
  await page.locator('[data-opens=a]').click();
  await expect(page.getByRole('dialog')).toContainText('Only this diagram is open here');
  await page.getByRole('button', { name: 'Open folder…' }).click();
  await drawn(page, 'Parse');
});

test('Ctrl+click on the box and Ctrl+Enter go in, Alt+Left comes back one', async ({ page }) => {
  await open(page);
  await page.locator('[data-id=a]').first().click({ modifiers: ['Control'] });
  await drawn(page, 'Parse');
  await page.locator('[data-id=y]').first().click();
  await page.keyboard.press('Control+Enter');
  await drawn(page, 'Draw it');
  await expect(page.locator('.trail')).toHaveText('topCompileRender');
  await page.keyboard.press('Alt+ArrowLeft');
  await drawn(page, 'Parse');
  await expect(page.locator('.trail')).toHaveText('topCompile');
  // on a box that opens nothing, both leave it alone
  await page.locator('[data-id=x]').first().click({ modifiers: ['Control'] });
  await page.keyboard.press('Control+Enter');
  await drawn(page, 'Parse');
  await expect(page.locator('.trail')).toHaveText('topCompile');
  expect(await diskText(page, 'parts/compile.fdraw')).toBe(COMPILE);
});

test('of two copies with the same name, the folder opens the one with this text, and never guesses', async ({ page }) => {
  const box = (y: number) => `a: node "Go" at 400,${y} opens="./part.fdraw"\n`;
  await openFolder(page, { 'v1/top.fdraw': box(80), 'v1/part.fdraw': 'p: node "First" at 400,80\n', 'v2/top.fdraw': box(160), 'v2/part.fdraw': 'p: node "Second" at 400,80\n' });
  // a diagram on its own: kept in the browser under that name, with no file
  const alone = async (text: string) => {
    await page.getByRole('button', { name: 'Menu' }).click();
    await page.getByRole('menuitem', { name: 'Paste diagram text' }).click();
    await page.locator('.modal textarea').fill(text);
    await page.getByRole('button', { name: 'Open', exact: true }).click();
    await page.locator('.tab.on [role=tab]').dblclick();
    await page.locator('input.tabname').fill('top');
    await page.keyboard.press('Enter');
    await page.locator('[data-opens=a]').click();
    await page.getByRole('button', { name: 'Open folder…' }).click();
  };
  await alone(box(160));
  await drawn(page, 'Second');
  await alone(box(240)); // neither copy's text
  await expect(page.getByRole('dialog')).toContainText('more than one file it could be');
});

test('the Diagrams tab shows the tree, goes to any of them with undo kept, and finds files added since', async ({ page }) => {
  await openFolder(page, { ...FILES, 'alone.fdraw': 'l: node "By itself" at 400,80\n' });
  await page.getByLabel('Diagram', { exact: true }).selectOption('top.fdraw');
  await drawn(page, 'Plain');
  await page.getByRole('button', { name: 'Open sidebar' }).click();
  await page.getByRole('tab', { name: 'Diagrams' }).click();
  const tree = page.getByRole('navigation', { name: 'Diagrams in this folder' }), here = tree.locator('[aria-current=page]');
  await expect(tree.getByRole('button')).toHaveText(['top', 'Compile', 'Render', 'alone']);
  await expect(here).toHaveText('top');
  await page.locator('[data-id=c]').first().click();
  await page.keyboard.press('ArrowRight');
  await tree.getByRole('button', { name: 'Render' }).click(); // two levels down at once
  await drawn(page, 'Draw it');
  await expect(page.locator('.trail')).toHaveText('topCompileRender');
  await expect(here).toHaveText('Render');
  expect(await diskText(page, 'top.fdraw')).not.toBe(TOP); // saved before leaving
  await tree.getByRole('button', { name: 'alone' }).click();
  await drawn(page, 'By itself');
  await expect(here).toHaveText('alone');
  await expect(page.locator('.tab')).toHaveCount(1);
  await tree.getByRole('button', { name: 'top' }).click();
  await drawn(page, 'Plain');
  await page.locator('svg.canvas').click({ position: { x: 640, y: 600 } });
  await page.keyboard.press('Control+z');
  await expect.poll(() => diskText(page, 'top.fdraw')).toBe(TOP);
  // an agent links the one that was on its own
  await writeDisk(page, 'parts/render.fdraw', 'r: node "Draw it" at 80,80 opens="../alone.fdraw"\n');
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await expect(tree.getByRole('button')).toHaveText(['top', 'Compile', 'Render', 'Draw it']);
});

test('no Diagrams tab until a diagram links to another', async ({ page }) => {
  await openFolder(page, { 'one.fdraw': 'a: node "One" at 400,80\n', 'two.fdraw': 'b: node "Two" at 400,80\n' });
  await page.getByRole('button', { name: 'Open sidebar' }).click();
  await expect(page.getByRole('tab')).toHaveText(['Components', 'Look', 'one.fdraw']);
  await page.waitForTimeout(500); // the files have been read by now
  await expect(page.getByRole('tab', { name: 'Diagrams' })).toHaveCount(0);
  await page.locator('[data-id=a]').first().click();
  await page.getByLabel('File this box opens').selectOption('./two.fdraw');
  await page.getByRole('tab', { name: 'Diagrams' }).click();
  await expect(page.getByRole('navigation', { name: 'Diagrams in this folder' }).getByRole('button')).toHaveText(['one', 'One']);
  await page.getByLabel('File this box opens').selectOption(''); // unlinked again: Components stands in
  await expect(page.getByRole('tab', { name: 'Diagrams' })).toHaveCount(0);
  await expect(page.getByRole('tab', { name: 'Components' })).toHaveAttribute('aria-selected', 'true');
});

test('on a phone the path is under both rows of tools', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 800 });
  await open(page);
  await page.locator('[data-opens=a]').dispatchEvent('click');
  await expect(page.locator('.trail')).toHaveText('topCompile');
  const bar = (await page.locator('.toolbar').boundingBox())!, way = (await page.locator('.trail').boundingBox())!;
  expect(way.y).toBeGreaterThanOrEqual(bar.y + bar.height);
});
