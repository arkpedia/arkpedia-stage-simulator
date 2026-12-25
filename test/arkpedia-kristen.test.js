// SPDX-License-Identifier: GPL-3.0-or-later
// Kristen Wright (enemy_1543_cstlrs) and the Star Rings: the pinned contract and CW-10 played through both forms.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import records from '../data/arkpedia-enemy-records.json' with { type: 'json' };
import native from '../data/arkpedia-enemy-native-abilities.json' with { type: 'json' };
import { nativeComponents } from '../shared/arkpedia/enemy-support.js';
import { kristenNative, kristenParams } from '../shared/arkpedia/enemy-cstlrs-features.js';
import { ristarNative, ristarParams } from '../shared/arkpedia/enemy-ristar-features.js';
import { kristen } from '../server/sim/content/arkpedia-enemy-cstlrs.js';
import { loadContentContext, planStage } from '../tools/arkpedia/content-inventory.mjs';
import { StandardBattle } from '../server/sim/arkpedia.js';
import { defaultBuild } from '../shared/arkpedia/loadout.js';

const mvp = JSON.parse(await readFile(new URL('../data/arkpedia-mvp.json', import.meta.url)));

const K = records.enemies.enemy_1543_cstlrs.levels, R = records.enemies.enemy_1334_ristar.levels;

test('Kristen: both levels match the pinned prefab, templates, projectiles and clips', () => {
  const n = nativeComponents(native, 'enemy_1543_cstlrs');
  for (const lv of ['0', '1']) assert.equal(kristenNative(K[lv], n), true, `level ${lv}`);
  const p = kristenParams(K[1]);
  assert.deepEqual([p.form1.attackAnim.dur, p.form2.targets, p.form2.atk, p.star.cooldown, p.star.initial, p.capture2.invincible],
    [2, 2, .2, 30, 10, 5]);
  assert.equal(Math.fround(p.star.anim.release), Math.fround(.8));
  assert.deepEqual(p.reborn, { dur: 5, hpRatio: 1, invincible: 5, clips: { start: 1, end: 1 } });
  kristen.validate(p);
  assert.equal(kristenNative({ ...K[0], talents: { ...K[0].talents, bb: { ...K[0].talents.bb, 'P2Buff.atk': .3 } } }, n), false);
  assert.equal(kristenNative({ ...K[0], stats: { ...K[0].stats, rangeRadius: 3 } }, n), false);
});

test('Star Rings: the Debris levels carry their Star Ring numbers', () => {
  for (const lv of ['0', '1', '2']) assert.equal(ristarNative(R[lv]), true, `level ${lv}`);
  const s0 = ristarParams(R[0]).star, s1 = ristarParams(R[1]).star;
  assert.deepEqual([s0.close, s0.boom, s0.maxStack, s0.def, s0.res, s0.dr, s0.maxHp, s0.aspd, s0.move], [[1, 1.2], 7, 80, -4000, -80, .3, .5, -25, .1]);
  assert.deepEqual([s1.close, s1.boom, s1.maxStack, s1.def, s1.res, s1.dr], [[1.2, 1.4], 9, 120, -6000, -120, .35]);
  const bad = { ...R[0], talents: { ...R[0].talents, bb: { ...R[0].talents.bb, 'CloseAura.attack_speed': -30 } } };
  assert.equal(ristarNative(bad), false, 'a changed level-0 Star Ring talent is refused');
});

async function battle(id) {
  const { StandardBattle } = await import('../server/sim/arkpedia.js');
  const { defaultBuild } = await import('../shared/arkpedia/loadout.js');
  const { stage } = await planStage(await loadContentContext(), id, { waves: true });
  const mvp = JSON.parse(await readFile(new URL('../data/arkpedia-mvp.json', import.meta.url)));
  const b = new StandardBattle({ ...mvp, stage, enemies: { ...mvp.enemies, ...stage.enemies } },
    { operators: [{ ...defaultBuild(mvp.operators.char_151_myrtle) }] }, { seed: 1 });
  b.life = 1e9;
  return b;
}
const until = (b, t) => { while (b.time + 1e-9 < t && !b.finished) b.step(); };
const stepUntil = (b, ok, limit) => { while (!ok() && b.time < limit && !b.finished) b.step(); return ok(); };
const tile = e => `${Math.round(e.y)},${Math.round(e.x)}`;

