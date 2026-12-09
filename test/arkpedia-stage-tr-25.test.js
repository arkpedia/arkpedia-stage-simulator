// SPDX-License-Identifier: GPL-3.0-or-later
// TR-25: the level's hidden Withered Altar (`trap_161_lrcage`) is placed at (4,5) when its wave action switches it
// on; killing it releases its Withering Beacon, as the reviewed altar runtime does for player-placed altars.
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

test('TR-25 places its Withered Altar by script; killing it releases the beacon', async () => {
  const stage = await load('tr-25');
  const placed = stage.devices.find(d => d.key === 'trap_161_lrcage');
  assert.deepEqual([placed.row, placed.col, placed.hidden, placed.scheduledActivation], [4, 5, true, true]);
  assert.equal(placed.altar.hp, 2000);
  const b = new StandardBattle({ ...mvp, stage, enemies: { ...mvp.enemies, ...stage.enemies } }, { operators: [] }, { seed: 1 });
  b.life = 99; b.autoFinish = false;
  const altar = () => b.enemies.find(e => e.alive && e.def?.key === 'trap_161_lrcage');
  b.step();
  assert.equal(altar(), undefined, 'the altar waits for its action');
  assert.ok(until(b, () => altar(), 40), 'its wave action places it');
  const unit = altar();
  assert.deepEqual([unit.y, unit.x, b.time >= 29.9], [4, 5, true]);
  const beacons = () => b.enemies.filter(e => e.alive && e !== unit && e.def?.key === 'enemy_1421_lrchld' && e.y === 4 && Math.round(e.x) === 5).length;
  b.kill(unit);
  assert.ok(until(b, () => beacons() === 1, b.time + 1), 'the beacon arrives where the altar stood');
  assert.deepEqual(b.errors, []);
});
