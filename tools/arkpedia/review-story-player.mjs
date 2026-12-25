// SPDX-License-Identifier: GPL-3.0-or-later
// Run against the regular player and its real catalogues, with an isolated browser profile.
import assert from 'node:assert/strict';
import puppeteer from 'puppeteer-core';

const executablePath = process.env.ARKPEDIA_REVIEW_CHROME;
if (!executablePath) throw Error('Set ARKPEDIA_REVIEW_CHROME to the Chrome executable.');
const origin = process.env.ARKPEDIA_REVIEW_ORIGIN ?? 'http://127.0.0.1:3182';
// A static build under a path: ARKPEDIA_REVIEW_PATH=/stage-simulator/. Nothing may then be asked of the host outside it.
const pagePath = process.env.ARKPEDIA_REVIEW_PATH ?? '/arkpedia/', base = pagePath === '/arkpedia/' ? '/' : pagePath;
const browser = await puppeteer.launch({ executablePath, headless: true, args: ['--enable-unsafe-swiftshader'] });
try {
  const page = await browser.newPage(), errors = [], requests = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('request', request => requests.push(new URL(request.url()).pathname));
  page.on('response', response => {
    const url = new URL(response.url());
    // (A blob: address made in the page has the page's origin.)
    if (url.protocol !== 'blob:' && url.origin === new URL(origin).origin && (response.status() >= 400 || !url.pathname.startsWith(base))) errors.push(`${response.status()} ${url.pathname}`);
  });
  const phone = { isMobile: true, hasTouch: true };
  const portrait = { ...phone, width: 390, height: 844 };
  const landscape = { ...phone, width: 844, height: 390 };
  await page.setViewport(portrait);
  await page.goto(new URL(pagePath, origin).href, { waitUntil: 'domcontentloaded' });
  const tap = async selector => { await page.waitForSelector(selector, { visible: true }); await page.tap(selector); };
  // Without a stage in the address the page opens on the episodes: episode, operation, squad.
  await tap('.ep-tile[href="#ep-3"]');
  await tap('.op-card[data-stage="3-6"]');
  await page.waitForFunction(() => document.querySelector('#op-detail h3')?.textContent === 'Decision');
  await tap('.flow-step[data-step="episode"]');
  await tap('.ep-tile[href="#ep-0"]');
  await page.waitForFunction(() => document.querySelector('#op-detail h3')?.textContent === 'Collapse');
  // A press on the chosen operation goes on to its squad, as the button in the step bar does.
  assert.ok(await page.$eval('#flow-next', link => !link.hidden && link.hash === '#squad'));
  await tap('.op-card[data-stage="0-1"]');
  await page.waitForSelector('#start:not(:disabled)', { visible: true });
  assert.equal(await page.$eval('h1', e => e.textContent), '0-1 Collapse');
  assert.ok(!requests.some(path => path.includes('/vendor/') || path.endsWith('/renderer.js')));
  assert.equal(await page.$('#roster button'), null);
  async function editOperator(id) {
    await tap(`.roster-item[data-id="${id}"]`);
    await page.waitForSelector('#toggle');
  }
  await tap('#edit-squad');
  // A synthetic export: one owned operator at its own level, and only that one listed.
  await tap('#account-open');
  await page.click('.account-paste summary');
  const build = (elite, level) => ({ elite, level, skillLevel: 4, masteries: {}, potential: 2, trust: 60 });
  await page.$eval('#account-text', (box, text) => { box.value = text; }, JSON.stringify({ kind: 'arkpedia-backup', version: 1,
    stores: { arkpediaAccount: { doctor: 'Synthetic', operatorBuilds: { Exusiai: build(1, 40) } } } }));
  await tap('#account-read');
  await page.waitForSelector('.account-owned');
  await tap('#account-close');
  assert.deepEqual(await page.$$eval('.roster-cell:not([hidden])', cells => cells.map(c => [c.dataset.cell, c.querySelector('.roster-build').textContent])),
    [['char_103_angel', 'E1 40']]);
  assert.ok(!(await page.evaluate(() => JSON.stringify({ ...localStorage }))).includes('Synthetic'));
  await tap('#account-open');
  await tap('#account-remove');
  await tap('#account-close');
  // Typing: the first match joins on Enter, and the box is ready for the next name.
  await tap('#roster-search');
  await page.keyboard.type('exu');
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => document.querySelector('#squad-strip').textContent.includes('Exusiai'));
  assert.equal(await page.evaluate(() => getSelection().toString() || document.activeElement.value.slice(document.activeElement.selectionStart, document.activeElement.selectionEnd)), 'exu');
  await page.keyboard.press('Backspace');
  await tap('.roster-quick[data-quick="char_103_angel"]');
  await editOperator('char_210_stward');
  await tap('#toggle');
  await editOperator('char_122_beagle');
  await page.$eval('#trust', input => {
    input.value = '42';
    input.dispatchEvent(new Event('change', { bubbles: true }));
  });
  await page.select('#support', 'char_002_amiya');
  await tap('#edit-squad');
  const squadNames = () => page.$$eval('#squad-strip .squad-chip span', els => els.map(el => el.textContent));
  const prepared = await squadNames();
  assert.ok(!prepared.includes('Steward') && prepared.includes('Amiya'));
  await tap('#start');
  await page.waitForSelector('#orientation-gate:not([hidden])');
  assert.equal(await page.$('#battle-board'), null);
  assert.ok(!requests.some(path => path.startsWith('/vendor/') || path.endsWith('/renderer.js')));
  await tap('#portrait-exit');
  assert.equal(await page.$eval('#start', button => button === document.activeElement), true);
  await tap('#start');
  await page.setViewport(landscape);
  await page.waitForSelector('#pause');

  async function deploy(id, tile, facing) {
    await tap(`#deployment button[data-id="${id}"]`);
    await tap(`.tile-hit[aria-label="${tile}"]`);
    await tap(`button[data-facing="${facing}"]`);
  }
  async function runUntilDp(cost) {
    await tap('#pause');
    await page.waitForFunction(n => Number(document.querySelector('#dp-count').textContent) >= n, { timeout: 60000 }, cost);
    await tap('#pause');
  }
  const fang = '#deployment button[data-id="char_123_fang"]';
  await tap(fang);
  await tap('.tile-hit[aria-label="Ground tile, row 4, column 2"]');
  await page.waitForSelector('.facing-picker:not([hidden])');
  await page.setViewport(portrait);
  await page.waitForSelector('#orientation-gate:not([hidden])');
  assert.equal(await page.$eval('.battle-content', el => el.inert), true);
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('Enter');
  await page.setViewport(landscape);
  await page.waitForSelector('#orientation-gate[hidden]');
  assert.equal(await page.$eval('.facing-picker', picker => picker.hidden), true);
  assert.equal(await page.$eval('#dp-count', el => el.textContent), '10');

  await deploy('char_123_fang', 'Ground tile, row 4, column 2', 'RIGHT');
  await tap('#speed');
  await runUntilDp(11);
  await deploy('char_124_kroos', 'Raised tile, row 5, column 4', 'DOWN');
  await runUntilDp(15);
  await deploy('char_208_melan', 'Ground tile, row 3, column 7', 'RIGHT');
  await tap('#routes');
  await tap('#pause');
  await page.waitForSelector('.result', { timeout: 120000 });
  assert.equal(await page.$eval('.result h2', e => e.textContent), 'Stage cleared');
  assert.match(await page.$eval('.result .help', e => e.textContent), /11 enemies defeated · 0 escaped/);

  await Promise.all([page.waitForNavigation({ waitUntil: 'domcontentloaded' }), tap('.next-mission')]);
  await page.waitForSelector('#start:not(:disabled)');
  assert.equal(await page.$eval('h1', e => e.textContent), '0-2 Protection');
  assert.deepEqual(await squadNames(), prepared);
  await tap('#edit-squad');
  await editOperator('char_122_beagle');
  assert.equal(await page.$eval('#trust', input => input.value), '42');
  assert.equal(await page.$eval('#support', select => select.value), 'char_002_amiya');
  await tap('#edit-squad');
  await tap('#start');
  await page.waitForSelector('#pause');
  await tap('#speed');
  await tap('#pause');
  await page.waitForFunction(() => document.querySelector('#battle-time').textContent !== '0:00');
  await page.setViewport(portrait);
  await page.waitForSelector('#orientation-gate:not([hidden])');
  await page.keyboard.press('Space');
  const readClock = () => page.$eval('#battle-time', el => el.textContent);
  await page.setViewport(landscape);
  await page.waitForSelector('#orientation-gate[hidden]');
  assert.equal(await page.$eval('#pause', el => el.getAttribute('aria-label')), 'Resume');
  assert.equal(await page.$eval('#speed', el => el.textContent), '2×');
  const saved = await readClock();
  await new Promise(resolve => setTimeout(resolve, 1100));
  assert.equal(await readClock(), saved);
  await tap('#pause');
  await page.waitForFunction(t => document.querySelector('#battle-time').textContent !== t, {}, saved);
  await tap('#settings');
  await tap('#restart');
  assert.equal(await page.$eval('#battle-time', e => e.textContent), '0:00');
  await tap('#settings');
  await tap('#exit');
  await page.setViewport({ width: 820, height: 1180 });
  await page.waitForSelector('#start:not(:disabled)');
  await page.click('#start');
  await page.waitForSelector('#orientation-gate:not([hidden])');
  assert.equal(await page.$('#battle-board'), null);
  await page.keyboard.press('Tab');
  await page.keyboard.press('Enter');
  await page.waitForSelector('#orientation-gate[hidden]');
  assert.deepEqual(errors, []);
  console.log('Landscape touch · 0-1 cleared 11/11 with zero escapes · 0-2 rotated, resumed and restarted · portrait touch and desktop play gated.');
} finally {
  await browser.close();
}
