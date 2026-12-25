// SPDX-License-Identifier: GPL-3.0-or-later
// The six-star operators of the CN client 26-12-16: every talent and skill on a quiet stage.
import test from 'node:test';
import assert from 'node:assert/strict';
import { near, advance } from './helpers/mon3tr-fixture.js';
import { GUARD, MELEE, cast, enemy, make, until } from './helpers/later-cn-fixture.js';
import { KALTON, NIGHTMARE, PIERCE, kaltons } from '../server/sim/content/arkpedia-later-cn-morphs.js';

const OXI = 'char_4247_oxi', CLEM = 'char_4231_clemnt', TERR = 'char_4246_dminon', TOCK = 'char_4244_tocka', MORP = 'char_4152_morphs';
const tagged = (f, tag) => f.hits.filter(h => h.tags.includes(tag));
const bbOf = (f, key) => f.u.def.talents.find(t => t.bb[key] != null).bb;
const has = (unit, status) => unit.buffs.some(x => (x.status ?? x.key) === status);
const blow = (f, from, to, amount = 1000, type = 'phys') => f.b.dealDamage(from, to, { amount, type, isAttack: true, canDodge: false, applyWay: 'melee' });

// --- Talulah
test('Talulah burns by a share of her arts damage and saves up strength while she holds back', () => {
  const f = make(OXI), t = bbOf(f, 'arcane_max'); f.u.skill.setSpTotal(0); advance(f.b, 6.6); assert.equal(f.u.findBuff('oxi:arcane').stacks, 6);
  const e = enemy(f, 3, 5); let element = 0; f.b.on('damaged', h => { if (h.type === 'element') element += h.amount; });
  until(f.b, () => f.hits.some(h => h.type === 'arts')); const hit = f.hits.find(h => h.type === 'arts');
  near(hit.amount, f.u.s.atk * (1 + 5 * t.arcane_step), f.u.s.atk * t.arcane_step + 1); near(element, hit.amount * t.ep_damage_ratio, 1); assert.ok(f.u.findBuff('oxi:arcane').stacks < 6); assert.ok(e.alive);
});
test('Talulah: an enemy whose burn bursts leaves fire that hurts ground enemies, at most 25 tiles', () => {
  const f = make(OXI), t = bbOf(f, 'field_atk_scale'), e = enemy(f, 3, 7); f.u.skill.setSpTotal(0);
  f.b.dealDamage(f.u, e, { amount: 1000, type: 'element', element: 'burn', canDodge: false }); assert.ok(e.findBuff('burnBurst')); const from = f.b.time;
  advance(f.b, t.field_duration + 1); const fire = tagged(f, 'oxi:fire'); near(fire.length, Math.floor(t.field_duration / t.field_interval), 1); near(fire[0].amount, f.u.s.atk * t.field_atk_scale, f.u.s.atk * .05);
  assert.ok(fire.at(-1).time <= from + t.field_duration + .1);
});
test('Talulah S1 strikes and frightens all ground enemies on one tile; S2 answers an attack', () => {
  const one = make(OXI, 1), a = enemy(one, 3, 5), c = enemy(one, 3, 5), far = enemy(one, 3, 6), bb = one.u.def.skill.bb; one.u.skill.setSpTotal(one.u.skill.spCost); until(one.b, () => has(a, 'fear') && has(c, 'fear'), 5);
  assert.ok(!has(far, 'fear')); near(one.hits.filter(h => h.type === 'arts' && h.target === a)[0].amount, one.u.s.atk * bb.atk_scale, one.u.s.atk * bb.atk_scale * .19);
  const two = make(OXI, 2), foe = enemy(two, 3, 5), b2 = two.u.def.skill.bb; two.u.skill.setSpTotal(two.u.skill.spCost * 5); assert.equal(two.u.skill.charges, 5); assert.equal(two.b.activateOperator(OXI) || false, false);
  const hp = two.u.hp, atk = two.u.s.atk; near(blow(two, foe, two.u, 1000, 'arts'), 1000 * (1 - two.u.s.res / 100) * (1 - b2.damage_resistance), 1); assert.equal(two.u.skill.charges, 4); assert.ok(two.u.hp < hp);
  assert.equal(two.u.findBuff('oxi:stack').stacks, 1); near(two.u.s.atk, atk + two.u.base.atk * b2.atk, atk * .1); blow(two, foe, two.u, 10); assert.equal(two.u.skill.charges, 4);
  until(two.b, () => tagged(two, 'oxi:counter').length, 2); near(tagged(two, 'oxi:counter')[0].amount, two.u.s.atk * b2.retaliate_atk_scale, two.u.s.atk * .6);
  advance(two.b, b2.skill_duration); assert.ok(!has(two.u, 'sanctuary')); blow(two, foe, two.u, 10); assert.equal(two.u.skill.charges, 3); assert.equal(two.u.findBuff('oxi:stack').stacks, 2);
});
test('Talulah S3 sends rows of fire that burst on the first enemy, wider in its second half', () => {
  const f = make(OXI, 3), e = enemy(f, 3, 6), beside = enemy(f, 4, 6), bb = f.u.def.skill.bb; let fires = 0; const add = f.b.addProjectile.bind(f.b); f.b.addProjectile = p => { fires++; return add(p); };
  cast(f); advance(f.b, .7); const rows = fires; assert.ok(rows >= 3 && rows <= 5); until(f.b, () => tagged(f, 'oxi:wave').length >= 4, 12); assert.ok(beside.alive);
  const [first, second] = tagged(f, 'oxi:wave').filter(h => h.target === e); near(second.amount / first.amount, bb.same_wave_repeat_damage_scale, .03); assert.equal(first.type, 'arts');
  assert.equal(f.hits.filter(h => h.type === 'arts' && !h.tags.length).length, 0); f.b.dealDamage(f.u, e, { amount: 1e4, type: 'element', element: 'burn', canDodge: false }); f.hits.length = 0;
  until(f.b, () => tagged(f, 'oxi:wave').length, 6); assert.equal(tagged(f, 'oxi:wave').find(h => h.target === e).type, 'elemental'); advance(f.b, 19 - f.b.time); const from = fires; advance(f.b, 2.1); assert.ok(fires - from >= 6); assert.ok(f.u.skill.active);
});

