// SPDX-License-Identifier: GPL-3.0-or-later
import test from 'node:test';
import assert from 'node:assert/strict';
import { makeBattle, chessRec } from './helpers/battleHarness.js';
import records from '../data/arkpedia-enemy-records.json' with { type: 'json' };
import native from '../data/arkpedia-enemy-native-abilities.json' with { type: 'json' };
import clocks from '../data/arkpedia-enemy-clock-source.json' with { type: 'json' };
import { enemySupport, nativeComponents } from '../shared/arkpedia/enemy-support.js';
import { cityDefenderNative } from '../shared/arkpedia/enemy-city-defender-features.js';
import { installEnemyFeatures } from '../server/sim/content/arkpedia-enemy-features.js';
import { installEnemyAttackClocks } from '../server/sim/content/arkpedia-enemy-attack-clock.js';

const ids = ['enemy_1326_cbagen', 'enemy_1326_cbagen_2'];
const rec = id => records.enemies[id].levels[0];

/** A City Defender blocked by a 3-Block operator at (9,6). */
function fixture(id = ids[0]) {
  const op = chessRec({ id: 'defender-target', stats: { maxHp: 1e7, atk: 0, def: 0, res: 0, blockCnt: 3 }, skill: null });
  const h = makeBattle({ content: 'none', autoFinish: false, timeLimit: 180,
    defs: { chess: { [op.chessId]: op }, enemies: { [id]: structuredClone(rec(id)) } },
    units: [{ chessId: op.chessId, row: 9, col: 6 }], setup: installEnemyFeatures });
  const b = h.b; b.start();
  const [u] = b.allyUnits; b.addBuff(u, { key: 'test:hold', flags: { disarm: true } });
  const e = b.spawnEnemy(id, { pos: [9, 6] });
  b.addBuff(e, { key: 'test:hold', flags: { noMove: true } });
  e.x = u.x - .3; e.y = u.y; e.tileR = u.tileR; e.tileC = u.tileC; b._checkBlock(e); e.atkCd = 0;
  return { ...h, e, u };
}

test('both variants are admitted only with the tile-dependent Block debuff and the pinned tree', () => {
  for (const id of ids) {
    assert.equal(enemySupport(records.enemies[id], clocks.prefabs, native).policy, 'stats-attacks-and-features', id);
    assert.equal(cityDefenderNative(rec(id), nativeComponents(native, id)), true, id);
  }
  for (const change of [
    n => n.templates.enemy_cbagen_t_debuff.eventToActions.ON_BUFF_START[0]._conditionNode._tileKey = ['tile_other'],
    n => n.templates.enemy_cbagen_t_debuff_normal.eventToActions.ON_BUFF_START[0]._formulaType = 'MULTIPLIER',
    n => n.templates.enemy_cbagen_t_debuff_tile.eventToActions.ON_BUFF_START[0]._valueKey = 'normal_block_cnt',
    n => { const row = n.prefabs['dyn/battle/prefabs/enemies/' + ids[0] + '.prefab'].find(r => JSON.parse(r.originalJson)._isSilenceable === 1);
      const d = JSON.parse(row.originalJson); d._isSilenceable = 0; row.originalJson = JSON.stringify(d); },
  ]) { const changed = structuredClone(native); change(changed);
    assert.equal(enemySupport(records.enemies[ids[0]], clocks.prefabs, changed).policy, null); }
  const r = rec(ids[0]);
  assert.equal(cityDefenderNative({ ...r, talents: { ...r.talents, bb: { ...r.talents.bb, 'ReduceBlockCnt.normal_block_cnt': -2 } } },
    nativeComponents(native, ids[0])), false, 'normal_block_cnt');
});

