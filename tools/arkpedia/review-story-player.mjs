// SPDX-License-Identifier: GPL-3.0-or-later
// Run against the regular player and its real catalogues, with an isolated browser profile.
import assert from 'node:assert/strict';
import puppeteer from 'puppeteer-core';

const executablePath = process.env.ARKPEDIA_REVIEW_CHROME;
if (!executablePath) throw Error('Set ARKPEDIA_REVIEW_CHROME to the Chrome executable.');
const origin = process.env.ARKPEDIA_REVIEW_ORIGIN ?? 'http://127.0.0.1:3182';
const browser = await puppeteer.launch({ executablePath, headless: true, args: ['--enable-unsafe-swiftshader'] });
try {
  const page = await browser.newPage(), errors = [], requests = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('request', request => requests.push(new URL(request.url()).pathname));
  await page.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true });
  await page.goto(new URL('/arkpedia/', origin).href, { waitUntil: 'domcontentloaded' });
  const tap = async selector => { await page.waitForSelector(selector, { visible: true }); await page.tap(selector); };
  await page.waitForSelector('#start:not(:disabled)');
  assert.equal(await page.$eval('h1', e => e.textContent), '0-1 Collapse');
  assert.ok(!requests.some(path => path.startsWith('/vendor/') || path.endsWith('/renderer.js')));
  assert.equal(await page.$('#roster button'), null);
  await tap('#start');
  await tap('#portrait-play');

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
  await tap('#start');
  await tap('#portrait-play');
  await tap('#pause');
  await page.waitForFunction(() => document.querySelector('#battle-time').textContent !== '0:00');
  await tap('#settings');
  await tap('#restart');
  assert.equal(await page.$eval('#battle-time', e => e.textContent), '0:00');
  assert.deepEqual(errors, []);
  console.log('Portrait touch · 0-1 cleared 11/11 with zero escapes · 0-2 opened and restarted.');
} finally {
  await browser.close();
}
