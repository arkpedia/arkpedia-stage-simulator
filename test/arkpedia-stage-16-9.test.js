// SPDX-License-Identifier: GPL-3.0-or-later
// 16-9: the Emperor's Blade, the Broken (`enemy_3011_dyegrd`, shared/arkpedia/enemy-broken-blade-features.js), the
// Miner Guerrilla's fear loss a level sets to 0, and 16-9's second id of the Miner Guerrilla (enemy-renamed.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import mvp from '../data/arkpedia-mvp.json' with { type: 'json' };
import { nativeComponents } from '../shared/arkpedia/enemy-support.js';
import { BROKEN_BLADE, brokenBladeNative, brokenBladeParams } from '../shared/arkpedia/enemy-broken-blade-features.js';
import { MINER_GUERRILLA, isMinerGuerrilla, minerGuerrillaNative } from '../shared/arkpedia/enemy-miner-guerrilla-features.js';
import { RENAMED_ENEMIES, RENAMED_ENEMY_CHANGES } from '../shared/arkpedia/enemy-renamed.js';
import { MAINLINE16_ENEMIES } from '../shared/arkpedia/stage-mainline16.js';
import { applyStageEnemyBlackboard } from '../shared/arkpedia/stage-enemy-talents.js';
import { compileStageEnemyAlias } from '../tools/arkpedia/stage-enemy-aliases.mjs';
import { createStageLibraryLoader } from '../shared/arkpedia/stage-library.js';
import { defaultBuild } from '../shared/arkpedia/loadout.js';
import { StandardBattle } from '../server/sim/arkpedia.js';

const read = async path => JSON.parse(await readFile(new URL(path, import.meta.url)));
const manifest = await read('../data/arkpedia-library.json'), evidence = await read('../data/arkpedia-enemy-native-abilities.json');
const records = await read('../data/arkpedia-enemy-records.json'), support = await read('../data/arkpedia-enemy-support.json');
const loader = createStageLibraryLoader(async url => new Response(await readFile(new URL(`..${url}`, import.meta.url))));
const clone = v => JSON.parse(JSON.stringify(v));
const record = key => records.enemies[key].levels[0], nat = key => nativeComponents(evidence, key);
const stage = await loader.load(manifest.stages.find(s => s.id === '16-9'));
const field = v => ({ m_defined: true, m_value: v });
const row = (key, value) => ({ key, value, valueStr: null });
const SECOND = 'enemy_3010_mcreep_a';
/** 16-9's own definition of its second Miner Guerrilla, as the level writes it. */
const definition = ({ attributes = {}, talents = [row('FearLoseBlood.value', 0)], extra = {} } = {}) => ({ useDb: false, id: SECOND, level: 0, overwrittenData: {
  name: field('矿工游击队'), description: field('友方单位，在医疗干员攻击范围内可恢复生命'), prefabKey: field(MINER_GUERRILLA),
  attributes: Object.fromEntries(Object.entries({ maxHp: 12000, atk: 500, def: 150, magicResistance: 0, moveSpeed: .7, attackSpeed: 100, baseAttackTime: 3, hpRecoveryPerSec: 0,
    spRecoveryPerSec: 0, massLevel: 0, tauntLevel: 0, epDamageResistance: 0, epResistance: 0, stunImmune: false, silenceImmune: false, sleepImmune: false, frozenImmune: false,
    levitateImmune: false, disarmedCombatImmune: false, fearedImmune: true, palsyImmune: false, attractImmune: false, ...attributes }).map(([k, v]) => [k, field(v)])),
  applyWay: field('MELEE'), motion: field('WALK'), enemyTags: field([]), lifePointReduce: field(0), levelType: field('NORMAL'), rangeRadius: field(1),
  numOfExtraDrops: field(0), viewRadius: field(-1), notCountInTotal: field(true), talentBlackboard: talents, skills: null,
  spData: { spType: 'INCREASE_WITH_TIME', maxSp: 0, initSp: 0, increment: 1 }, ...extra } });
const battle = () => {
  const b = new StandardBattle({ ...mvp, stage, enemies: { ...mvp.enemies, ...stage.enemies } }, { operators: [defaultBuild(mvp.operators.char_123_fang)] }, { seed: 1 });
  b.life = 99; b.autoFinish = false;
  return b;
};
/** A 16-9 battle whose waves send nothing that stays, with the ground tiles an operator can stand on. */
const quiet = () => {
  const b = battle();
  let placing = false;
  b.on('enemySpawn', ({ enemy }) => { if (!placing) { enemy.profile.holdsBattle = false; b.after(0, () => enemy.alive && b._remove(enemy, 'withdraw', null, true)); } });
  b.step();
  const ground = [];
  for (let r = 0; r < b.grid.rows; r++) for (let c = 0; c < b.grid.cols; c++)
    if (b.grid.inRect(r, c) && b.grid.groundPassable(r, c) && b.grid.canStand(r, c) && !b._occ[r * b.grid.cols + c]) ground.push([r, c]);
  const hold = (key, pos) => { placing = true; try { return b.spawnEnemy(key, { pos, countInTotal: false, route: { start: pos, steps: [{ t: 'wait', s: 1e9 }] } }); } finally { placing = false; } };
  return { b, ground, hold };
};

