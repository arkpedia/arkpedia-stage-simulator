// SPDX-License-Identifier: GPL-3.0-or-later
// A Roadblock the player places on an enemy's way makes it take the open detour; anywhere else it changes nothing.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { StandardBattle } from '../server/sim/arkpedia.js';
import { createStageLibraryLoader } from '../shared/arkpedia/stage-library.js';
import { defaultBuild } from '../shared/arkpedia/loadout.js';
import { pathFillers } from '../shared/arkpedia/stage-path.js';

const json = async path => JSON.parse(await readFile(new URL(`../data/${path}`, import.meta.url)));
const mvp = await json('arkpedia-mvp.json'), manifest = await json('arkpedia-library.json');
const loader = createStageLibraryLoader(async url => new Response(await readFile(new URL(`..${url}`, import.meta.url))));
const crate = 'trap_001_crate';
async function tr8() {
  const stage = await loader.load(manifest.stages.find(s => s.id === 'tr-8'));
  return () => new StandardBattle({ ...mvp, stage, enemies: { ...mvp.enemies, ...stage.enemies } },
    { operators: [defaultBuild(mvp.operators.char_151_myrtle)] }, { seed: 1 });
}
/** Lane 1 is killed on sight; returns the first right-lane Soldier's walk, sampled every tick. */
function walk(b, { place = null, retreatAt = Infinity } = {}) {
  let placed = null, body = null; const at = [];
  while (!b.finished && b.time < 90) {
    b.life = 1;
    for (const e of b.enemies) if (e.alive && e.spawnY !== 1) b.kill(e);
    if (place && !placed && !b.tokenPlacementError(crate, ...place)) placed = b.deployToken(crate, ...place);
    if (placed?.alive && b.time >= retreatAt) b._remove(placed, 'retreat', null, true);
    b.step();
    body ??= b.enemies.find(e => e.alive && e.spawnY === 1);
    if (body && !body.alive) break;
    if (body) at.push([+body.x.toFixed(3), +body.y.toFixed(3)]);
  }
  assert.deepEqual(b.errors, []);
  return { at, placed, tiles: new Set(at.map(([x, y]) => `${Math.round(y)},${Math.round(x)}`)) };
}

test('TR-8: the Soldier walks round a Roadblock on its way and leaves it whole', async () => {
  const make = await tr8(), open = walk(make()), blocked = walk(make(), { place: [2, 6] });
  assert.ok(open.tiles.has('2,6') && !open.tiles.has('3,1'), 'short way when open');
  assert.ok(!blocked.tiles.has('2,6') && blocked.tiles.has('3,1'), 'detour when blocked');
  assert.equal(blocked.placed.hp, 100);
});

test('TR-8: a Roadblock off its way leaves the walk unchanged, and a retreated one reopens the short way', async () => {
  const make = await tr8(), open = walk(make());
  assert.deepEqual(walk(make(), { place: [4, 2] }).at, open.at);
  const reopened = walk(make(), { place: [2, 6], retreatAt: 35 });
  assert.ok(reopened.tiles.has('2,6') && !reopened.tiles.has('3,1'));
});

test('only tiles the level does not name are fillers', () => {
  const p = (row, col) => ({ position: { row, col } }), path = { points: [[0, 0], [1, 0], [2, 0], [2, 1], [2, 2]] };
  assert.deepEqual(pathFillers({ checkpoints: [p(0, 2)] }, path), [false, true, false, true, false]);
  assert.deepEqual(pathFillers({ checkpoints: [p(5, 5)] }, path), [false, false, false, false, false]);
});