test('each hit takes 1 Block for 3 s; repeated hits extend the one debuff instead of stacking', () => {
  for (const id of ids) {
    const { b, e, u, run } = fixture(id);
    assert.equal(e.blockedBy, u); assert.equal(u.s.blockCnt, 3);
    assert.equal(e.def.attackAnim.dur, Math.fround(1.1333333253860474)); assert.equal(e.def.attackAnim.hit, .5);
    run(.6); assert.ok(e.stats.attacks >= 1); assert.equal(u.s.blockCnt, 2);
    run(4); assert.ok(e.stats.attacks >= 3); assert.equal(u.s.blockCnt, 2, 'still one debuff');
    assert.ok(u.findBuff('cbagen_t_debuff').timeLeft <= 3);
    b.addBuff(e, { key: 'test:disarm', flags: { disarm: true } });
    run(3.1); assert.equal(u.s.blockCnt, 3, 'gone 3 s after the last hit');
    assert.deepEqual(b.errors, []);
  }
});

test('on a Gravity Switch the hit operator has no Block; silence stops the debuff', () => {
  const { b, e, u, run } = fixture();
  const index = u.tileR * b.grid.cols + u.tileC, tile = { ...b.grid.tiles[index], key: 'tile_grvtybtn' };
  b.grid.tiles[index] = tile;
  run(.6); assert.equal(u.s.blockCnt, 0, 'Block x0');
  b.removeBuff(u, 'cbagen_t_debuff'); b.grid.tiles[index] = { ...tile, key: 'tile_road' };
  b.applyStatus(e, 'silence', { duration: 10, source: null });
  run(3); assert.ok(e.stats.attacks >= 2); assert.equal(u.s.blockCnt, 3, 'silenced: no debuff');
  assert.deepEqual(b.errors, []);
});

test('compiled CW-1: the City Defender at its stats takes Block from the operator it hits', async () => {
  const { readFile } = await import('node:fs/promises');
  const { StandardBattle } = await import('../server/sim/arkpedia.js');
  const { createStageLibraryLoader } = await import('../shared/arkpedia/stage-library.js');
  const { defaultBuild } = await import('../shared/arkpedia/loadout.js');
  const mvp = JSON.parse(await readFile(new URL('../data/arkpedia-mvp.json', import.meta.url)));
  const manifest = JSON.parse(await readFile(new URL('../data/arkpedia-library.json', import.meta.url)));
  const loader = createStageLibraryLoader(async url => new Response(await readFile(new URL(`..${url}`, import.meta.url))));
  const stage = await loader.load(manifest.stages.find(s => s.id === 'cw-1'));
  const b = new StandardBattle({ ...mvp, stage, enemies: { ...mvp.enemies, ...stage.enemies } },
    { operators: [{ ...defaultBuild(mvp.operators.char_151_myrtle) }] }, { seed: 1 });
  let guard = null;
  const clear = () => { for (const e of b.enemies) if (e.alive && e.defId !== ids[0]) b.kill(e); };
  while (!b.finished && b.time < 900 && !guard) { clear(); guard = b.enemies.find(e => e.alive && e.defId === ids[0]); b.step(); }
  assert.ok(guard); assert.equal(guard.s.maxHp, 5800); assert.equal(guard.s.atk, 400);
  b.addBuff(guard, { key: 'hold', persist: true, flags: { noMove: true } });
  b.setViewport('fullscreen-workspace'); b.getPlayer('arkpedia').dp = 99;
  let myrtle = null;
  for (let r = 0; r < stage.geometry.tileGrid.length && !myrtle; r++) for (let c = 0; c < stage.geometry.tileGrid[0].length && !myrtle; c++) {
    try { myrtle = b.deployOperator('char_151_myrtle', r, c, 'RIGHT'); } catch {} }
  assert.ok(myrtle); myrtle.base.maxHp = 1e9; myrtle.markDirty(); myrtle.hp = myrtle.s.maxHp;
  guard.x = myrtle.x - .3; guard.y = myrtle.y; guard.tileR = myrtle.tileR; guard.tileC = myrtle.tileC;
  b._checkBlock(guard); guard.atkCd = 0;
  const before = myrtle.s.blockCnt, until = b.time + 2;
  while (!b.finished && b.time < until) { clear(); b.step(); }
  assert.ok(myrtle.findBuff('cbagen_t_debuff'), 'debuffed'); assert.equal(myrtle.s.blockCnt, Math.max(0, before - 1));
  assert.deepEqual(b.errors, []);
});