// --- Clementia
test('Clementia strikes harder at times, more often against lowered DEF, and guards her front', () => {
  const share = low => { const f = make(CLEM), e = enemy(f, 3, 5); f.u.skill.setSpTotal(0); f.b.on('spGain', c => { if (c.unit === f.u) c.amount = 0; }); if (low) { e.base.def = 100; f.b.addBuff(e, { key: 'fixture:def', mods: { defFlat: -100 } }); }
    advance(f.b, 400); const all = f.hits.filter(h => h.type === 'phys'); assert.deepEqual(f.b.errors, []); return all.filter(h => h.tags.includes('clemnt:verdict')).length / all.length; };
  near(share(false), .25, .08); near(share(true), .5, .09);
  const f = make(CLEM), t = bbOf(f, 'damage_resistance_normal'), ahead = enemy(f, 3, 6), behind = enemy(f, 3, 1), net = 2000 - f.u.s.def;
  near(blow(f, ahead, f.u, 2000), net * (1 - t.damage_resistance_normal), 2); f.u.hp = f.u.s.maxHp; near(blow(f, behind, f.u, 2000), net, 2);
  f.u.hp = f.u.s.maxHp; ahead.tags = new Set(['seamonster']); near(blow(f, ahead, f.u, 2000), net * (1 - t.damage_resistance_seamonster), 2);
});
test('Clementia S1 erodes; S2 carries light enemies three tiles and leaves a whirlpool', () => {
  const one = make(CLEM, 1), e = enemy(one, 3, 5); one.u.skill.setSpTotal(one.u.skill.spCost); until(one.b, () => e.elem.erosion > 0, 5); near(e.elem.erosion, one.hits.filter(h => h.type === 'phys').at(-1).amount * one.u.def.skill.bb.ep_damage_ratio, 2);
  const f = make(CLEM, 2, { at: [3, 3, 'RIGHT'] }), a = enemy(f, 3, 4), heavy = enemy(f, 3, 4), bb = f.u.def.skill.bb; heavy.base.massLevel = 9; heavy.markDirty(); void heavy.s; cast(f);
  until(f.b, () => a.findBuff('clemnt:carried'), 2); assert.ok(!heavy.findBuff('clemnt:carried')); until(f.b, () => a.findBuff('clemnt:pool'), 3); near(a.x, 6, .7); near(heavy.x, 4, .01); near(a.findBuff('clemnt:pool').mods.moveMul, .3);
  advance(f.b, 2.2); const pool = tagged(f, 'clemnt:pool').filter(h => h.target === a); assert.equal(pool.length, 2); near(pool[0].amount / f.u.s.atk, bb['attack@physical_atk_scale'], bb['attack@physical_atk_scale'] * .51); assert.ok(a.elem.erosion >= 400 - 1); assert.ok(!a.findBuff('clemnt:pool'));
});
test('Clementia S3: each erosion burst on the field costs a shell and brings three waves', () => {
  const f = make(CLEM, 3), e = enemy(f, 4, 8), side = enemy(f, 4, 7), off = enemy(f, 1, 8); cast(f); const left = f.u.skill.ammoLeft; assert.equal(left, 10);
  f.b.dealDamage(f.u, e, { amount: 1000, type: 'element', element: 'erosion', canDodge: false }); assert.equal(f.u.skill.ammoLeft, left - 1); advance(f.b, 3.6);
  for (const x of [e, side]) { const sea = tagged(f, 'clemnt:sea').filter(h => h.target === x); assert.equal(sea.filter(h => h.type === 'phys').length, 3); assert.equal(sea.filter(h => h.type === 'elemental').length, 3); }
  assert.equal(tagged(f, 'clemnt:sea').filter(h => h.target === off).length, 0); enemy(f, 3, 5); const before = f.u.skill.ammoLeft; advance(f.b, 1.5); assert.equal(f.u.skill.ammoLeft, before); assert.ok(f.u.stats.attacks > 0);
});