test('16-9 is open: the Broken Blade is reviewed, and both Miner Guerrillas lose nothing while feared', () => {
  assert.equal(manifest.stages.find(s => s.id === '16-9').availability, 'available');
  assert.deepEqual([support.enemies[BROKEN_BLADE].policy, support.enemies[BROKEN_BLADE].reasons], ['stats-attacks-and-features', []]);
  for (const id of [BROKEN_BLADE, SECOND]) assert.ok(MAINLINE16_ENEMIES.includes(id), id);
  const plain = stage.enemies[MINER_GUERRILLA], second = stage.enemies[SECOND];
  assert.equal(plain.talents.bb['FearLoseBlood.value'], 0);
  assert.deepEqual([second.key, second.prefabKey, second.stats.maxHp, second.notCountInTotal, second.talents.bb['FearLoseBlood.value'], second.stats.otherImmunities.includes('feared')],
    [SECOND, MINER_GUERRILLA, 12000, true, 0, true]);
  assert.equal(second.talents.bb['GetHeal.heal_scale'], record(MINER_GUERRILLA).talents.bb['GetHeal.heal_scale'], 'the other talent values are the prefab\'s');
});

test('the Broken Blade: its numbers; a changed node, buff or value is refused', () => {
  const r = record(BROKEN_BLADE), n = nat(BROKEN_BLADE);
  assert.equal(brokenBladeNative(r, n), true);
  const p = brokenBladeParams(r);
  assert.deepEqual({ ...p.aoe, duration: +p.aoe.duration.toFixed(3), release: +p.aoe.release.toFixed(3) },
    { initial: 10, cooldown: 10, clip: 'Skill_01', duration: 1.767, release: 1.067, range: 2, radius: 2, scale: 2 });
  assert.deepEqual(p.bleed, { delay: 75, interval: 1, ratio: .05 });
  const edit = fn => { const x = clone(r); fn(x); return x; };
  for (const [name, fn] of Object.entries({ 'a value': x => { x.skills[0].bb.duration = 1; }, 'no bleed': x => { delete x.talents.bb['DelayBloodDot.hp_ratio']; },
    'flying': x => { x.stats.motion = 'FLY'; }, 'a priority': x => { x.skills[0].priority = 1; } }))
    assert.equal(brokenBladeNative(edit(fn), n), false, name);
  // The templates: another AOE target side, a Stun that pauses the delay, a bleed that is not True damage.
  const swap = (name, value) => Object.assign(Object.fromEntries(Reflect.ownKeys(n).map(k => [k, n[k]])), { [name]: value });
  const withTemplate = (key, fn) => swap('$template', k => { const t = clone(n.$template(k)); if (k === key) fn(t); return t; });
  assert.equal(brokenBladeNative(r, withTemplate('dyegrd_s[aoe]', t => { t.eventToActions.ON_BUFF_START[0]._targetOptions.targetMotion = 'ALL'; })), false, 'hits air');
  assert.equal(brokenBladeNative(r, withTemplate('dyegrd_s[aoe]', t => { t.eventToActions.ON_BUFF_START[0]._excludeTarget = true; })), false, 'spares its target');
  assert.equal(brokenBladeNative(r, withTemplate('dyegrd_t[delay_dot_core]', t => { t.eventToActions.ON_BUFF_TRIGGER[0]._damageType = 'MAGICAL'; })), false, 'Arts bleed');
  assert.equal(brokenBladeNative(r, swap('DelayBloodDot', [{ ...n.DelayBloodDot[0], _buffs: [{ ...n.DelayBloodDot[0]._buffs[0], isStunnable: 1 }] }])), false, 'a delay Stun pauses');
});

