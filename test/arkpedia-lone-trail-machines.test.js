// SPDX-License-Identifier: GPL-3.0-or-later
// Lone Trail machines (shared/arkpedia/enemy-lone-trail-features.js): 'Arc Commando' takes off once sped up while
// walking; 'Offender' strikes the operators it passes and its first hit after moving freely.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import records from '../data/arkpedia-enemy-records.json' with { type: 'json' };
import support from '../data/arkpedia-enemy-support.json' with { type: 'json' };
import native from '../data/arkpedia-enemy-native-abilities.json' with { type: 'json' };
import { nativeComponents } from '../shared/arkpedia/enemy-support.js';
import { arcCommandoNative, offenderNative, arcCommandoParams, offenderParams } from '../shared/arkpedia/enemy-lone-trail-features.js';
import { loadContentContext, planStage } from '../tools/arkpedia/content-inventory.mjs';
import { StandardBattle } from '../server/sim/arkpedia.js';
import { defaultBuild } from '../shared/arkpedia/loadout.js';

const mvp = JSON.parse(await readFile(new URL('../data/arkpedia-mvp.json', import.meta.url)));
const ctx = await loadContentContext();
const record = key => Object.values(records.enemies[key].levels)[0];
const KEYS = ['enemy_1327_cbrokt', 'enemy_1327_cbrokt_2', 'enemy_1330_cbrush', 'enemy_1330_cbrush_2'];

test('the Lone Trail machines are reviewed against their pinned prefabs; a changed field is refused', () => {
  for (const key of KEYS) {
    assert.equal(support.enemies[key].policy, 'stats-attacks-and-features', key);
    const check = key.includes('cbrokt') ? arcCommandoNative : offenderNative;
    const n = nativeComponents(native, key);
    assert.equal(check(record(key), n), true, key);
    // A template change and a component change are both refused.
    const t = key.includes('cbrokt') ? 'enemy_cbrokt_s' : 'enemy_cbrush_t_rush';
    const changed = structuredClone(native);
    changed.templates[t].eventToActions = {};
    assert.equal(check(record(key), nativeComponents(changed, key)), false, key + ' template');
    const moved = structuredClone(native), rows = moved.prefabs[`dyn/battle/prefabs/enemies/${key}.prefab`];
    const row = rows.find(r => /"m_Radius":0\.30000001192092896|"m_Radius":1\.7899999618530273/.test(r.originalJson));
    row.originalJson = row.originalJson.replace(/"m_Radius":[\d.]+/, '"m_Radius":2');
    assert.equal(check(record(key), nativeComponents(moved, key)), false, key + ' collider');
  }
  const a = arcCommandoParams(record('enemy_1327_cbrokt'));
  assert.deepEqual([a.flySpeed, a.takeoff.movePct, a.range.fly, a.shot.speed, a.attack.fly.clip], [0.9, 0.1, Math.fround(1.79), 10, 'Attack_2']);
  const o = offenderParams(record('enemy_1330_cbrush_2'));
  assert.deepEqual([o.rush.scale, o.rush.speedScale, o.combat.scale, o.combat.speedScale], [0.5, 1000, 0.5, 1000]);
});

async function battle(id, operators = []) {
  const { stage } = await planStage(ctx, id, { waves: true });
  const b = new StandardBattle({ ...mvp, stage, enemies: { ...mvp.enemies, ...stage.enemies } },
    { operators: [{ ...defaultBuild(mvp.operators.char_151_myrtle) }, ...operators.map(k => ({ ...defaultBuild(mvp.operators[k]) }))] }, { seed: 1 });
  b.life = 1e9; b.setViewport('fullscreen-workspace'); b.getPlayer('arkpedia').dp = 99;
  const packets = [];
  const deal = b.dealDamage.bind(b);
  b.dealDamage = (src, target, opts) => { if (opts?.tags?.some(t => /^offender/.test(t))) packets.push({ t: b.time, target, speed: src?.s?.moveSpeed, ...opts }); return deal(src, target, opts); };
  return { b, packets };
}
const first = (b, key) => b.enemies.find(e => e.defId === key && e.alive);