test('CW-10: Kristen captures the farthest Debris, the Rings fight, Heat Death, the second form and its blasts', async () => {
  const b = await battle('cw-10');
  const debris = () => b.enemies.filter(e => e.mem.ristar && e.alive);
  const mode = t => debris().find(e => tile(e) === t)?.mem.ristarState.mode;
  let boss = null;
  assert.ok(stepUntil(b, () => (boss = b.enemies.find(e => e.defId === 'enemy_1543_cstlrs' && e.alive)), 200), 'Kristen arrives');
  const t0 = b.time;
  assert.deepEqual(debris().map(tile).sort(), ['1,8', '2,6', '3,3']);
  assert.equal(boss.mem.cstlrsImmuneP1, true);
  assert.equal(boss.mem.regularFormVisual.attack, 'Attack_A', 'first form on the *_A clips');
  assert.equal(b.applyStatus(boss, 'stun', { duration: 1 }), false, 'first form: immune to Stun');

  // BecomeStar: initial cooldown 10 s, Skill_A, the buff at 0.8 s; the farthest available Debris.
  until(b, t0 + 10.7);
  assert.deepEqual(debris().map(e => e.mem.ristarState.mode), [0, 0, 0]);
  until(b, t0 + 10.5);
  assert.equal(boss.mem.regularFormVisual.clip, 'Skill_A', 'BecomeStar plays Skill_A');
  until(b, t0 + 10.9);
  const far = debris().sort((x, y) => Math.hypot(y.x - boss.x, y.y - boss.y) - Math.hypot(x.x - boss.x, x.y - boss.y))[0];
  assert.equal(far.mem.ristarState.mode, 1, 'the farthest Debris becomes a Star Ring');
  assert.equal(far.mem.markerState.label, 'Star Ring', 'the board names and colours the Ring');
  assert.equal(boss.blockWeight, 2, '+1 block volume per Ring');
  assert.ok(Math.abs(boss.s.dmgTakenMul - .7) < 1e-9, 'damage taken x (1 - 0.3)');
  assert.equal(far.s.taunt, 0, 'taunt +1 over the Debris -1');

  // A Ring takes damage; DEF/RES fall from the second count.
  const before = far.s.def;
  b.dealDamage(null, far, { amount: 10, type: 'true', sourceless: true });
  assert.equal(far.s.def, before, 'one count: no modifier yet');
  b.dealDamage(null, far, { amount: 10, type: 'true', sourceless: true });
  assert.equal(far.s.def, before - 4000 * 2 / 80);
  // The lethal hit is cancelled and the Ring returns to Default with 0.5 s INVINCIBLE and full HP.
  b.dealDamage(null, far, { amount: 1e6, type: 'true', sourceless: true });
  assert.equal(far.mem.ristarState.mode, 0);
  assert.equal(far.hp, far.s.maxHp);
  assert.equal(far.mem.markerState, null, 'back to the plain Debris marker');
  assert.ok(far.s.flags.invulnerable);
  assert.equal(boss.blockWeight, 1);
  assert.ok(Math.abs(boss.s.dmgTakenMul - 1) < 1e-9);

  // Second capture, then the Ring hits operators in its 3x3 square every second and slows their attacks.
  assert.ok(stepUntil(b, () => debris().some(e => e.mem.ristarState.mode === 1), t0 + 60), 'BecomeStar again after its cooldown');
  const ring = debris().find(e => e.mem.ristarState.mode === 1);
  const [r, c] = tile(ring).split(',').map(Number);
  let op = null;
  b.setViewport('fullscreen-workspace'); b.getPlayer('arkpedia').dp = 99;
  for (const [dr, dc] of [[0, 1], [0, -1], [1, 0], [-1, 0], [1, 1], [-1, -1], [1, -1], [-1, 1]]) {
    try { op = b.deployOperator('char_151_myrtle', r + dr, c + dc, 'RIGHT'); } catch { op = null; }
    if (op) break;
  }
  assert.ok(op, 'an operator next to the Ring');
  b.step();
  assert.ok(op.findBuff('enemy_ristar_close_debuff'), 'CloseAura: -25 ASPD');
  const hp = op.hp;
  until(b, b.time + 1.05);
  assert.ok(op.hp < hp, 'CloseAttack: Arts every second through Kristen');

  // Heat Death: Kristen's first knock-out blasts every Ring (2 s), which returns to Default; the revive takes 5 s.
  b.dealDamage(null, boss, { amount: boss.s.maxHp * 2, type: 'true', sourceless: true });
  assert.ok(boss.alive, 'the first knock-out revives');
  assert.equal(boss.mem.regularFormVisual.clip, 'Revive_1');
  assert.equal(ring.mem.ristarState.mode, 0);
  assert.ok(ring.s.flags.invulnerable && ring.mem.ristarState.unmovableUntil > b.time);
  const ko = b.time, booms = [];
  b.on('damageFinal', c => { if (c.dmg?.tags?.includes('ristarBoom')) booms.push([Math.round((b.time - ko) * 30), c.target === op, c.amount]); });
  until(b, b.time + 2.05);
  assert.deepEqual(booms, [[60, true, 700]], 'RistarBoom 2 s later: 7 x the Debris ATK 100, Arts, every operator');
  assert.equal(boss.mem.regularFormVisual.clip, 'Revive_2', 'held after Revive_1');
  until(b, b.time + 2.1);
  assert.equal(boss.mem.regularFormVisual.clip, 'Revive_3', 'the last second of the revive');
  until(b, b.time + 1);
  assert.equal(boss.mem.regularFormVisual.attack, 'Attack_B', 'second form on the *_B clips');
  // Second form: ATK +20 %, two targets, every available Debris captured into StarP2 (5 s INVINCIBLE, +50 % max HP).
  assert.equal(boss.mem.cstlrsImmuneP1, false);
  assert.equal(boss.profile.maxTargets, 2);
  assert.equal(Math.round(boss.s.atk), 720);
  until(b, b.time + .3);
  for (const e of debris()) {
    assert.equal(e.mem.ristarState.mode, 2, `${tile(e)} is a second-form Ring`);
    assert.equal(e.s.maxHp, 18000);
    assert.equal(e.hp, 18000);
  }
  assert.equal(boss.blockWeight, 4);

  // A second-form Ring destroyed: AfterBoom, the blast, and +10 % move speed for every other enemy.
  const p2 = debris()[0];
  until(b, b.time + 5);
  b.dealDamage(null, p2, { amount: 1e6, type: 'true', sourceless: true });
  assert.equal(p2.mem.ristarState.mode, 3);
  assert.equal(p2.mem.markerState.label, undefined, 'a spent Ring is dimmed, keeping its name');
  assert.equal(boss.blockWeight, 3);
  b.step();
  assert.ok(Math.abs((boss.findBuff('enemy_ristar_death_buff')?.mods.movePct ?? 0) - .1) < 1e-9, 'DeathGlobalBuff');
  assert.equal(p2.findBuff('enemy_ristar_death_buff'), null, 'not on the Debris');

  // Kristen's final death (her two Rings cut the hit to 0.49x): 1 s later every StarP2 Ring blasts into AfterBoom.
  b.dealDamage(null, boss, { amount: boss.s.maxHp * 3, type: 'true', sourceless: true });
  assert.equal(boss.alive, false);
  until(b, b.time + 1.05);
  assert.deepEqual(debris().map(e => e.mem.ristarState.mode), [3, 3, 3]);
});

