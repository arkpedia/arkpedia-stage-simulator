// SPDX-License-Identifier: GPL-3.0-or-later
// Enemies that turn into something else: Decode Basis (chapter 15) and the Tombkeeper Grotesques (chapter 9).
// The evidence for each number is in docs/ENEMY-TRANSFORMS-REVIEW.md.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { spawnAny, ENEMY_RECORDS } from './helpers/enemyHarness.js';
import { DECODE_CHANGE, STATUE_RISE, decodeBasisParams } from '../shared/arkpedia/enemy-transform-features.js';

const enemy = (h, key) => h.b.units.find(u => u.side === 'enemy' && u.defId === key);
const come = (key, options = {}) => { const h = spawnAny(key, { seconds: .1, units: [], ...options }); h.b.autoFinish = false; return { h, e: enemy(h, key), base: { ...enemy(h, key).s } }; };
const strike = (h, e, type, times = 1, amount = 1e6) => { for (let i = 0; i < times; i++) h.b.dealDamage(null, e, { amount, type, sourceless: true }); };
const BASIS = ['enemy_10081_mpplai', 'enemy_10081_mpplai_2'], STATUES = ['enemy_1172_dugago', 'enemy_1172_dugago_2'];
const formsOf = key => decodeBasisParams({ talents: ENEMY_RECORDS.enemies[key].levels[0].talents }).forms;
const near = (a, b, why) => assert.ok(Math.abs(a - b) < 1e-6, `${why}: ${a}, not ${b}`);

