// SPDX-License-Identifier: GPL-3.0-or-later
// Stage-only operators (Sharp, Pith, Touch, Stormeye, Raidian; 15-19 and 16-18) are imported from character_table,
// whose phases name a rangeId. The battle reads phase.rangeGrid, so the importer resolves it; without it these
// operators fought with a two-tile fallback range.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import mvp from '../data/arkpedia-mvp.json' with { type: 'json' };
import support from '../data/arkpedia-support-operators.json' with { type: 'json' };
import { createStageLibraryLoader } from '../shared/arkpedia/stage-library.js';
import { StandardBattle } from '../server/sim/arkpedia.js';

const manifest = JSON.parse(await readFile(new URL('../data/arkpedia-library.json', import.meta.url)));
const loader = createStageLibraryLoader(async url => new Response(await readFile(new URL(`..${url}`, import.meta.url))));

test('every support operator phase carries its resolved range grid', () => {
  for (const [id, op] of Object.entries(support.operators))
    for (const phase of op.phases) assert.ok(Array.isArray(phase.rangeGrid) && phase.rangeGrid.length, `${id} ${phase.rangeId}`);
  // Stormeye E2 is range 3-3: three rows, four columns forward.
  assert.equal(support.operators.char_511_asnipe.phases[2].rangeGrid.length, 12);
});

test('15-19 Stormeye fights with her 3-3 range, not the two-tile fallback', async () => {
  const stage = await loader.load(manifest.stages.find(s => s.id === '15-19'));
  const b = new StandardBattle({ ...mvp, stage, operators: { ...mvp.operators, ...stage.operators }, enemies: { ...mvp.enemies, ...stage.enemies } },
    { operators: [] }, { seed: 1 });
  assert.equal(b.data.getChess('char_511_asnipe').rangeGrid.length, 12);
  assert.equal(b.data.getChess('char_508_aguard').rangeGrid.length, 2);
});
