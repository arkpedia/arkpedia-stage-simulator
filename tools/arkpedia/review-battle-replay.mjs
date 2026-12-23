// SPDX-License-Identifier: GPL-3.0-or-later
// Plays a stage by hand in a browser, then replays, skips, goes back and takes over, comparing every battle with the
// first one. ARKPEDIA_REVIEW_CHROME names the browser, ARKPEDIA_REVIEW_ORIGIN the running simulator.
//   node tools/arkpedia/review-battle-replay.mjs [--phone] [--out <folder>]
import puppeteer from 'puppeteer-core';
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';

const arg = name => { const i = process.argv.indexOf(name); return i > 0 ? process.argv[i + 1] : undefined; };
const origin = process.env.ARKPEDIA_REVIEW_ORIGIN ?? 'http://127.0.0.1:3187', executablePath = process.env.ARKPEDIA_REVIEW_CHROME;
if (!executablePath) throw Error('Set ARKPEDIA_REVIEW_CHROME to a Chrome executable');
const out = resolve(arg('--out') ?? '.cache/arkpedia/battle-replay'), phone = process.argv.includes('--phone');
await mkdir(out, { recursive: true });
const browser = await puppeteer.launch({ executablePath, headless: true, args: ['--use-angle=metal', '--mute-audio'] });
const page = await browser.newPage(), errors = [];
await page.setViewport(phone ? { width: 844, height: 390, hasTouch: true } : { width: 1366, height: 768 });
page.on('pageerror', error => errors.push(error.message));
await page.evaluateOnNewDocument(() => { Element.prototype.requestFullscreen = async () => {}; });
await page.goto(`${origin}/arkpedia/?stage=1-7#squad`, { waitUntil: 'domcontentloaded' });
await page.waitForSelector('#start:not(:disabled)', { timeout: 60000 });
assert.equal(await page.$eval('#replay-saved', button => button.hidden), true, 'nothing to replay yet');
const click = selector => page.$eval(selector, element => element.click());
const shot = name => page.screenshot({ path: `${out}/${name}${phone ? '-phone' : ''}.png` });
const until = (code, ...args) => page.waitForFunction(code, { timeout: 12000 }, ...args);
const bar = () => page.evaluate(() => ({ hidden: document.querySelector('.replay-bar').hidden, tick: b.tickCount, marks: document.querySelectorAll('.replay-marks i').length,
  paused: document.querySelector('#pause').getAttribute('aria-label') !== 'Pause', time: document.querySelector('.replay-time').textContent, message: document.querySelector('#battle-message').textContent,
  up: b.allyUnits.filter(u => u.alive && u.kind === 'op').map(u => u.defId) }));