// --- Территория
test('Территория: her Kingdom slows and hurts, and collapses when she leaves', () => {
  const f = make(TERR), t = bbOf(f, 'attack_speed'), end = bbOf(f, 'stun'), e = enemy(f, 3, 5), out = enemy(f, 3, 8); advance(f.b, 2.05); near(f.u.s.dodgePhys, .5); near(f.u.s.dodgeArts, .5);
  near(e.findBuff('dminon:kingdom').mods.aspd, t.attack_speed); assert.ok(!out.findBuff('dminon:kingdom')); assert.equal(tagged(f, 'dminon:kingdom').length, 2); const atk = f.u.s.atk; near(tagged(f, 'dminon:kingdom')[0].amount, atk * t.atk_scale, 1);
  f.b.retreat(f.u); advance(f.b, .1); assert.ok(has(e, 'stun')); assert.equal(tagged(f, 'dminon:end').length, 1); near(tagged(f, 'dminon:end')[0].amount, atk * end.atk_scale, 2); advance(f.b, .1); assert.ok(!e.findBuff('dminon:kingdom'));
});
test('Территория S1 slows each enemy once; S2 forbids dodging and stays the second time; S3 spreads', () => {
  const one = make(TERR, 1), e = enemy(one, 3, 5); cast(one); advance(one.b, .1); assert.ok(has(e, 'sluggish')); advance(one.b, 6); assert.ok(!has(e, 'sluggish'));
  const two = make(TERR, 2), d = enemy(two, 3, 5); two.b.addBuff(d, { key: 'fixture:dodge', mods: { dodgePhys: .9 } }); cast(two); advance(two.b, .1); near(d.s.dodgePhys, 0); advance(two.b, 21); assert.ok(!two.u.skill.active); advance(two.b, .1); near(d.s.dodgePhys, .9);
  cast(two); advance(two.b, 40); assert.ok(two.u.skill.active); near(two.u.findBuff('dminon:again').mods.aspd, two.u.def.skill.bb.attack_speed);
  const f = make(TERR, 3), g = f.b.deployOperator(GUARD, 3, 3, 'LEFT'), far = enemy(f, 0, 8); cast(f); advance(f.b, .1); assert.ok(!far.findBuff('dminon:kingdom')); blow(f, far, g, 10); advance(f.b, .2);
  assert.equal(tagged(f, 'dminon:spread').length, 1); near(tagged(f, 'dminon:spread')[0].amount, f.u.s.atk * f.u.def.skill.bb['attack@aoe_atk_scale'], 2); assert.ok(far.findBuff('dminon:kingdom')); assert.equal(f.u.mem.dminonSpread.size, 3);
  blow(f, far, g, 10); advance(f.b, .1); assert.equal(tagged(f, 'dminon:spread').length, 1); advance(f.b, 40); assert.equal(f.u.mem.dminonSpread.size, 0); assert.ok(!far.findBuff('dminon:kingdom'));
});

