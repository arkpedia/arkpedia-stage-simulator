// SPDX-License-Identifier: GPL-3.0-or-later
// The operators of the CN client 26-12-16: their stats, traits, talents and skills on a quiet stage, then a real clear.
import test from 'node:test';
import assert from 'node:assert/strict';
import data from '../data/arkpedia-mvp.json' with { type: 'json' };
import release from '../data/arkpedia-cn-release-26-12-16.json' with { type: 'json' };
import { StandardBattle } from '../server/sim/arkpedia.js';
import { defaultBuild, recordFor } from '../shared/arkpedia/loadout.js';
import { LATER_CN_OPERATORS } from '../shared/arkpedia/later-cn-operators.js';
import { deployRegularSummon } from '../server/sim/content/arkpedia-summon-deck.js';
import { near, advance } from './helpers/mon3tr-fixture.js';

const GUARD = 'char_122_beagle', MELEE = 'char_208_melan', IDS = Object.keys(LATER_CN_OPERATORS);
const HERD = 'char_4170_hdbell', OLGA = 'char_4245_alga', RENA = 'char_4241_renatu', CALE = 'char_4169_caledo', HOME = 'char_4232_hbound', TOLE = 'char_393_toledo', ROLA = 'char_4240_roland';
function make(id, skill = 1, { rank = 10, at, elite = 2 } = {}) {
  const d = structuredClone(data); d.stage.geometry.waves[0].spawns = []; d.stage.battle.dp_per_second = 0;
  const op = d.operators[id], high = op.position === 'RANGED', build = { ...defaultBuild(op), elite, level: elite === 2 ? op.phases[2].maxLevel : 1, skillId: op.skills[skill - 1].id, skillRank: rank };
  const b = new StandardBattle(d, { operators: [build, defaultBuild(d.operators[GUARD]), defaultBuild(d.operators[MELEE])] });
  b.autoFinish = false; b.setViewport('fullscreen-workspace'); b.getPlayer('arkpedia').dp = 99; b.timeLimit = 1000;
  const [row, col, dir] = at ?? (high ? [2, 4, 'UP'] : [3, 4, 'RIGHT']), dp = b.dp, u = b.deployOperator(id, row, col, dir); assert.ok(u, `${id} deploys`);
  const hits = []; b.on('damaged', h => { if (h.source === u || h.credit === u) hits.push({ time: b.time, target: h.target, amount: h.amount, type: h.dmg?.type, tags: h.dmg?.tags ?? [] }); });
  return { b, u, hits, cost: dp - b.dp, build, id };
}
function enemy(f, row, col, { key = 'enemy_1007_slime', hp = 1e9 } = {}) {
  const e = f.b.spawnEnemy(key, { pos: [row, col] }); Object.assign(e.base, { maxHp: hp, atk: 0, def: 0, res: 0, moveSpeed: 0 }); e.markDirty(); void e.s; e.hp = hp;
  f.b.addBuff(e, { key: 'fixture:pin', flags: { noMove: true, disarm: true } }); f.b._buildEnemyIndex(); return e;
}
const cast = f => { f.u.skill.setSpTotal(f.u.skill.spCost); assert.equal(f.b.activateOperator(f.id), true); };
const until = (b, p, s = 30) => { const end = b.time + s; while (!p() && b.time < end) b.step(); assert.ok(p(), `Condition not reached at ${b.time}`); assert.deepEqual(b.errors, []); };
const plain = f => f.hits.filter(h => !h.tags.length);

for (const id of IDS) test(`${data.operators[id].name}: stats, cost and SP follow the client at every rank`, () => {
  const c = release.tables.characters[id], last = c.phases[2].attributesKeyFrames.at(-1).data;
  for (const skill of [1, 2]) for (const rank of [1, 7, 10]) {
    const f = make(id, skill, { rank }), stats = recordFor(f.build, data).stats, level = release.tables.skills[c.skills[skill - 1].skillId].levels[rank - 1];
    near(f.cost, stats.cost); assert.equal(f.u.skill.spCost, level.spData.spCost); assert.ok(stats.maxHp >= last.maxHp && stats.atk >= last.atk && stats.def >= last.def);
    for (const { key, value } of level.blackboard) near(f.u.def.skill.bb[key], value);
  }
});