test('Arc Commando takes off after 1 s sped up while walking, flies, and crashes for good on a Stun', async () => {
  const { b } = await battle('cw-3');
  let e; while (!e && b.time < 200) { b.step(); e = first(b, 'enemy_1327_cbrokt'); }
  assert.ok(e, 'an Arc Commando spawns');
  let sped = 0, castAt = null;
  while (castAt === null && b.time < 260) {
    b.step();
    if (e.s.moveSpeed > e.base.moveSpeed && e.moving) sped += b.dt;
    if (e.findBuff('ab:arcCommandoTakeoff')) castAt = b.time;
  }
  assert.ok(castAt !== null, 'the take-off cast starts');
  assert.ok(sped >= 0.8 - 1e-6, `about 1 s sped up first (${sped.toFixed(2)} s)`);
  b.step(); const x = e.x, y = e.y; b.step();
  assert.ok(!e.moving && e.x === x && e.y === y, 'it stands while casting');
  while (!e.findBuff('enemy_cbrokt_s[fly]')) b.step();
  assert.ok(Math.abs(b.time - castAt - 1.4666667) <= b.dt + 1e-6, 'the Takeoff clip plays first');
  assert.equal(e.isFlying, true); assert.equal(e.blockedBy ?? null, null);
  assert.ok(Math.abs(e.base.rangeRadius - 1.4 * Math.fround(1.79)) < 1e-6);
  assert.ok(e.findBuff('enemy_cbrokt_s[takeoff]'));
  b.applyStatus(e, 'stun', { duration: 2, force: true });
  b.step(); b.step();
  assert.equal(e.findBuff('enemy_cbrokt_s[fly]'), null, 'a Stun ends the flight');
  assert.equal(e.isFlying, false);
  assert.ok(Math.abs(e.base.rangeRadius - 1.4) < 1e-9);
  const until = b.time + 20;
  while (b.time < until && e.alive) { b.step(); assert.equal(e.findBuff('ab:arcCommandoTakeoff'), null, 'it never takes off again'); }
});

test('Offender strikes an operator it passes on low ground, and its first hit after moving freely', async () => {
  // Myrtle (Block 1) cannot block the Offender (Block 3 needed): it walks through her tile.
  {
    const { b, packets } = await battle('cw-5');
    let e; while (!e) { b.step(); e = first(b, 'enemy_1330_cbrush'); }
    const u = b.deployOperator('char_151_myrtle', 5, 3, 'DOWN');
    assert.ok(u, 'Myrtle deploys');
    while (e.alive && !e.removed && e.y < 6.5 && b.time < 200) b.step();
    const rush = packets.filter(p => p.target === u && p.tags.includes('offenderRush'));
    assert.equal(rush.length, 2, 'one pass: two packets');
    assert.equal(rush[0].amount, e.s.atk * 0.4);
    const speedPacket = rush.find(p => p.tags.includes('offenderSpeed'));
    assert.ok(speedPacket.speed > 0 && Math.abs(speedPacket.amount - speedPacket.speed * 800) < 1e-9, 'its own MOVE_SPEED x 800');
    assert.equal(e.blockedBy ?? null, null);
  }
  // A Defender with all three Block slots free stops it: only its first attack carries the bonus.
  {
    const { b, packets } = await battle('cw-5', ['char_122_beagle']);
    let e; while (!e) { b.step(); e = first(b, 'enemy_1330_cbrush'); }
    const u = b.deployOperator('char_122_beagle', 5, 3, 'DOWN');
    assert.ok(u && u.s.blockCnt >= 3, 'Beagle deploys with Block 3');
    // Block volume 3: Beagle must have all three slots free, so other enemies reaching her are cleared.
    while (!e.blockedBy && b.time < 200) {
      for (const x of u.blocking.slice()) if (x !== e) b.dealDamage(null, x, { amount: 1e9, type: 'true' });
      b.step();
    }
    assert.equal(e.blockedBy, u);
    const end = b.time + 12;
    while (b.time < end && e.alive && u.alive) b.step();
    const bonus = packets.filter(p => p.target === u && p.tags.includes('offenderCombat'));
    assert.equal(bonus.length, 2, 'two packets, once');
    assert.equal(packets.filter(p => p.tags.includes('offenderRush')).length, 0, 'a blocked Offender does not rush');
  }
});