// --- Тоска
test('Тоска S1 waits on three operators; a hit gives a fading shield, stuns the attacker and heals', () => {
  const f = make(TOCK, 1), g = f.b.deployOperator(GUARD, 3, 4, 'RIGHT'), e = enemy(f, 3, 7), bb = f.u.def.skill.bb; f.u.skill.setSpTotal(f.u.skill.spCost); until(f.b, () => g.findBuff('tocka:guard') && f.u.findBuff('tocka:guard'), 4); assert.ok(f.u.findBuff('tocka:next'));
  const atk = f.u.s.atk, sp = f.u.skill.sp; g.hp = 100; blow(f, e, g, 60); advance(f.b, .05); assert.ok(!g.findBuff('tocka:guard')); assert.ok(has(e, 'stun')); near(g.findBuff('tocka:shield').shield, atk * bb.shield_atk_scale, atk * .1); assert.ok(g.hp > 100); assert.ok(f.u.skill.sp >= sp + bbOf(f, 'heal_scale').sp - .01);
  advance(f.b, 5); near(g.findBuff('tocka:shield').shield, atk * bb.shield_atk_scale / 2, atk * .1);
});
test('Тоска: the next arrow after an effect weakens and hurts around its target', () => {
  const f = make(TOCK, 1), t = bbOf(f, 'attack@projectile_range'); f.u.skill.setSpTotal(f.u.skill.spCost); until(f.b, () => f.u.findBuff('tocka:next'), 4); const e = enemy(f, 3, 4), c = enemy(f, 3, 5);
  until(f.b, () => e.findBuff('tocka:snow') && c.findBuff('tocka:snow'), 6); assert.ok(has(e, 'weaken')); assert.ok(!f.u.findBuff('tocka:next')); advance(f.b, 9); const seconds = t['attack@t2_buff_duration'], snow = tagged(f, 'tocka:snow').filter(h => h.target === e); assert.equal(snow.length, seconds); near(snow[0].amount, f.u.s.atk * t['attack@t2_magic_atk_scale'], 2);
});
test('Тоска S2 speeds an ally up and uses its skill; S3 passes its bloom on', () => {
  const two = make(TOCK, 2), m = two.b.deployOperator(MELEE, 3, 4, 'RIGHT'); m.skill.setSpTotal(0); two.u.skill.setSpTotal(two.u.skill.spCost); until(two.b, () => m.findBuff('tocka:urge'), 4); assert.ok(!m.findBuff('tocka:haste')); m.skill.setSpTotal(m.skill.spCost); until(two.b, () => m.findBuff('tocka:haste'), 1);
  near(m.findBuff('tocka:haste').mods.aspd, 50);
  const f = make(TOCK, 3), g = f.b.deployOperator(GUARD, 3, 4, 'RIGHT'), h = f.b.deployOperator(MELEE, 3, 3, 'RIGHT'), bb = f.u.def.skill.bb; g.skill.setSpTotal(g.skill.spCost - 6); h.skill.setSpTotal(0); cast(f); assert.ok(g.findBuff('tocka:spring')); const before = g.skill.sp;
  advance(f.b, 2.1); near(g.skill.sp - before, 2 * (1 + bb.bonus_sp), 1.2); g.skill.setSpTotal(g.skill.spCost); if (!g.skill.active) g.skill.activate('manual'); advance(f.b, .1); near(g.findBuff('tocka:bloom').mods.atkPct, bb.bonus_init_atk); assert.ok(f.u.findBuff('tocka:bloom')); assert.ok(!g.findBuff('tocka:spring'));
  advance(f.b, 1); assert.ok(h.findBuff('tocka:spring')); advance(f.b, 9); near(g.findBuff('tocka:bloom').mods.atkPct, bb.bonus_init_atk - .8, .09);
});