for (const key of BASIS) {
  test(`${key}: as it comes it takes no damage and does not attack`, () => {
    const { h, e } = come(key), hp = e.hp;
    strike(h, e, 'phys', 3); strike(h, e, 'arts', 3); strike(h, e, 'true', 9);
    assert.equal(e.hp, hp); assert.ok(e.alive); assert.equal(e.profile.noAttack, true); assert.equal(e.mem.enemyPhase, 'Default');
    assert.ok(!e.mem.enemyCast);
  });
  for (const [type, form, skill, phase] of [['phys', 'fuchou', 'ChangeToB', 'ModeB'], ['arts', 'shushi', 'ChangeToD', 'ModeD']]) test(`${key}: four ${type} hits make it ${form}, two seconds later`, () => {
    const { h, e, base } = come(key), own = formsOf(key)[form], at = h.b.time;
    strike(h, e, type, 4);
    assert.equal(e.mem.enemyCast.name, skill); assert.equal(e.profile.noAttack, true); assert.ok(e.s.flags.invulnerable && e.s.flags.noMove);
    h.run(DECODE_CHANGE - .1); assert.equal(e.mem.enemyPhase, 'Default'); strike(h, e, 'true'); assert.ok(e.alive);
    h.run(.2); assert.equal(e.mem.enemyPhase, phase); assert.equal(e.mem.enemyCast, null); assert.ok(h.b.time >= at + DECODE_CHANGE);
    // What the record holds is added to what the enemy is.
    near(e.s.atk, base.atk + own.atk, 'ATK'); near(e.s.def, base.def + own.def, 'DEF'); near(e.s.res, base.res + own.res, 'RES');
    near(e.s.maxHp, base.maxHp + own.hp, 'HP'); near(e.s.moveSpeed, base.moveSpeed + own.move, 'speed'); near(e.s.bat, base.bat + own.bat, 'attack time');
    assert.equal(e.s.massLevel, base.massLevel + own.mass);
    assert.ok(e.s.moveSpeed > 0 && e.s.maxHp > 0);
    assert.deepEqual([e.profile.noAttack, e.profile.melee, e.profile.dmgType, e.profile.maxTargets], form === 'fuchou' ? [false, true, 'phys', 1] : [false, false, 'arts', 2]);
    const hp = e.hp; strike(h, e, 'true', 1, 100); assert.equal(e.hp, hp - 100); strike(h, e, 'true'); assert.equal(e.alive, false);
    assert.deepEqual(h.b.errors, []);
  });
  test(`${key}: blocked, it becomes the one that nobody can block`, () => {
    const { h, e, base } = come(key, { units: undefined });
    h.runUntil(() => e.mem.enemyCast, 60); assert.equal(e.mem.enemyCast.name, 'ChangeToC');
    h.run(DECODE_CHANGE + .1); assert.equal(e.mem.enemyPhase, 'MoveC'); assert.equal(e.blockedBy ?? null, null); assert.ok(e.s.flags.unblockable);
    h.run(3); assert.equal(e.blockedBy ?? null, null); assert.equal(e.profile.noAttack, true); near(e.s.moveSpeed, base.moveSpeed, 'speed');
    assert.deepEqual(h.b.errors, []);
  });
  test(`${key}: the Avenger hits harder at half its HP, and no longer once it is healed`, () => {
    const { h, e } = come(key), atk = ENEMY_RECORDS.enemies[key].levels[0].talents.bb['Mode_Fuchou_Anger.atk'];
    strike(h, e, 'phys', 4); h.run(DECODE_CHANGE + .1); const calm = e.s.atk;
    e.hp = e.s.maxHp * .51; h.run(.1); near(e.s.atk, calm, 'above half');
    e.hp = e.s.maxHp * .5; h.run(.1); near(e.s.atk, calm * (1 + atk), 'at half');
    e.hp = e.s.maxHp * .8; h.run(.1); near(e.s.atk, calm, 'healed');
  });
}
test('Decode Basis: a stage may ask for more hits', () => {
  const key = BASIS[0], record = structuredClone(ENEMY_RECORDS.enemies[key].levels[0]);
  record.talents.bb['Passive.phy_max_count'] = 7;
  assert.equal(decodeBasisParams({ talents: record.talents }).hits.phys, 7);
});
for (const key of STATUES) test(`${key}: it falls once to a statue with full HP, then flies and can fall for good`, () => {
  const { h, e, base } = come(key), bb = ENEMY_RECORDS.enemies[key].levels[0].talents.bb;
  assert.equal(e.profile.melee, true, 'on foot it strikes only who blocks it'); assert.equal(e.isFlying, false);
  strike(h, e, 'true'); const at = h.b.time;
  assert.ok(e.alive); assert.equal(e.hp, e.s.maxHp); assert.equal(e.mem.enemyPhase, 'Stone'); assert.equal(e.profile.noAttack, true);
  near(e.s.def, base.def + bb['stone.def'], 'DEF'); near(e.s.res, base.res + bb['stone.magic_resistance'], 'RES');
  strike(h, e, 'true', 1, 1000); const hurt = e.hp, x = e.x, y = e.y;
  h.run(bb['stone.duration'] - .2); assert.deepEqual([e.x, e.y, e.mem.enemyPhase], [x, y, 'Stone']); assert.equal(e.hp, hurt, 'nothing heals it');
  h.run(.3); assert.equal(e.mem.enemyCast.name, 'Born2Fly'); assert.equal(e.isFlying, false);
  h.run(STATUE_RISE); assert.ok(h.b.time - at >= bb['stone.duration'] + STATUE_RISE - .05); assert.equal(e.mem.enemyPhase, 'Fly');
  assert.equal(e.isFlying, true); assert.equal(e.motion, 'WALK', 'its route stays on the ground'); near(e.s.def, base.def, 'DEF again');
  assert.deepEqual([e.profile.melee, e.profile.dmgType, e.profile.noAttack], [false, 'arts', false]);
  h.run(12); assert.equal(e.hp, hurt, 'nor later'); assert.equal(e.mem.enemyPhase, 'Fly');
  strike(h, e, 'true'); assert.equal(e.alive, false); assert.deepEqual(h.b.errors, []);
});
for (const key of STATUES) test(`${key}: a pillar that falls on it ends it for good`, () => {
  const { h, e } = come(key, { units: undefined }), pillar = h.b.units.find(u => u.side === 'ally');
  pillar.tags.add('dupilr');
  h.b.dealDamage(pillar, e, { amount: 1e6, type: 'true', isSkill: true });
  assert.equal(e.alive, false); assert.deepEqual(h.b.errors, []);
});
test('the time each takes is the one in the client', async () => {
  const { prefabs } = JSON.parse(await readFile(new URL('../data/arkpedia-enemy-clock-source.json', import.meta.url))), of = key => prefabs[`dyn/battle/prefabs/enemies/${key}.prefab`].clockComponents;
  for (const key of BASIS) {
    const delays = of(key).filter(c => /^ChangeTo[BCD]$/.test(c.objectName) && c.fields._preDelay !== undefined).map(c => c.fields._preDelay?.value ?? c.fields._preDelay);
    assert.equal(delays.length, 3, key); assert.deepEqual(new Set(delays), new Set([DECODE_CHANGE]));
  }
});
