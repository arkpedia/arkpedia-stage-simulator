// SPDX-License-Identifier: GPL-3.0-or-later
// A stage may own its squad (1-2 is the first). The battle must use exactly
// those builds even when the caller passes different selections.
import test from 'node:test';
import assert from 'node:assert/strict';
import stage from '../data/arkpedia-stage-1-2.json' with { type: 'json' };
import mvp from '../data/arkpedia-mvp.json' with { type: 'json' };
import { fixedSquadBuilds, recordFor } from '../shared/arkpedia/loadout.js';
import { StandardBattle, stageAdapter } from '../server/sim/arkpedia.js';

const data = () => ({ ...structuredClone(mvp), stage, enemies: { ...mvp.enemies, ...stage.enemies } });

test('1-2 carries its eight fixed builds with the level-file fields', () => {
  assert.equal(stage.fixedSquad.length, 8);
  assert.equal(stageAdapter(stage).fixedSquad.length, 8);
  const builds = fixedSquadBuilds(data());
  assert.deepEqual(builds.map(build => build.id), stage.fixedSquad.map(entry => entry.unit_id));
  for (const [i, build] of builds.entries()) {
    assert.equal(build.elite, stage.fixedSquad[i].elite);
    assert.equal(build.level, stage.fixedSquad[i].level);
    assert.equal(build.skillRank, stage.fixedSquad[i].skill_level);
    assert.equal(build.potential, stage.fixedSquad[i].potential + 1);
  }
});
test('the battle uses the fixed squad even when the selection is empty', () => {
  const battle = new StandardBattle(data(), { operators: [] });
  battle.setViewport('fullscreen-workspace');
  assert.deepEqual(Object.keys(battle.bench), stage.fixedSquad.map(entry => entry.unit_id));
  for (let i = 0; i < 300 && !battle.finished; i++) battle.step();
  assert.deepEqual(battle.errors, []);
});

test('the final fixed-squad potential rank discounts deployment costs', () => {
  const liveCosts = new Map([
    ['char_123_fang', 8],
    ['char_122_beagle', 16],
    ['char_121_lava', 28],
  ]);
  const context = data();
  context.stage = { ...stage, fixedSquad: stage.fixedSquad
    .filter(entry => liveCosts.has(entry.unit_id))
    .map(entry => ({ ...entry, elite: 1, level: 55, potential: 5 })) };
  const builds = fixedSquadBuilds(context);
  assert.equal(builds.length, liveCosts.size);
  for (const build of builds) {
    assert.equal(build.potential, 6);
    assert.equal(recordFor(build, context).stats.cost, liveCosts.get(build.id));
  }
});