const settled = async tick => { await until(tick => b.tickCount === tick && !document.querySelector('.replay-bar').classList.contains('skipping'), tick); return bar(); };
/** Deploys as a player does: a card, a tile and an arrow. */
async function deploy(id, dir) {
  await until(id => { const { rows, cols } = stage.data.stage.geometry; for (let r = 0; r < rows; r++) for (let c = 3; c < cols; c++) if (!b.placementError(id, r, c)) return true; }, id);
  const at = await page.evaluate(id => {
    const { rows, cols } = stage.data.stage.geometry, box = stage.host.getBoundingClientRect();
    for (let r = 0; r < rows; r++) for (let c = 3; c < cols; c++) if (!b.placementError(id, r, c)) {
      const p = stage.projection.project(c, r, stage.heightAt(r, c)), x = box.left + p.x, y = box.top + p.y;
      const tile = stage.pickAt(x, y);
      if (tile?.row === r && tile.col === c && !document.elementFromPoint(x, y)?.closest('button:not(.tile-hit), .command, .deployment-wrap')) return { x, y };
    }
  }, id);
  assert.ok(at, `a tile for ${id}`);
  await click(`#deployment [data-id="${id}"]`);
  await page.mouse.click(at.x, at.y);
  await until(() => !document.querySelector('.facing-picker').hidden);
  await click(`[data-facing="${dir}"]`);
  await until(id => b.bench[id].unit?.alive, id);
}
try {
  await click('#start');
  await page.waitForSelector('#pause', { timeout: 60000 });
  await page.evaluate(async () => {
    const { StageRenderer } = await import('/arkpedia/renderer.js'), { StandardBattle } = await import('/sim/arkpedia.js');
    const { render } = StageRenderer.prototype, { step } = StandardBattle.prototype;
    window.look = battle => JSON.stringify([battle.dp, battle.life, battle.units.map(u => [u.id, u.defId, u.alive, u.x, u.y, u.hp, u.skill?.sp])]);
    window.seen = new Map(); window.different = []; window.first = true;
    StageRenderer.prototype.render = function (...a) { window.stage = this; window.b = a[0]; return render.apply(this, a); };
    StandardBattle.prototype.step = function () {
      step.call(this);
      if (window.first) window.seen.set(this.tickCount, look(this));
      else if (!window.changed && seen.has(this.tickCount) && seen.get(this.tickCount) !== look(this)) window.different.push(this.tickCount);
    };
  });
  await until(() => window.b && document.querySelector('#pause'));
  assert.equal(await page.$eval('#replay', button => button.disabled), true, 'nothing to go back to yet');
  const [one, two, three] = await page.$$eval('#deployment [data-id]', buttons => buttons.map(button => button.dataset.id));
  await click('#speed'); await click('#pause');
  // A card let go where the operator may not stand goes back: nothing is chosen and time is not slowed.
  for (const place of ['a tile', 'nowhere']) {
    const [from, to] = await page.evaluate((id, place) => {
      const { rows, cols } = stage.data.stage.geometry, box = stage.host.getBoundingClientRect(), card = document.querySelector(`#deployment [data-id="${id}"]`).getBoundingClientRect(), from = [card.x + card.width / 2, card.y + card.height / 2];
      if (place === 'nowhere') return [from, [box.left + 3, box.top + box.height / 2]];
      for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) if (b.placementError(id, r, c)) {
        const p = stage.projection.project(c, r, stage.heightAt(r, c)), x = box.left + p.x, y = box.top + p.y, tile = stage.pickAt(x, y);
        if (tile?.row === r && tile.col === c && !document.elementFromPoint(x, y)?.closest('button:not(.tile-hit), .command, .deployment-wrap')) return [from, [x, y]];
      }
    }, one, place);
    await page.mouse.move(...from); await page.mouse.down(); await page.mouse.move(...to, { steps: 8 });
    await until(() => document.querySelector('.drag-ghost') && document.querySelector('#battle-board.slow-motion'));
    await page.mouse.up();
    await until(() => !document.querySelector('.drag-ghost, #battle-board.slow-motion, .facing-picker:not([hidden])') && !document.querySelector('#speed').classList.contains('slowed'));
    assert.equal(await page.evaluate(id => !!b.bench[id].unit, one), false, `let go over ${place}`);
    if (!phone) await shot(`0-let-go-${place.replace(' ', '-')}`);
  }
  await deploy(one, 'LEFT'); await deploy(two, 'LEFT');
  await until(tick => b.tickCount > tick, await page.evaluate(() => b.tickCount + 120));
  await deploy(three, 'RIGHT');
  await until(tick => b.tickCount > tick, await page.evaluate(() => b.tickCount + 90));

  // Looking back: the battle stands still where it is, with a mark for each command.
  await click('#replay');
  const end = await bar(), last = await page.evaluate(() => look(b));
  assert.deepEqual([end.hidden, end.marks, end.paused], [false, 3, true]);
  await page.evaluate(() => { window.first = false; });
  await shot('1-opened');
  await click('.replay-previous');
  await until(() => b.tickCount < window.seen.size && !document.querySelector('.replay-bar').classList.contains('skipping') && !b.bench[document.querySelectorAll('#deployment [data-id]')[2]?.dataset.id]?.unit);
  const before = await bar();
  assert.deepEqual(before.up, [one, two], 'the moment before the third operator');
  await new Promise(done => setTimeout(done, 700));
  await shot('2-previous-action');
  await click('.replay-next');
  await until(() => !document.querySelector('.replay-bar').classList.contains('skipping') && b.allyUnits.filter(u => u.alive && u.kind === 'op').length === 3);
  // Closing the replay is being back where it was opened.
  await click('.replay-close');
  await until(() => document.querySelector('.replay-bar').hidden);
  assert.equal((await bar()).tick, end.tick);
  assert.equal(await page.evaluate(() => look(b)), last);

  // Playing the replay from its start, then a command of the player's in the middle of it.
  await click('#replay');
  await page.focus('.replay-track input'); await page.keyboard.press('Home');
  assert.deepEqual((await settled(0)).up, []);
  await click('#pause');
  await until(id => b.bench[id]?.unit?.alive, two);
  await page.evaluate(() => { window.changed = true; });
  await click(`#deployment [data-id="${one}"]`);
  await until(() => document.querySelector('#retreat'));
  await click('#retreat');
  await until(() => document.querySelector('.replay-bar').hidden);
  const taken = await bar();
  assert.match(taken.message, /You are playing from/); assert.ok(!taken.up.includes(one)); assert.equal(taken.paused, false, 'the battle goes on');
  await shot('3-taken-over');

  // The longer run it came from is still there.
  await click('#settings'); await click('#replay-earlier');
  await page.evaluate(() => { window.changed = false; });
  await page.focus('.replay-track input'); await page.keyboard.press('End');
  const whole = await settled(end.tick);
  assert.equal(await page.evaluate(() => look(b)), last);
  assert.match(whole.message, /recorded run ends here/);
  await shot('4-earlier-run');

  // To the end of the battle, whose result offers the replay.
  await click('#pause');
  await until(tick => document.querySelector('.replay-bar').hidden && b.tickCount > tick + 10, end.tick);
  await page.evaluate(() => { window.changed = true; while (!b.finished) b.step(); });
  await until(() => document.querySelector('#replay-result'));
  await shot('5-result');
  const finish = await page.evaluate(() => [b.tickCount, b.killed, b.life]);
  await click('#replay-result');
  await until(() => !document.querySelector('.result') && b.tickCount < 60);
  await page.focus('.replay-track input'); await page.keyboard.press('End');
  await settled(finish[0]);
  assert.deepEqual(await page.evaluate(() => [b.tickCount, b.killed, b.life]), finish);
  assert.equal(await page.$('.result'), null, 'the result waits until the replay is closed');
  await until(() => stage.views.size > 5);
  assert.ok(await page.evaluate(() => [...stage.views.values()].every(view => view.actor.mode !== 'deploy')), 'nobody enters again after a skip');
  await shot('8-finished');
  await click('.replay-close');
  await until(() => document.querySelector('.result'));

  // Back at the squad, and after a reload, the run is offered again.
  await click('#back');
  await until(() => !document.querySelector('.workspace') && !document.querySelector('#replay-saved').hidden);
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForSelector('#replay-saved:not([hidden])', { timeout: 60000 });
  await page.waitForSelector('#start:not(:disabled)', { timeout: 60000 });
  await shot('6-squad');
  await click('#replay-saved');
  await until(() => document.querySelector('.replay-bar') && !document.querySelector('.replay-bar').hidden);
  assert.equal(await page.$$eval('.replay-marks i', marks => marks.length), 3);
  await shot('7-saved');
  assert.deepEqual([await page.evaluate(() => window.different ?? []), errors], [[], []]);
  console.log('replay reviewed', out);
} catch (error) {
  await shot('failed'); console.error('page errors', errors, 'different ticks', await page.evaluate(() => window.different?.slice(0, 5))); throw error;
} finally {
  // Chrome sometimes keeps its connection open after the last battle; the review is done either way.
  await Promise.race([browser.close(), new Promise(done => setTimeout(done, 3000))]);
  browser.process()?.kill();
}
process.exit();
