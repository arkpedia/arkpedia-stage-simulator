// SPDX-License-Identifier: GPL-3.0-or-later
// 6-17 is a training level (characterLimit 0): the player places nothing, and the level's script activates Amiya,
// Blaze and Greythroat at 1, 7 and 13 seconds. The unit limit gates player placements only, never those activations.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import mvp from '../data/arkpedia-mvp.json' with { type: 'json' };
import { createStageLibraryLoader } from '../shared/arkpedia/stage-library.js';
import { StandardBattle } from '../server/sim/arkpedia.js';

const manifest = JSON.parse(await readFile(new URL('../data/arkpedia-library.json', import.meta.url)));
const loader = createStageLibraryLoader(async url => new Response(await readFile(new URL(`..${url}`, import.meta.url))));
const load = id => { const entry = manifest.stages.find(s => s.id === id); assert.equal(entry?.availability, 'available', id); return loader.load(entry); };

test('6-17 scripted operators deploy past a zero unit limit', async () => {
  const stage = await load('6-17');
  const b = new StandardBattle({ ...mvp, stage, operators: { ...mvp.operators, ...stage.operators }, enemies: { ...mvp.enemies, ...stage.enemies } },
    { operators: [] }, { seed: 1 });
  b.setViewport('fullscreen-workspace');
  assert.equal(b.unitLimit, 0);
  while (!b.finished && b.time < 20) b.step();
  const placed = b.allyUnits.filter(u => u.alive && u.kind === 'op').map(u => u.defId).sort();
  assert.deepEqual(placed, ['char_002_amiya', 'char_017_huang', 'char_367_swllow']);
  assert.deepEqual(b.errors, []);
});
