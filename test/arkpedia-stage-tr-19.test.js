// SPDX-License-Identifier: GPL-3.0-or-later
// TR-19: the level's hidden Demolition Device (`trap_045_dublst#1`) goes off when its wave action switches it on, and
// the hidden Demolition Device card (`trap_045_dublst#2`) arrives when its action names the alias.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import mvp from '../data/arkpedia-mvp.json' with { type: 'json' };
import { createStageLibraryLoader } from '../shared/arkpedia/stage-library.js';
import { StandardBattle } from '../server/sim/arkpedia.js';

const manifest = JSON.parse(await readFile(new URL('../data/arkpedia-library.json', import.meta.url)));
const loader = createStageLibraryLoader(async url => new Response(await readFile(new URL(`..${url}`, import.meta.url))));
const load = id => { const entry = manifest.stages.find(s => s.id === id); assert.equal(entry?.availability, 'available', id); return loader.load(entry); };
const until = (b, pred, limit) => { while (!b.finished && b.time < limit && !pred()) b.step(); return pred(); };

test('TR-19 places its Demolition Device by script, which topples a Tattered Pillar, then hands over the card', async () => {
  const stage = await load('tr-19');
  const placed = stage.devices.find(d => d.key === 'trap_045_dublst');
  assert.deepEqual([placed.row, placed.col, placed.direction, placed.hidden, placed.scheduledActivation], [3, 3, 'RIGHT', true, true]);
  assert.equal(placed.blast.damage, 2000);
  const b = new StandardBattle({ ...mvp, stage, enemies: { ...mvp.enemies, ...stage.enemies } }, { operators: [] }, { seed: 1 });
  b.life = 99; b.autoFinish = false;
  const pillars = () => b.enemies.filter(e => e.alive && e.mem.stageUnitDevice?.pillar).length;
  b.step();
  const before = pillars();
  assert.ok(before > 0, 'the level stands its pillars');
  const d = b.mvpStageDevices.find(x => x.blast);
  assert.equal(d.active, false);
  assert.equal(b.mvpStageTokens.get('trap_045_dublst'), 0, 'the card is hidden');
  assert.ok(until(b, () => d.active, 60), 'its wave action switches it on');
  assert.ok(until(b, () => pillars() < before, b.time + 5), 'the blast topples a pillar');
  assert.ok(until(b, () => b.mvpStageTokens.get('trap_045_dublst') === 1, 90), 'the aliased card arrives');
  assert.deepEqual(b.errors, []);
});