test('City Defender and Captain (nativeCombat): stretched wind-up, Block-debuff timing, slowDownMul, Stun cancel, and no-clock fallback', async () => {
  // Without installEnemyAttackClocks, nativeCombat keeps legacy attackAnim rather than firing at 0 s.
  {
    const op = chessRec({ id: 'defender-target', stats: { maxHp: 1e7, atk: 0, def: 0, res: 0, blockCnt: 3 }, skill: null });
    const def = Object.freeze(structuredClone(rec(ids[0])));
    const h = makeBattle({ content: 'none', autoFinish: false, timeLimit: 180,
      defs: { chess: { [op.chessId]: op }, enemies: { [ids[0]]: def } },
      units: [{ chessId: op.chessId, row: 9, col: 6 }],
      setup: b => { b.nativeCombat = true; installEnemyFeatures(b); } });
    h.b.start();
    const e = h.b.spawnEnemy(ids[0], { pos: [9, 6] });
    assert.ok(e.def.attackAnim && e.def.attackAnim.hit === 0.5, 'without installEnemyAttackClocks, legacy attackAnim is preserved');
  }
  for (const id of ids) {
    const op = chessRec({ id: 'defender-target', stats: { maxHp: 1e7, atk: 0, def: 0, res: 0, blockCnt: 3 }, skill: null });
    const def = Object.freeze({ ...structuredClone(rec(id)), attackAnim: null });
    const h = makeBattle({ content: 'none', autoFinish: false, timeLimit: 180,
      defs: { chess: { [op.chessId]: op }, enemies: { [id]: def } },
      units: [{ chessId: op.chessId, row: 9, col: 6 }],
      setup: b => { b.nativeCombat = true; installEnemyFeatures(b); installEnemyAttackClocks(b); } });
    const b = h.b; b.start();
    const [u] = b.allyUnits; b.addBuff(u, { key: 'test:hold', flags: { disarm: true } });
    const guard = b.spawnEnemy(id, { pos: [9, 6] });
    b.addBuff(guard, { key: 'test:hold', flags: { noMove: true } });
    guard.x = u.x - .3; guard.y = u.y; guard.tileR = u.tileR; guard.tileC = u.tileC; b._checkBlock(guard); guard.atkCd = 0;
    assert.equal(guard.def.attackAnim, null, id);
    assert.equal(Object.isFrozen(guard.def), true, id);
    const expectedBase = 0.5 * (guard.s.interval / 1.133);
    const swings = [], hits = [];
    b.on('damaged', c => { if (c.source === guard && c.target === u) hits.push(b.time); });
    while (!swings.length && b.time < 5) {
      b.step();
      for (const ev of b.drainEvents()) if (ev[0] === 'atk' && ev[1] === guard.id) swings.push({ t: b.time, info: ev[4] });
    }
    assert.equal(swings.length, 1, id);
    assert.equal(swings[0].info.animation, 'Attack', id);
    assert.ok(Math.abs(swings[0].info.windup - expectedBase) <= 1e-6, `${id} base windup`);
    assert.equal(hits.length, 0, `${id} no damage before hit release`);
    assert.equal(u.findBuff('cbagen_t_debuff'), null, `${id} Block debuff waits for hit release`);
    while (!hits.length && b.time < swings[0].t + 4) b.step();
    assert.ok(Math.abs((hits[0] - swings[0].t) - expectedBase) <= b.dt * 2, `${id} hit release timing`);
    assert.ok(u.findBuff('cbagen_t_debuff'), `${id} Block debuff applied on hit release`);
    assert.equal(u.s.blockCnt, 2, id);

    // Clear the debuff, wait for next swing, then Stun mid-windup: cancels hit release and debuff.
    b.removeBuff(u, 'cbagen_t_debuff');
    swings.length = 0;
    const beforeCancel = hits.length;
    while (!swings.length && b.time < hits[0] + 6) {
      b.step();
      for (const ev of b.drainEvents()) if (ev[0] === 'atk' && ev[1] === guard.id) swings.push({ t: b.time, info: ev[4] });
    }
    b.applyStatus(guard, 'stun', { duration: 1.5, force: true });
    const stunEnd = b.time + 1.4;
    while (b.time < stunEnd) b.step();
    b.drainEvents();
    assert.equal(hits.length, beforeCancel, `${id} Stun cancels pending hit`);
    assert.equal(u.findBuff('cbagen_t_debuff'), null, `${id} cancelled swing applies no Block debuff`);

    // Under 0.5x slowDownMul, emitted windup and release timing both double.
    b.addBuff(guard, { key: 'testSlow', persist: true, mods: { slowDownMul: 0.5 } });
    swings.length = 0;
    while (!swings.length && b.time < stunEnd + 8) {
      b.step();
      for (const ev of b.drainEvents()) if (ev[0] === 'atk' && ev[1] === guard.id) swings.push({ t: b.time, info: ev[4] });
    }
    const slowStart = swings[0].t, expectedSlow = expectedBase * 2, beforeSlow = hits.length;
    assert.ok(Math.abs(swings[0].info.windup - expectedSlow) <= 1e-6, `${id} slowed windup`);
    while (hits.length === beforeSlow && b.time < slowStart + 6) b.step();
    assert.ok(Math.abs((hits[beforeSlow] - slowStart) - expectedSlow) <= b.dt * 3, `${id} slowed release timing`);
    assert.ok(u.findBuff('cbagen_t_debuff'), `${id} slowed hit applies Block debuff`);
    assert.deepEqual(b.errors, [], id);
  }
});