test('Offender and Mk II (nativeCombat): emitted wind-up, release timing, slowDownMul scaling, and Stun cancel', async () => {
  for (const [stageId, enemyId] of [['cw-5', 'enemy_1330_cbrush'], ['cw-s-3-a', 'enemy_1330_cbrush_2']]) {
    const { stage } = await planStage(ctx, stageId, { waves: true });
    const b = new StandardBattle({ ...mvp, stage, enemies: { ...mvp.enemies, ...stage.enemies } },
      { operators: [{ ...defaultBuild(mvp.operators.char_122_beagle) }] }, { seed: 1, nativeCombat: true });
    b.life = 1e9; b.setViewport('fullscreen-workspace'); b.getPlayer('arkpedia').dp = 99;
    let u = null;
    for (let r = 0; r < stage.geometry.tileGrid.length && !u; r++)
      for (let c = 0; c < stage.geometry.tileGrid[0].length && !u; c++)
        try { u = b.deployOperator('char_122_beagle', r, c, 'DOWN'); } catch {}
    assert.ok(u, stageId);
    b.addBuff(u, { key: 'testTank', persist: true, mods: { hpPct: 50, blockCnt: 3 }, flags: { noAttack: true } });
    u.hp = u.s.maxHp;
    const e = b.spawnEnemy(enemyId, { pos: [u.tileR, u.tileC] });
    assert.equal(e.def.attackAnim, null, `${enemyId}: nativeCombat uses verified default attack clock`);
    assert.equal(Object.isFrozen(e.def), true, `${enemyId}: e.def remains frozen and unmutated`);
    // Step so the Offender gets blocked by Beagle and enters wind-up.
    const expectedBase = Math.fround(1.067);
    const swings = [], hits = [];
    b.on('damaged', c => { if (c.source === e && c.target === u) hits.push({ t: b.time, tags: c.dmg?.tags ?? [], isAttack: !!c.dmg?.isAttack }); });
    while (!swings.length && b.time < 5) {
      b.step();
      for (const ev of b.drainEvents()) if (ev[0] === 'atk' && ev[1] === e.id) swings.push({ t: b.time, info: ev[4] });
    }
    assert.equal(swings.length, 1, `${enemyId}: atk emitted at wind-up start`);
    assert.equal(swings[0].info.animation, 'Attack', `${enemyId}: emits Attack clip name`);
    assert.ok(Math.abs(swings[0].info.windup - expectedBase) <= 1e-4, `${enemyId}: emitted base windup (${swings[0].info.windup})`);
    assert.equal(hits.length, 0, `${enemyId}: no damage before release frame`);
    const start1 = swings[0].t;
    while (!hits.some(h => h.isAttack) && b.time < start1 + 3) b.step();
    const hit1 = hits.find(h => h.isAttack);
    assert.ok(hit1 && Math.abs((hit1.t - start1) - expectedBase) <= b.dt * 2, `${enemyId}: hit lands near 1.067 s (got ${(hit1?.t - start1).toFixed(3)})`);

    // Stun during the next wind-up cancels pending release cleanly (zero damage).
    swings.length = 0;
    const hitsBeforeCancel = hits.length;
    while (!swings.length && b.time < hit1.t + 5) {
      b.step();
      for (const ev of b.drainEvents()) if (ev[0] === 'atk' && ev[1] === e.id) swings.push({ t: b.time, info: ev[4] });
    }
    assert.equal(swings.length, 1, enemyId);
    b.applyStatus(e, 'stun', { duration: 1.5, force: true });
    const stunEnd = b.time + 1.4;
    while (b.time < stunEnd) b.step();
    b.drainEvents();
    assert.equal(hits.length, hitsBeforeCancel, `${enemyId}: stun during wind-up cancels pending Offender strike`);

    // Under 0.5x slowDownMul, the next swing's emitted windup and release both stretch to ~2.134 s.
    b.addBuff(e, { key: 'testSlow', persist: true, mods: { slowDownMul: 0.5 } });
    swings.length = 0;
    while (!swings.length && b.time < stunEnd + 6) {
      b.step();
      for (const ev of b.drainEvents()) if (ev[0] === 'atk' && ev[1] === e.id) swings.push({ t: b.time, info: ev[4] });
    }
    const slowStart = swings[0].t, hitsBeforeSlow = hits.length;
    assert.ok(Math.abs(swings[0].info.windup - expectedBase * 2) <= 1e-4, `${enemyId}: emitted slowed windup (${swings[0].info.windup})`);
    while (hits.length === hitsBeforeSlow && b.time < slowStart + 5) b.step();
    const slowElapsed = hits[hitsBeforeSlow].t - slowStart;
    assert.ok(Math.abs(slowElapsed - expectedBase * 2) <= b.dt * 3, `${enemyId}: expected ~2.134 s under 0.5x slowDownMul (got ${slowElapsed.toFixed(3)})`);
    assert.deepEqual(b.errors, [], enemyId);
  }
});