test('CW-S-4 Challenge: the Star Ring rune adds to the aura and the damage cut over level 1', async () => {
  const { stage, blockers } = await planStage(await loadContentContext(), 'cw-s-4_challenge_mode', { waves: true });
  assert.deepEqual(blockers, []);
  const star = ristarParams(stage.enemies.enemy_1334_ristar).star;
  assert.equal(star.aspd, -60, 'CloseAura.attack_speed -25 - 35');
  assert.ok(Math.abs(star.dr - .45) < 1e-9, 'StarMark.damage_resistance 0.35 + 0.1');
  assert.equal(star.maxStack, 120);
});

test('Kristen (nativeCombat): Attack_A/Attack_B wind-up, slowDownMul scaling, form-1 Stun immunity, form-2 Stun cancel, and BecomeStar slowDownMul', async () => {
  const { stage } = await planStage(await loadContentContext(), 'cw-10', { waves: true });
  const b = new StandardBattle({ ...mvp, stage, enemies: { ...mvp.enemies, ...stage.enemies } },
    { operators: [{ ...defaultBuild(mvp.operators.char_122_beagle) }, { ...defaultBuild(mvp.operators.char_123_fang) }] }, { seed: 1, nativeCombat: true });
  b.life = 1e9; b.setViewport('fullscreen-workspace'); b.getPlayer('arkpedia').dp = 99;
  const tiles = [];
  for (let r = 1; r <= 5 && tiles.length < 2; r++)
    for (let c = 5; c <= 9 && tiles.length < 2; c++)
      if (!b.placementError('char_122_beagle', r, c)) tiles.push([r, c]);
  assert.equal(tiles.length, 2, 'two melee tiles in Kristen range');
  const u1 = b.deployOperator('char_122_beagle', tiles[0][0], tiles[0][1], 'LEFT');
  const u2 = b.deployOperator('char_123_fang', tiles[1][0], tiles[1][1], 'LEFT');
  assert.ok(u1 && u2);
  for (const u of [u1, u2]) { b.addBuff(u, { key: 'testTank', persist: true, mods: { hpPct: 50 }, flags: { noAttack: true } }); u.hp = u.s.maxHp; }
  const boss = b.spawnEnemy('enemy_1543_cstlrs', { pos: tiles[0] });
  b.addBuff(boss, { key: 'testHold', persist: true, flags: { noMove: true } });
  const swings = [], shots = [];
  const origAddProj = b.addProjectile.bind(b);
  b.addProjectile = spec => { if (spec.source === boss) shots.push({ t: b.time, target: spec.target }); return origAddProj(spec); };

  // Form 1: Attack_A wind-up (~0.933 s), 1 target; immune to Stun so the swing still releases on time.
  while (!swings.length && b.time < 5) {
    b.step();
    for (const ev of b.drainEvents()) if (ev[0] === 'atk' && ev[1] === boss.id) swings.push({ t: b.time, info: ev[4] });
  }
  assert.equal(swings.length, 1);
  assert.equal(swings[0].info.animation, 'Attack_A');
  assert.equal(shots.length, 0, 'projectile waits for Attack_A hit release');
  b.applyStatus(boss, 'stun', { duration: 1 });
  assert.equal(boss.s.flags.stun, false, 'form 1 is immune to Stun');
  while (!shots.length && b.time < swings[0].t + 3) b.step();
  assert.equal(shots.length, 1, 'form 1 fires 1 projectile');
  assert.ok(Math.abs((shots[0].t - swings[0].t) - Math.fround(0.93333334)) <= b.dt * 2,
    `Attack_A release near 0.933 s (got ${(shots[0].t - swings[0].t).toFixed(3)})`);

  // Form 1 BecomeStar cast respects slowDownMul (0.5x doubles the 0.8 s release to ~1.6 s).
  b.addBuff(boss, { key: 'testSlow', persist: true, mods: { slowDownMul: 0.5 } });
  const availCount = () => b.enemies.filter(o => o.alive && o.mem.ristarApi?.available()).length;
  let castStart = null;
  while (castStart === null && b.time < 20) {
    b.step();
    if (boss.findBuff('ab:cstlrsCast')) castStart = b.time;
  }
  assert.ok(castStart !== null, 'BecomeStar cast begins');
  const beforeAvail = availCount();
  while (availCount() === beforeAvail && b.time < castStart + 3) b.step();
  const castRelease = b.time - castStart;
  assert.ok(Math.abs(castRelease - Math.fround(0.8) * 2) <= b.dt * 4,
    `BecomeStar release stretches to ~1.6 s under 0.5x slowDownMul (got ${castRelease.toFixed(3)})`);
  b.removeBuff(boss, 'testSlow');

  // Transition to Form 2 mid-BecomeStar cast: Attack_B (0.8 s hit), 2 targets, noAttack restored, Stun cancels wind-up.
  assert.ok(boss.findBuff('ab:cstlrsCast'), 'KO occurs mid-BecomeStar cast');
  b.dealDamage(null, boss, { amount: boss.s.maxHp * 2, type: 'true', sourceless: true });
  b.drainEvents();
  swings.length = 0; shots.length = 0;
  while (boss.mem.cstlrsImmuneP1 !== false && b.time < 30) {
    b.step();
    for (const ev of b.drainEvents()) if (ev[0] === 'atk' && ev[1] === boss.id) swings.push({ t: b.time, info: ev[4] });
  }
  assert.equal(boss.profile.noAttack, false, 'mid-BecomeStar KO does not leave Form 2 disarmed');
  assert.equal(boss.profile.maxTargets, 2);
  while (!swings.length && b.time < 40) {
    b.step();
    for (const ev of b.drainEvents()) if (ev[0] === 'atk' && ev[1] === boss.id) swings.push({ t: b.time, info: ev[4] });
  }
  assert.equal(swings.length, 2, 'Form 2 emits atk for both targets on the same tick');
  assert.equal(swings[0].t, swings[1].t);
  assert.equal(swings[0].info.animation, 'Attack_B');
  assert.equal(swings[1].info.animation, 'Attack_B');
  assert.equal(shots.length, 0, 'Attack_B waits for hit release');
  b.applyStatus(boss, 'stun', { duration: 1.5 });
  assert.equal(boss.s.flags.stun, true, 'form 2 can be stunned');
  const stunEnd = b.time + 1.4;
  while (b.time < stunEnd) b.step();
  b.drainEvents();
  assert.equal(shots.length, 0, 'form 2 Stun during wind-up cancels both projectiles');

  // Under 0.5x slowDownMul, Attack_B wind-up doubles (~1.6 s) and fires 2 projectiles at distinct targets.
  b.addBuff(boss, { key: 'testSlow', persist: true, mods: { slowDownMul: 0.5 } });
  swings.length = 0;
  while (!swings.length && b.time < stunEnd + 10) {
    b.step();
    for (const ev of b.drainEvents()) if (ev[0] === 'atk' && ev[1] === boss.id) swings.push({ t: b.time, info: ev[4] });
  }
  assert.equal(swings.length, 2, 'slowed Form 2 emits atk for both targets on the same tick');
  assert.equal(swings[0].t, swings[1].t);
  const slowStart = swings[0].t;
  assert.ok(Math.abs(swings[0].info.windup - Math.fround(0.8) * 2) <= 1e-5, `Attack_B visual.windup doubles under 0.5x slowDownMul (${swings[0].info.windup})`);
  while (shots.length < 2 && b.time < slowStart + 5) b.step();
  assert.equal(shots.length, 2, 'form 2 fires 2 projectiles on completed swing');
  assert.notEqual(shots[0].target, shots[1].target, 'two distinct targets');
  assert.ok(Math.abs((shots[0].t - slowStart) - Math.fround(0.8) * 2) <= b.dt * 3,
    `Attack_B release stretches to ~1.6 s under 0.5x slowDownMul (got ${(shots[0].t - slowStart).toFixed(3)})`);
  assert.deepEqual(b.errors, []);
});