test('the Broken Blade strikes around a unit in reach every 10 s; after 75 s it stands and bleeds 5% max HP a second', () => {
  // The area strike: Fang beside it takes ATK x2 Physical at the clip's attack event, 10 s after it appears.
  {
    const { b, ground, hold } = quiet(), [r, c] = ground[0];
    const fang = b._deployOperator('char_123_fang', r, c, 'RIGHT', { fromSkill: true });
    const spot = ground.find(([rr, cc]) => Math.hypot(rr - r, cc - c) >= 1 && Math.hypot(rr - r, cc - c) <= 1.5);
    const e = hold(BROKEN_BLADE, spot), t0 = b.time, hits = [];
    b.on('damageFinal', ctx => { if (ctx.dmg?.tags?.includes('brokenBlade:aoe')) hits.push([+(b.time - t0).toFixed(2), ctx.target, ctx.dmg.type]); });
    fang.hp = fang.s.maxHp = 1e7;
    while (b.time - t0 < 21.5) b.step();
    assert.deepEqual(hits.map(h => [h[1] === fang, h[2]]), [[true, 'phys'], [true, 'phys']]);
    assert.ok(Math.abs(hits[0][0] - 11.067) < .06 && Math.abs(hits[1][0] - 21.067) < .06, JSON.stringify(hits.map(h => h[0])));
    assert.equal(e.alive, true);
  }
  // The bleed: with nobody in reach it casts nothing; from 75 s it cannot move and loses 2000 HP a second, gone at 95 s.
  const { b, ground, hold } = quiet(), e = hold(BROKEN_BLADE, ground[0]), t0 = b.time;
  while (b.time - t0 < 74.9) b.step();
  assert.deepEqual([e.hp, !!e.findBuff('dyegrd_t[delay_dot_core]')], [40000, false]);
  while (b.time - t0 < 75.5) b.step();
  assert.deepEqual([e.hp, !!e.findBuff('dyegrd_t[delay_dot_core]'), e.s.flags.noMove], [40000, true, true]);
  while (b.time - t0 < 76.05) b.step();
  assert.equal(e.hp, 38000);
  while (e.alive && b.time - t0 < 100) b.step();
  assert.ok(Math.abs(b.time - t0 - 95) < .1, `${b.time - t0}`);
  assert.equal(e.removeReason, 'killed');
});

test('the Miner Guerrilla: a level sets its fear loss to 0 and nothing else; 16-9\'s second id is the reviewed one', () => {
  const r = record(MINER_GUERRILLA), override = blackboard => applyStageEnemyBlackboard(r, { level: 0, blackboard });
  assert.equal(override([row('FearLoseBlood.value', 0)]).talents.bb['FearLoseBlood.value'], 0);
  assert.throws(() => override([row('FearLoseBlood.value', 50)]), /Unsupported original enemy parameter/);
  assert.throws(() => override([row('GetHeal.heal_scale', 1)]), /Unsupported original enemy parameter/);
  assert.equal(minerGuerrillaNative({ ...r, talents: { ...r.talents, bb: { ...r.talents.bb, 'FearLoseBlood.value': 0 } } }, nat(MINER_GUERRILLA)), true);
  // The second id.
  assert.equal(RENAMED_ENEMIES[MINER_GUERRILLA], SECOND);
  assert.deepEqual(RENAMED_ENEMY_CHANGES[SECOND], { talents: true, addImmunities: ['feared'] });
  const { record: second, decision } = compileStageEnemyAlias(definition(), records, support);
  assert.deepEqual([second.key, second.stats.maxHp, second.notCountInTotal, second.talents.bb['FearLoseBlood.value'], isMinerGuerrilla(second)], [SECOND, 12000, true, 0, true]);
  assert.deepEqual([decision.policy, decision.reasons], ['stats-attacks-and-features', []]);
  assert.throws(() => compileStageEnemyAlias(definition({ talents: [row('FearLoseBlood.value', 30)] }), records, support), /Unsupported original enemy parameter/);
  assert.throws(() => compileStageEnemyAlias(definition({ attributes: { stunImmune: true } }), records, support), /Unsupported stage-local enemy behavior/);
  assert.throws(() => compileStageEnemyAlias(definition({ attributes: { fearedImmune: false, sleepImmune: true } }), records, support), /Unsupported stage-local enemy behavior/);
  // Another id of the prefab gets nothing.
  assert.equal(isMinerGuerrilla({ ...second, key: 'enemy_3010_mcreep_b' }), false);
});

test('16-9: Fear holds the plain Miner Guerrilla without loss; the second one is not feared', () => {
  const { b, ground, hold } = quiet();
  const plain = hold(MINER_GUERRILLA, ground[0]), second = hold(SECOND, ground[1]);
  for (const m of [plain, second]) b.applyStatus(m, 'fear', { duration: 5, source: null });
  const hp = [plain.hp, second.hp];
  for (let i = 0; i < 40; i++) b.step();
  assert.deepEqual([plain.hp, second.hp], hp);
  assert.deepEqual([!!plain.s.flags.fear, !!second.s.flags.fear], [true, false]);
  assert.deepEqual(b.errors ?? [], []);
});
