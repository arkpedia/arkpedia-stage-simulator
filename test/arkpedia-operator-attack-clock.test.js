// SPDX-License-Identifier: GPL-3.0-or-later
import test from 'node:test';
import assert from 'node:assert/strict';
import mvp from '../data/arkpedia-mvp.json' with {type:'json'};
import clocks from '../data/arkpedia-operator-attack-clocks.json' with {type:'json'};
import { StandardBattle } from '../server/sim/arkpedia.js';
import { defaultBuild } from '../shared/arkpedia/loadout.js';
import { attackReleaseDelay } from '../server/sim/content/arkpedia-operator-attack-clock.js';

const VANILLA = 'char_240_wyvern';

function firstHitDelay(nativeCombat) {
  const b = new StandardBattle(mvp, {operators:[defaultBuild(mvp.operators[VANILLA])]}, {nativeCombat});
  b.setViewport('fullscreen-workspace');
  b.addDp('arkpedia', 99);
  const u = b.deployOperator(VANILLA, 2, 7, 'RIGHT');
  const deployed = b.time;
  if (nativeCombat) {
    // Born state: no attack until the deployment clip has played.
    assert.equal(b.isUnitInBornState(u), true);
    while (b.isUnitInBornState(u)) b.step();
    assert.ok(Math.abs(b.time - deployed - mvp.sd.models[`operator/${VANILLA}/default/front`].animations.Start) <= 1 / 30);
  }
  const target = b.spawnEnemy('enemy_1007_slime', {pos:[2,7]});
  Object.assign(target.base, {maxHp:100000, def:0}); target.markDirty(); target.hp = target.s.maxHp;
  const start = b.time;
  while (target.hp === target.s.maxHp && b.time < start + 5) b.step();
  assert.deepEqual(b.errors, []);
  return { delay: b.time - start, unit: u };
}

test('native playback scale follows the attack interval and the ability cap', () => {
  const clock = {duration: 1, hit: .5, maxAnimScale: 1.1};
  assert.equal(attackReleaseDelay(clock, 1), .5);
  assert.equal(attackReleaseDelay(clock, .5), .25);          // faster attacks speed the clip up
  assert.equal(attackReleaseDelay(clock, 3), .5 * 1.1);       // slower attacks stretch it only to the cap
  assert.equal(attackReleaseDelay({...clock, maxAnimScale: -1}, 3), 1.5); // no cap
  assert.equal(attackReleaseDelay(clock, .01), .5 * .1);      // native floor of 0.1
});

test('a regular operator releases its normal attack at the OnAttack event in native combat', () => {
  const clock = clocks.clocks[VANILLA];
  const { delay, unit } = firstHitDelay(true);
  const expected = attackReleaseDelay(clock, unit.s.interval);
  assert.ok(expected > .5, 'Vanilla swings for most of a second before the hit');
  assert.ok(delay >= expected && delay - expected <= 3 / 30,
    `first hit after ${delay}s, expected ${expected}s`);
});

test('a newly deployed operator does not attack during its deployment clip in native combat', () => {
  const b = new StandardBattle(mvp, {operators:[defaultBuild(mvp.operators[VANILLA])]}, {nativeCombat:true});
  b.setViewport('fullscreen-workspace');
  b.addDp('arkpedia', 99);
  const target = b.spawnEnemy('enemy_1007_slime', {pos:[2,7]});
  Object.assign(target.base, {maxHp:100000, def:0}); target.markDirty(); target.hp = target.s.maxHp;
  const u = b.deployOperator(VANILLA, 2, 7, 'RIGHT');
  const start = b.time;
  while (target.hp === target.s.maxHp && b.time < start + 5) b.step();
  const born = mvp.sd.models[`operator/${VANILLA}/default/front`].animations.Start;
  assert.ok(b.time - start >= born + attackReleaseDelay(clocks.clocks[VANILLA], u.s.interval) - 1e-6);
});

test('a controller that releases its own hit through forceAttack is not delayed a second time in native combat', () => {
  // Shu's controller plays Attack_1 and accepts the release only inside its forceAttack call.
  const SHU = 'char_2025_shu';
  const b = new StandardBattle(mvp, {operators:[defaultBuild(mvp.operators[SHU])]}, {nativeCombat:true});
  b.setViewport('fullscreen-workspace');
  b.addDp('arkpedia', 99);
  const u = b.deployOperator(SHU, 2, 7, 'RIGHT');
  const target = b.spawnEnemy('enemy_1007_slime', {pos:[2,7]});
  Object.assign(target.base, {maxHp:100000, def:0, atk:0}); target.markDirty(); target.hp = target.s.maxHp;
  const start = b.time;
  while (target.hp === target.s.maxHp && b.time < start + 10) b.step();
  assert.ok(target.hp < target.s.maxHp, 'Shu hits the enemy she blocks');
  assert.equal(u.profile.windup(b, u), 0);
  assert.deepEqual(b.errors, []);
});

test('legacy combat keeps the immediate release', () => {
  assert.ok(firstHitDelay(false).delay <= 2 / 30);
});

test('a regular enemy deals its normal attack at its clip wind-up after the swing starts in native combat', async () => {
  const { attackStand } = await import('../server/sim/ai.js');
  for (const nativeCombat of [true, false]) {
    const b = new StandardBattle(mvp, {operators:[defaultBuild(mvp.operators[VANILLA])]}, {nativeCombat});
    b.setViewport('fullscreen-workspace');
    b.addDp('arkpedia', 99);
    const u = b.deployOperator(VANILLA, 2, 7, 'RIGHT');
    Object.assign(u.base, {maxHp:100000, atk:0}); u.markDirty(); u.hp = u.s.maxHp;
    const enemy = b.spawnEnemy('enemy_1007_slime', {pos:[2,7]});
    // Legacy combat has no default clip: the strike is immediate there.
    const wind = attackStand(enemy).wind;
    assert.equal(wind > 0, nativeCombat, 'native combat reads the prefab clip');
    const start = b.time;
    while (u.hp === u.s.maxHp && b.time < start + 5) b.step();
    const delay = b.time - start;
    if (nativeCombat) assert.ok(delay >= wind && delay - wind <= 3 / 30, `first enemy hit after ${delay}s, wind-up ${wind}s`);
    else assert.ok(delay <= 2 / 30, `legacy first enemy hit after ${delay}s`);
    assert.deepEqual(b.errors, []);
  }
});