test('compiled CW-1 (nativeCombat): City Defender keeps frozen e.def and emits Attack with native stretched wind-up', async () => {
  const { readFile } = await import('node:fs/promises');
  const { StandardBattle } = await import('../server/sim/arkpedia.js');
  const { createStageLibraryLoader } = await import('../shared/arkpedia/stage-library.js');
  const { defaultBuild } = await import('../shared/arkpedia/loadout.js');
  const mvp = JSON.parse(await readFile(new URL('../data/arkpedia-mvp.json', import.meta.url)));
  const manifest = JSON.parse(await readFile(new URL('../data/arkpedia-library.json', import.meta.url)));
  const loader = createStageLibraryLoader(async url => new Response(await readFile(new URL(`..${url}`, import.meta.url))));
  const stage = await loader.load(manifest.stages.find(s => s.id === 'cw-1'));
  const b = new StandardBattle({ ...mvp, stage, enemies: { ...mvp.enemies, ...stage.enemies } },
    { operators: [{ ...defaultBuild(mvp.operators.char_122_beagle) }] }, { seed: 1, nativeCombat: true });
  b.setViewport('fullscreen-workspace'); b.getPlayer('arkpedia').dp = 99;
  let u = null;
  for (let r = 0; r < stage.geometry.tileGrid.length && !u; r++)
    for (let c = 0; c < stage.geometry.tileGrid[0].length && !u; c++)
      try { u = b.deployOperator('char_122_beagle', r, c, 'RIGHT'); } catch {}
  assert.ok(u);
  b.addBuff(u, { key: 'tank', persist: true, mods: { hpPct: 50 }, flags: { noAttack: true } });
  u.hp = u.s.maxHp;
  const guard = b.spawnEnemy(ids[0], { pos: [u.tileR, u.tileC] });
  assert.equal(guard.def.attackAnim, null);
  assert.equal(Object.isFrozen(guard.def), true);
  const swings = [];
  while (!swings.length && b.time < 5) {
    b.step();
    for (const ev of b.drainEvents()) if (ev[0] === 'atk' && ev[1] === guard.id) swings.push(ev[4]);
  }
  assert.equal(swings[0].animation, 'Attack');
  assert.ok(Math.abs(swings[0].windup - 0.5 * (guard.s.interval / 1.133)) <= 1e-6);
  assert.deepEqual(b.errors, []);
});
