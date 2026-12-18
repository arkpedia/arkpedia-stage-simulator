// SPDX-License-Identifier: GPL-3.0-or-later
// Lone Trail traffic units (shared/arkpedia/enemy-lone-trail-traffic-features.js): the 'Traffic Tower' loses DEF and
// RES as it takes damage, blows up and ejects a 'Traffic Officer', which starts Invisible and fast.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import records from '../data/arkpedia-enemy-records.json' with { type: 'json' };
import support from '../data/arkpedia-enemy-support.json' with { type: 'json' };
import native from '../data/arkpedia-enemy-native-abilities.json' with { type: 'json' };
import { nativeComponents } from '../shared/arkpedia/enemy-support.js';
import { trafficTowerNative, trafficOfficerNative, trafficTowerParams, trafficOfficerStartParams, trafficOfficerBlockParams }
  from '../shared/arkpedia/enemy-lone-trail-traffic-features.js';
import { enemyFeature } from '../shared/arkpedia/enemy-features.js';
import { loadContentContext, planStage } from '../tools/arkpedia/content-inventory.mjs';
import { StandardBattle } from '../server/sim/arkpedia.js';
import { defaultBuild } from '../shared/arkpedia/loadout.js';

const mvp = JSON.parse(await readFile(new URL('../data/arkpedia-mvp.json', import.meta.url)));
const ctx = await loadContentContext();
const record = key => Object.values(records.enemies[key].levels)[0];
const TOWERS = ['enemy_1332_cbterm', 'enemy_1332_cbterm_2'], OFFICERS = ['enemy_1333_cbbgen', 'enemy_1333_cbbgen_2'];

test('the Traffic units are reviewed against their pinned prefabs; a changed field is refused', () => {
  for (const key of [...TOWERS, ...OFFICERS]) {
    assert.equal(support.enemies[key].policy, 'stats-attacks-and-features', key);
    const check = TOWERS.includes(key) ? trafficTowerNative : trafficOfficerNative;
    assert.equal(check(record(key), nativeComponents(native, key)), true, key);
    const t = TOWERS.includes(key) ? 'enemy_cbterm_summon' : 'switch_mode_restart_fsm';
    const changed = structuredClone(native);
    changed.templates[t].eventToActions = {};
    assert.equal(check(record(key), nativeComponents(changed, key)), false, key + ' template');
  }
  const t = trafficTowerParams(record('enemy_1332_cbterm_2'));
  assert.deepEqual([t.decay.maxStacks, t.decay.defTotal, t.decay.resTotal, t.decay.stackCap, t.summon.key, t.summon.delay],
    [115, -5750, -115, 100, 'enemy_1333_cbbgen_2', Math.fround(1.1)]);
  assert.deepEqual([t.attack.duration, t.attack.releases], [2.5, [Math.fround(1.2)]]);
  assert.deepEqual(trafficOfficerStartParams(record('enemy_1333_cbbgen_2')), { duration: 5, movePct: 1.1 });
  const o = trafficOfficerBlockParams(record('enemy_1333_cbbgen'));
  assert.deepEqual([o.duration, o.tileMul, o.normalAdd, o.tileKey], [3, 0, -1, 'tile_grvtybtn']);
  // The Tower's root _blockVolume 4: it occupies four Block slots; a changed volume is refused.
  const gate = enemyFeature('ability:Can only be blocked by units with at least 4 Block');
  const r = record('enemy_1332_cbterm'), n = nativeComponents(native, 'enemy_1332_cbterm');
  assert.equal(gate.covers(r, n), true);
  assert.deepEqual([gate.ability(r).kind, gate.ability(r).params().n], ['blockWeight', 4]);
  const heavier = structuredClone(native);
  for (const rows of Object.values(heavier.prefabs)) for (const row of rows)
    if (row.originalJson?.includes('"_blockVolume":4')) row.originalJson = row.originalJson.replace('"_blockVolume":4', '"_blockVolume":5');
  assert.equal(gate.covers(r, nativeComponents(heavier, 'enemy_1332_cbterm')), false);
});

async function battle(operators = [], stageId = 'cw-9', towerKey = 'enemy_1332_cbterm') {
  const { stage } = await planStage(ctx, stageId, { waves: true });
  const b = new StandardBattle({ ...mvp, stage, enemies: { ...mvp.enemies, ...stage.enemies } },
    { operators: [{ ...defaultBuild(mvp.operators.char_151_myrtle) }, ...operators.map(k => ({ ...defaultBuild(mvp.operators[k]) }))] }, { seed: 1 });
  b.life = 1e9; b.setViewport('fullscreen-workspace'); b.getPlayer('arkpedia').dp = 99;
  const packets = [];
  const deal = b.dealDamage.bind(b);
  b.dealDamage = (src, target, opts) => { packets.push({ t: b.time, src, target, ...opts }); return deal(src, target, opts); };
  let tower; while (!tower && b.time < 600) { b.step(); tower = b.enemies.find(e => e.defId === towerKey && e.alive); }
  return { b, packets, tower };
}
const hit = (b, e) => b.dealDamage(null, e, { amount: 1, type: 'true' });

