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