test('Olga: her blows gain from allies around her and from an enemy she does not block', () => {
  const f = make(OLGA), ally = f.b.deployOperator(MELEE, 3, 3, 'RIGHT'), e = enemy(f, 3, 6), bb = f.u.def.talents.find(t => t.bb['alga[atk_up].atk'] != null).bb;
  advance(f.b, .2); near(ally.findBuff('alga:atk').mods.atkPct, bb['alga[atk_up].atk']);
  until(f.b, () => f.hits.length); near(f.hits[0].amount, f.u.s.atk * f.u.def.traitBb.atk_scale, 1);
  e.def = { ...e.def, rank: 'ELITE' }; advance(f.b, .1); near(ally.findBuff('alga:atk').mods.atkPct, bb['alga[atk_up].atk'] + bb['alga[check_enemy].atk']);
  f.b.retreat(f.u); advance(f.b, .1); assert.ok(!ally.findBuff('alga:atk'));
});
test('Olga S1 strikes twice; S2 slows and draws attacks to the last enemy struck', () => {
  const one = make(OLGA, 1); enemy(one, 3, 5); one.u.skill.setSpTotal(one.u.skill.spCost); until(one.b, () => one.hits.length >= 2, 5);
  near(one.hits[1].time - one.hits[0].time, .233, .06); near(one.hits[0].amount / one.hits[1].amount, 1);
  const two = make(OLGA, 2), e = enemy(two, 3, 6); cast(two); until(two.b, () => e.findBuff('alga:taunt'), 6);
  assert.ok(e.buffs.some(x => x.status === 'sluggish')); assert.equal(e.s.taunt, 1);
});
test('Renature heals half of what she deals, and more to enemies that stay in range', () => {
  const f = make(RENA), g = f.b.deployOperator(GUARD, 3, 4, 'RIGHT'), t = f.u.def.talents.find(x => x.bb.trigger_delay).bb; enemy(f, 3, 5); f.u.skill.setSpTotal(0);
  let healed = 0; f.b.on('heal', h => { if (h.source === f.u || h.healer === f.u) healed += h.amount; });
  g.hp = 1; until(f.b, () => plain(f).length, 6); assert.equal(plain(f)[0].type, 'arts'); near(g.hp - 1, plain(f)[0].amount * .5, 2);
  const first = plain(f)[0].amount; until(f.b, () => plain(f).some(h => h.time > t.trigger_delay + 1), 16);
  near(plain(f).find(h => h.time > t.trigger_delay + 1).amount, first * t.damage_scale, 1);
});
test('Renature S1 heals two allies; S2 binds at most five enemies that enter', () => {
  const one = make(RENA, 1), g = one.b.deployOperator(GUARD, 3, 4, 'RIGHT'), m = one.b.deployOperator(MELEE, 3, 3, 'RIGHT'); enemy(one, 3, 5); one.u.skill.setSpTotal(one.u.skill.spCost); g.hp = m.hp = 1;
  until(one.b, () => one.hits.length, 6); assert.ok(one.hits[0].tags.includes('renatu:s1')); assert.ok(g.hp > 1 && m.hp > 1); near(one.hits[0].amount, one.u.s.atk * one.u.def.skill.bb.atk_scale, 1);
  const two = make(RENA, 2), all = Array.from({ length: 6 }, () => enemy(two, 3, 4)); cast(two); advance(two.b, .5);
  assert.equal(all.filter(e => e.s.flags.bind || e.buffs.some(x => x.status === 'bind')).length, two.u.def.skill.bb.trigger_limit);
});
test('Caleido S1 fills Rampage; S2 lowers damage and turns part of it into Rampage on herself', () => {
  const one = make(CALE, 1), e = enemy(one, 3, 4); one.u.skill.setSpTotal(one.u.skill.spCost); until(one.b, () => e.elem.rampage > 0 || e.s.flags.burstLock, 6);
  const two = make(CALE, 2), foe = enemy(two, 3, 4), hp = two.u.s.maxHp; cast(two); advance(two.b, .1); near(two.u.s.maxHp, hp + two.u.base.maxHp * two.u.def.skill.bb.max_hp, 2);
  const bb = two.u.def.skill.bb, before = two.u.hp; two.b.dealDamage(foe, two.u, { amount: 2000, type: 'arts', canDodge: false }); advance(two.b, .1);
  const taken = 2000 * (1 - two.u.s.res / 100); near(before - two.u.hp, taken * (1 - bb.damage_resistance), 3); near(two.u.elem.rampage, taken * bb.ep_damage_ratio, 3);
});
test('Caleido recovers during an elemental burst, most in Rampage', () => {
  const f = make(CALE), e = enemy(f, 4, 8), t = f.u.def.talents.find(x => x.bb.hp_ratio_1).bb;
  f.b.dealDamage(e, f.u, { amount: 1000, type: 'element', element: 'rampage', canDodge: false }); advance(f.b, .1);
  assert.ok(f.u.s.flags.burstLock); near(f.u.findBuff('caledo:recovery').mods.hpRegenRatio, t.hp_ratio_2); advance(f.b, 15.2); assert.ok(!f.u.findBuff('caledo:recovery'));
});
test('Rampage: enemies attack faster and lose more each second, operators take growing True damage', () => {
  const f = make(CALE), e = enemy(f, 4, 8), g = f.b.deployOperator(GUARD, 3, 3, 'LEFT'), lost = [], own = [], pace = e.s.aspd, pace2 = g.s.aspd;
  f.b.on('damaged', h => { if (h.type !== 'element') (h.target === e ? lost : h.target === g ? own : []).push(h.amount); });
  for (const t of [e, g]) f.b.dealDamage(f.u, t, { amount: 1000, type: 'element', element: 'rampage', canDodge: false });
  advance(f.b, .1); near(e.s.aspd - pace, 20); near(g.s.aspd - pace2, 50); advance(f.b, 15.2);
  assert.equal(lost.length, 15); near(lost[0], 290, 1); near(lost[14], 2110, 1); near(own[0], 100, 1); assert.ok(own.length >= 5);
});
test('Homebound: a field slows, burns each second and makes enemies miss; heavy ones suffer more in S2', () => {
  const one = make(HOME, 1), e = enemy(one, 3, 4), t = one.u.def.talents.find(x => x.bb.hitrate != null).bb; advance(one.b, .1); const atk = one.u.s.atk; one.u.skill.setSpTotal(one.u.skill.spCost); assert.equal(one.b.activateOperator(one.id), true);
  until(one.b, () => one.hits.some(h => h.tags.includes('hbound:field')), 8); const burn = one.hits.find(h => h.tags.includes('hbound:field'));
  near(burn.amount, atk * one.u.def.skill.bb.atk_scale, 1); assert.equal(burn.type, 'arts'); near(e.s.moveMul ?? e.buffs.find(x => x.key.startsWith('hbound:')).mods.moveMul, 1 + one.u.def.skill.bb.move_speed); near(e.buffs.find(x => x.key.startsWith('hbound:')).mods.hitRatePhys, t.hitrate);
  advance(one.b, 11); assert.ok(!e.buffs.some(x => x.key.startsWith('hbound:'))); assert.equal(one.hits.filter(h => h.tags.includes('hbound:field')).length, 10);
  const two = make(HOME, 2), light = enemy(two, 3, 4), heavy = enemy(two, 3, 4); two.b.addBuff(heavy, { key: 'fixture:mass', mods: { massFlat: 3 } }); cast(two); until(two.b, () => two.hits.some(h => h.tags.includes('hbound:field')), 8); advance(two.b, .2);
  const sum = x => two.hits.filter(h => h.target === x && h.tags.includes('hbound:field')).reduce((n, h) => n + h.amount, 0), bb = two.u.def.skill.bb; near(sum(heavy) / sum(light), 1 + bb.heavy_atk_scale / bb.atk_scale, .02);
});
test('de Toledo: blocked enemies take more; S1 weakens them; S2 calls the Legend, which leaves with de Toledo', () => {
  const f = make(TOLE, 1), g = f.b.deployOperator(GUARD, 3, 4, 'RIGHT'), e = enemy(f, 3, 4); until(f.b, () => e.blockedBy === g, 3); advance(f.b, .1);
  assert.ok(e.buffs.some(x => x.status === 'fragile')); assert.ok(!e.buffs.some(x => x.status === 'weaken')); cast(f); advance(f.b, .1); assert.ok(e.buffs.some(x => x.status === 'weaken'));
  const two = make(TOLE, 2); cast(two); const token = two.b.allyUnits.find(a => a.defId === 'token_10067_toledo_tldptm'); assert.ok(token?.alive); near(token.s.maxHp, 6000); assert.equal(token.s.blockCnt, 3);
  advance(two.b, 5); assert.ok(token.alive); two.b.retreat(two.u); advance(two.b, .2); assert.ok(!token.alive || !token.deployed);
  const three = make(TOLE, 2); cast(three); const own = three.b.allyUnits.find(a => a.defId === 'token_10067_toledo_tldptm'); advance(three.b, 19.5); assert.ok(own.alive && own.deployed); advance(three.b, 1); assert.ok(!own.alive || !own.deployed);
});
test('Roland attacks from Mary Ann’s range with an extra hit; S1 takes her back at once', () => {
  const f = make(ROLA, 1), t = f.u.def.talents.find(x => x.bb.atk_scale).bb; const card = `summon:${ROLA}`, near1 = enemy(f, 3, 4); advance(f.b, .2);
  until(f.b, () => f.hits.length, 5); assert.ok(!f.hits.some(h => h.tags.includes('roland:extra')));
  const m = deployRegularSummon(f.b, card, 3, 4, 'RIGHT'); assert.ok(m, 'Mary Ann deploys on ground beside him'); assert.equal(m.s.blockCnt, 0); assert.ok(f.u.borrowedRangeKeys.length); f.hits.length = 0;
  const far = enemy(f, 3, 6); until(f.b, () => f.hits.some(h => h.tags.includes('roland:extra')), 8);
  const extra = f.hits.find(h => h.tags.includes('roland:extra')); near(extra.amount, f.u.s.atk * t.atk_scale, 1); assert.ok(f.hits.every(h => [near1, far].includes(h.target)));
  cast(f); advance(f.b, .1); assert.ok(!m.deployed); assert.equal(f.u.borrowedRangeKeys, null); const state = f.b.regularSummons.get(card); assert.equal(state.stock, 1); assert.ok(state.readyAt <= f.b.time);
});
test('Roland S2 hits two enemies and lowers DEF only with Mary Ann present', () => {
  const f = make(ROLA, 2), a = enemy(f, 3, 4), c = enemy(f, 3, 5); cast(f); until(f.b, () => f.hits.length >= 2, 6); assert.ok(!a.findBuff('roland:def'));
  deployRegularSummon(f.b, `summon:${ROLA}`, 3, 4, 'RIGHT'); until(f.b, () => a.findBuff('roland:def') && c.findBuff('roland:def'), 6); near(a.findBuff('roland:def').mods.defPct, f.u.def.skill.bb['attack@def']);
});
test('Herdbells: stronger while blocking nobody; the beast strikes a line once each and pushes, and grows with distance', () => {
  const f = make(HERD, 1), t = f.u.def.talents.find(x => x.bb.atk).bb; advance(f.b, .1); near(f.u.findBuff('hdbell:atk').mods.atkPct, t.atk);
  const a = enemy(f, 3, 5), c = enemy(f, 3, 6); f.u.skill.setSpTotal(f.u.skill.spCost); until(f.b, () => f.hits.filter(h => h.tags.includes('hdbell:beast')).length >= 2, 8); advance(f.b, 2);
  const beast = f.hits.filter(h => h.tags.includes('hdbell:beast')); assert.equal(beast.length, 2); assert.deepEqual(new Set(beast.map(h => h.target)), new Set([a, c])); assert.ok(a.x > 5);
  const two = make(HERD, 2), n = enemy(two, 3, 5), w = enemy(two, 3, 7); cast(two); until(two.b, () => two.hits.some(h => h.target === w && h.tags.includes('hdbell:beast')), 10);
  const at = x => two.hits.find(h => h.target === x && h.tags.includes('hdbell:beast')).amount; assert.ok(at(w) > at(n) * 1.1);
});
for (const id of IDS) test(`${data.operators[id].name} helps clear 0-1 with either skill`, () => {
  for (const skill of data.operators[id].skills) {
    const b = new StandardBattle(data, { operators: [{ ...defaultBuild(data.operators[id]), skillId: skill.id }, defaultBuild(data.operators[MELEE]), defaultBuild(data.operators[GUARD])] }); b.setViewport('fullscreen-workspace');
    const high = data.operators[id].position === 'RANGED'; let u, m, g;
    for (let n = 0; n < 9001 && !b.finished; n++) {
      if (!m && b.dp >= b.cost(MELEE)) m = b.deployOperator(MELEE, 3, 1, 'RIGHT');
      if (m && !u && b.dp >= b.cost(id)) u = high ? b.deployOperator(id, 2, 4, 'UP') : b.deployOperator(id, 3, 4, 'RIGHT');
      if (high && u && !g && b.dp >= b.cost(GUARD)) g = b.deployOperator(GUARD, 3, 4, 'RIGHT');
      if (u?.alive && u.skill.ready && !u.skill.active) b.activateOperator(id);
      b.step();
    }
    assert.deepEqual(b.errors, []); assert.equal(b.result().reason, 'cleared'); assert.ok(u.stats.dmg > 0 && u.skill.activations > 0);
  }
});
test('elemental injury has a bar: the fullest gauge, or the burst that is running down', async () => {
  const { elementGauge, ELEMENT_COLOUR } = await import('../shared/arkpedia/battle-visuals.js');
  const f = make(CALE), e = enemy(f, 4, 8); assert.equal(elementGauge(e), null);
  f.b.dealDamage(f.u, e, { amount: 400, type: 'element', element: 'rampage', canDodge: false }); assert.deepEqual(elementGauge(e), { element: 'rampage', burst: false, fraction: .4 });
  f.b.dealDamage(f.u, e, { amount: 700, type: 'element', element: 'rampage', canDodge: false }); advance(f.b, 7.5);
  const burst = elementGauge(e); assert.equal(burst.element, 'rampage'); assert.ok(burst.burst); near(burst.fraction, .5, .02);
  for (const key of Object.keys(e.elem)) assert.ok(ELEMENT_COLOUR[key], key);
});