test('Traffic Tower: from the second damage count each count takes 50 DEF and 1 RES, up to 100 counts', async () => {
  const { b, tower } = await battle();
  assert.ok(tower, 'CW-9 fields a Traffic Tower');
  assert.equal(tower.blockWeight, 4);
  const [def, res] = [tower.s.def, tower.s.res];
  hit(b, tower); b.step();
  assert.deepEqual([tower.s.def, tower.s.res], [def, res], 'the first count changes nothing');
  hit(b, tower); b.step();
  assert.deepEqual([tower.s.def, tower.s.res], [def - 100, res - 2]);
  for (let i = 0; i < 150; i++) hit(b, tower);
  b.step();
  assert.equal(tower.findBuff('ab:defDecay').stacks, 100);
  assert.deepEqual([tower.s.def, tower.s.res], [Math.max(0, def - 5000), Math.max(0, res - 100)]);
});

test('Traffic Tower: its death splashes nearby operators and ejects a Traffic Officer on its route 1.1 s later', async () => {
  const { b, packets, tower } = await battle();
  const u = b.deployOperator('char_151_myrtle', 4, 7, 'LEFT');
  assert.ok(u);
  while (tower.alive && Math.hypot(tower.x - u.x, tower.y - u.y) > 1) b.step();
  const route = tower.route.legs.at(-1);
  b.dealDamage(null, tower, { amount: 1e9, type: 'true' });
  const dead = b.time;
  const boom = packets.filter(p => p.tags?.includes('trafficBoom'));
  assert.equal(boom.length, 1, 'Myrtle is inside the 1.25 circle');
  assert.equal(boom[0].target, u); assert.equal(boom[0].type, 'phys'); assert.equal(boom[0].amount, tower.s.atk * 2);
  let officer; while (!officer && b.time < dead + 3) { b.step(); officer = b.enemies.find(e => e.defId === 'enemy_1333_cbbgen' && e.alive); }
  assert.ok(officer, 'the Officer is ejected');
  assert.ok(b.time - dead >= Math.fround(1.1) - 1e-9 && b.time - dead <= Math.fround(1.1) + 2 * b.dt + 1e-9, `after 1.1 s (${(b.time - dead).toFixed(3)})`);
  assert.ok(Math.hypot(officer.x - tower.x, officer.y - tower.y) < 0.5, 'where the Tower fell');
  assert.deepEqual(officer.route.legs.at(-1), route, 'on the Tower\'s route');
  assert.deepEqual(b.errors ?? [], []);
});

test('Traffic Officer: Invisible and +110% Movement Speed for its first 4 s', async () => {
  // Killed as it enters, the Tower's Officer has the whole lane ahead of it.
  const { b, tower } = await battle();
  b.dealDamage(null, tower, { amount: 1e9, type: 'true' });
  let officer; while (!officer) { b.step(); officer = b.enemies.find(e => e.defId === 'enemy_1333_cbbgen' && e.alive); }
  const start = b.time;
  assert.equal(officer.s.flags.stealth, true);
  assert.ok(Math.abs(officer.s.moveSpeed - officer.base.moveSpeed * 2.1) < 1e-9, '+110% Movement Speed');
  assert.equal(officer.mem.regularFormVisual?.clip, 'Start', 'the Start clip replaces Move');
  while (officer.findBuff('enemy_cbbgen_start')) b.step();
  assert.ok(officer.alive, 'still on the field');
  assert.ok(Math.abs(b.time - start - 4) <= b.dt + 1e-9, `4 s (${(b.time - start).toFixed(3)})`);
  assert.ok(!officer.s.flags.stealth);
  assert.ok(Math.abs(officer.s.moveSpeed - officer.base.moveSpeed) < 1e-9);
  assert.equal(officer.mem.regularFormVisual ?? null, null);
});

test('Traffic Tower: a Silenced Tower does not blow up, but still ejects its Officer', async () => {
  const { b, packets, tower } = await battle();
  b.applyStatus(tower, 'silence', { duration: 10 });
  b.step();
  b.dealDamage(null, tower, { amount: 1e9, type: 'true' });
  const dead = b.time;
  while (b.time < dead + 2) b.step();
  assert.equal(packets.filter(p => p.tags?.includes('trafficBoom')).length, 0);
  assert.ok(b.enemies.some(e => e.defId === 'enemy_1333_cbbgen' && e.alive));
});

test('cw-s-3-a retunes the Prototype: from 0 DEF/0 RES it gains 100 DEF and 1 RES per count, up to 90 counts', async () => {
  // The level overrides passive.def 9000, magic_resistance 90 and max_stack_cnt 90 (the native _maxCnt reads that key).
  const { b, tower } = await battle([], 'cw-s-3-a', 'enemy_1332_cbterm_2');
  assert.ok(tower, 'cw-s-3-a fields the Prototype');
  assert.deepEqual([tower.s.def, tower.s.res], [0, 0]);
  hit(b, tower); b.step();
  assert.deepEqual([tower.s.def, tower.s.res], [0, 0], 'the first count changes nothing');
  hit(b, tower); b.step();
  assert.deepEqual([tower.s.def, tower.s.res], [200, 2]);
  for (let i = 0; i < 150; i++) hit(b, tower);
  b.step();
  assert.equal(tower.findBuff('ab:defDecay').stacks, 90);
  assert.deepEqual([tower.s.def, tower.s.res], [9000, 90]);
});

test('a Tower override outside the reviewed keys is refused', () => {
  const r = { ...record('enemy_1332_cbterm_2'), level: 0 };
  const passive = enemyFeature('talent:passive');
  const allowed = passive.stageOverrides(r);
  assert.equal(allowed['passive.max_stack_cnt'](0), false);
  assert.equal(allowed['passive.max_stack_cnt'](90), true);
  assert.equal(allowed['Boom.atk_scale'], undefined);
  assert.equal(passive.stageOverrides(record('enemy_1333_cbbgen')), null);
});