// --- Morpheus
const rise = (f, n) => { for (let i = 0; i < n; i++) f.u.mem.morphs.rise(null); advance(f.b, .2); return kaltons(f.b, f.u); };
test('Morpheus: enemies that fall raise Kaltons, at most four, then they grow; they leave with him', () => {
  const f = make(MORP), e = enemy(f, 3, 4); f.b.kill(e, f.u); advance(f.b, .2); const [k] = kaltons(f.b, f.u); assert.equal(k.defId, KALTON); assert.deepEqual([k.tileR, k.tileC], [3, 4]); assert.equal(k.s.blockCnt, 1);
  assert.equal(rise(f, 3).length, 4); rise(f, 1); const grown = kaltons(f.b, f.u).filter(t => t.mem.layers); assert.equal(kaltons(f.b, f.u).length, 4); assert.equal(grown.length, 1); assert.equal(grown[0].s.blockCnt, 2);
  f.b.dealDamage(f.u, grown[0], { amount: 1e6, type: 'true', canDodge: false }); assert.ok(grown[0].alive); assert.equal(grown[0].mem.layers, 0); near(grown[0].hp, grown[0].s.maxHp); advance(f.b, .3); assert.equal(kaltons(f.b, f.u).reduce((n, t) => n + 1 + t.mem.layers, 0), 5);
  f.b.retreat(f.u); advance(f.b, .1); assert.equal(kaltons(f.b, f.u).length, 0); assert.deepEqual(f.b.errors, []);
});
test('Morpheus: a Kalton wears down resistance, bumps when it falls, and S1 grows with each fall', () => {
  const f = make(MORP), t = bbOf(f, 'damage_scale'), e = enemy(f, 3, 4); f.u.skill.setSpTotal(0); const [k] = rise(f, 1); k.x = k.tileC; e.x = k.x; e.y = k.y; f.b._buildEnemyIndex(); until(f.b, () => e.findBuff(PIERCE), 5);
  advance(f.b, 25); assert.equal(e.findBuff(PIERCE).stacks, t['morphs_t_2[penetrate].max_stack_cnt']); e.base.res = 50; e.markDirty(); f.hits.length = 0; until(f.b, () => f.hits.some(h => h.type === 'arts' && !h.tags.length), 5); near(f.hits.find(h => !h.tags.length).amount, f.u.s.atk * (1 - (50 - t['morphs_t_2[penetrate].max_stack_cnt'] * t.pen_per_stack) / 100), 2);
  f.hits.length = 0; f.b.kill(k, f.u); advance(f.b, 1.5); assert.equal(tagged(f, 'morphs:bump').length, 5); assert.equal(f.u.mem.morphs.stars, 1);
  const bb = f.u.def.skill.bb; f.hits.length = 0; e.base.res = 0; e.markDirty(); f.b.removeBuff(e, PIERCE); cast(f); until(f.b, () => tagged(f, 'morphs:stars').length, 3); near(tagged(f, 'morphs:stars').find(h => h.target === e).amount, f.u.s.atk * bb.base_atk_scale * (1 + bb.extra_atk_scale), 3);
});
test('Morpheus S2: sleep becomes a nightmare that ends with a blast and raises a Kalton', () => {
  const f = make(MORP, 2), e = enemy(f, 3, 4), n = enemy(f, 3, 5), bb = f.u.def.skill.bb; cast(f); f.b.applyStatus(e, 'sleep', { source: f.u, duration: 4 }); assert.ok(e.findBuff(NIGHTMARE)); assert.ok(!has(e, 'sleep')); assert.ok(!e.canAct); advance(f.b, .2); assert.ok(kaltons(f.b, f.u).length >= 1);
  f.b.dealDamage(f.u, e, { amount: e.s.maxHp * .41, type: 'true', canDodge: false }); advance(f.b, .1); const blast = tagged(f, 'morphs:wake'); assert.deepEqual(new Set(blast.map(h => h.target)), new Set([e, n])); near(blast[0].amount, f.u.s.atk * bb['attack@wake_atk_scale'], f.u.s.atk * .3);
  until(f.b, () => n.findBuff(NIGHTMARE) || e.findBuff(NIGHTMARE), 20);
});
test('Morpheus S3: four Kaltons at once, they take his damage, and an operator may replace one', () => {
  const f = make(MORP, 3), e = enemy(f, 3, 7); cast(f); advance(f.b, .3); const all = kaltons(f.b, f.u); assert.equal(all.length, 4); const hp = f.u.hp, low = all[2], res = 1 - f.u.s.res / 100; low.hp = 1000;
  near(blow(f, e, f.u, 1000, 'arts'), 1000 * res * .1, 1); near(hp - f.u.hp, 100 * res, 1); advance(f.b, .05); near(low.hp, 1000 - 900 * res, 60);
  const g = f.b.deployOperator(GUARD, all[0].tileR, all[0].tileC, 'RIGHT'); assert.ok(g?.alive); assert.ok(!all[0].alive); advance(f.b, 36); const [k] = kaltons(f.b, f.u); assert.ok(k); assert.throws(() => f.b.deployOperator(MELEE, k.tileR, k.tileC, 'RIGHT'), /occupied/);
});
