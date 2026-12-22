// SPDX-License-Identifier: GPL-3.0-or-later
// Operators of the CN client 26-12-16 (shared/arkpedia/later-cn-operators.js). Numbers come from the operator records;
// clips, hit times, projectile speeds and buff logic from data/arkpedia-native-operators/<id>.json.
//
// Declared local readings, where the client's compiled code is not visible:
// - Herdbells' beast runs to the furthest tile of its range and vanishes when Herdbells leaves; a tile counts as passed
//   once the beast has travelled its whole length.
// - de Toledo's Legend takes a random free melee tile in range (the client's tile filter 7, then random).
// - An attack's clip never plays faster than in the client (`_maxAnimScale` 1), so its hit keeps its time.
import { LATER_CN_OPERATORS } from '../../../shared/arkpedia/later-cn-operators.js';
import data from '../../../data/arkpedia-later-cn-clocks.json' with { type: 'json' };
import { stageCardRespawnTime } from './arkpedia-stage-card-cost.js';
import { acquireTargets, resolveHit } from '../ai.js';
import { absoluteRangeKeys, canTargetEnemy } from '../targeting.js';
import { bodyInKeys } from '../body.js';
import { COLS } from '../constants.js';

const live = u => !!u?.alive && u.deployed && !u.hidden;
const facing = u => u.mem.regularVisualDirection ?? u.dir;
const model = u => data.clocks[u.defId][facing(u) === 'UP' ? 'Back' : 'Front'];
const rate = u => Math.min(1, u.base.bat / u.s.interval);
const talent = (u, key) => u.def.talents.find(t => t.bb[key] != null)?.bb;
const slot = u => u.skill?.active ? Number(u.skill.id.at(-1)) : 0;
const inRange = (b, u) => b.enemies.filter(e => live(e) && e.side === 'enemy' && bodyInKeys(e, u.rangeKeySet));

/** The attack: which clip it plays, when it hits, and what flies. `clip` may depend on the running skill. */
function attack(b, { clip, speed = 0, dmgType = 'phys', fly = true, visual = 'orb', ...rest }) {
  const name = u => typeof clip === 'function' ? clip(u) : clip;
  return {
    attack: speed ? 'ranged' : 'melee', projectile: 'none', dmgType, canHitFly: fly, maxTargets: 1, maxTargetsByBlock: false,
    hits: 1, heal: null, splashRadius: 0, chain: null, allInRange: false, rangeAoe: false, install: null, interruptOnSkillChange: true,
    windup: (_b, u) => model(u).hits[name(u)][0] / rate(u), attackVisual: (_b, u) => name(u),
    ...(speed ? { launchAttack: (_b, u, p, target, info) => shoot(b, u, p, target, info, speed, visual) } : {}), ...rest,
  };
}
function shoot(b, u, p, target, info, speed, visual) {
  b.addProjectile({ from: u, source: u, target, speed, visual, data: { arkpediaTrackedVisual: true },
    onHit: ({ target: e }) => { if (e && canTargetEnemy(u, e, p)) resolveHit(b, u, p, e, info, e.x, e.y); } });
}
/** A skill that runs for a time: its begin, idle and end clips, and no attack while the begin clip plays. */
function form(b, u, stem, attackClip) {
  const play = (clip, then) => {
    const seq = u.deploySeq, act = u.skill.activations; u.mem.regularFormVisual = { clip, loop: false };
    b.after(model(u).durations[clip], () => { if (live(u) && u.deploySeq === seq && u.skill.activations === act) then(); }, { owner: u });
  };
  const idle = () => { u.mem.regularFormVisual = u.skill.active ? { clip: `${stem}_Idle`, loop: true, attack: attackClip } : null; };
  return {
    start() { b.addBuff(u, { key: 'later-cn:begin', duration: model(u).durations[`${stem}_Begin`], flags: { disarm: true } }); play(`${stem}_Begin`, idle); },
    end({ reason } = {}) {
      b.removeBuff(u, 'later-cn:begin');
      if (!live(u) || ['death', 'retreat'].includes(reason)) u.mem.regularFormVisual = null; else play(`${stem}_End`, () => { u.mem.regularFormVisual = null; });
    },
  };
}
const timed = (u, spec) => ({ id: u.def.skill.id, name: u.def.skill.name, kind: 'duration', trigger: 'NEVER', duration: u.def.skill.duration, ...spec });
const next = (u, spec) => ({ id: u.def.skill.id, name: u.def.skill.name, kind: 'instant', attack: spec });
/** One clip outside the attack loop, with its effect at the clip's hit; `cancelled` runs when it is interrupted first. */
function cast(b, u, clip, effect, cancelled = () => {}) {
  const seq = u.deploySeq, lock = `later-cn:cast`;
  u.mem.regularFormVisual = { clip, loop: false };
  b.addBuff(u, { key: lock, flags: { disarm: true } });
  const epoch = u.attackControlEpoch, valid = () => live(u) && u.deploySeq === seq && u.canAct && u.attackControlEpoch === epoch;
  let done = false;
  const stop = () => { if (done) return; done = true; watch.cancel(); if (u.deploySeq === seq) { b.removeBuff(u, lock); u.mem.regularFormVisual = null; } };
  const watch = b.every(b.dt, () => { if (!valid()) { stop(); cancelled(); } }, { owner: u });
  b.after(model(u).hits[clip][0] / rate(u), () => { if (!done && valid()) { watch.cancel(); cancelled = () => {}; effect(); } }, { owner: u });
  b.after(model(u).durations[clip] / rate(u), stop, { owner: u });
}

// --- Olga (Instructor) ----------------------------------------------------------------------------------------------
const olga = {
  customize({ b, u, kit }) {
    const s = u.def.skill, first = s.id.endsWith('_1'), down = u.dir === 'DOWN';
    const clip = (name, lower) => a => facing(a) === 'DOWN' ? lower : name;
    kit.trait = attack(b, { clip: clip('Attack', 'Attack_Down'), fly: false, priority: 'eliteHighestAtk',
      dmgMul: (_b, a, e) => e.blockedBy === a ? 1 : a.def.traitBb.atk_scale });
    if (first) {
      const hit = clip('Skill_1', 'Skill_Down_1');
      kit.skill = next(u, { atkScale: s.bb.atk_scale, attackVisual: (_b, a) => hit(a), windup: (_b, a) => model(a).hits[hit(a)][0] / rate(a),
        launchAttack: (_b, a, p, e, info) => {
          const [one, two] = model(a).hits[hit(a)], strike = () => { if (live(e) && canTargetEnemy(a, e, p)) resolveHit(b, a, p, e, info, e.x, e.y); };
          strike(); b.after((two - one) / rate(a), () => { if (live(a)) strike(); }, { owner: a });
        } });
      return;
    }
    const pose = form(b, u, 'Skill_2', down ? 'Skill_Down_2_Loop' : 'Skill_2_Loop'), loop = clip('Skill_2_Loop', 'Skill_Down_2_Loop');
    kit.skill = timed(u, { mods: { atkPct: s.bb.atk }, targeting: { rangeGrid: s.rangeGrid }, onStart: pose.start, onEnd: pose.end,
      attack: { attackVisual: (_b, a) => loop(a), windup: (_b, a) => model(a).hits[loop(a)][0] / rate(a),
        onEachHit: ({ target: e }) => {
          if (!live(e)) return;
          const duration = s.bb['attack@debuff_duration'];
          b.applyStatus(e, 'sluggish', { source: u, duration });
          // Only the enemy she struck last draws her allies' attacks.
          for (const other of b.enemies) if (other !== e) b.removeBuff(other, 'alga:taunt');
          b.addBuff(e, { key: 'alga:taunt', source: u, duration, mods: { taunt: s.bb['attack@taunt_level'] } });
        } } });
  },
  install({ b, u }) {
    const t = talent(u, 'alga[atk_up].atk'), given = new Map();
    const clear = () => { for (const a of given.keys()) b.removeBuff(a, 'alga:atk'); given.clear(); };
    b.on('tick', () => {
      if (!live(u)) { clear(); return; }
      const strong = inRange(b, u).some(e => ['ELITE', 'BOSS'].includes(e.def?.rank) || e.isBoss);
      const value = (t['alga[atk_up].atk'] + (strong ? t['alga[check_enemy].atk'] : 0)) * (slot(u) === 2 ? u.skill.bb.talent_scale : 1);
      const near = new Set(b.allyUnits.filter(a => live(a) && a.kind === 'op' && Math.abs(a.tileR - u.tileR) <= 1 && Math.abs(a.tileC - u.tileC) <= 1));
      for (const a of given.keys()) if (!near.has(a)) { b.removeBuff(a, 'alga:atk'); given.delete(a); }
      for (const a of near) if (given.get(a) !== value || !a.findBuff('alga:atk')) { b.addBuff(a, { key: 'alga:atk', source: u, mods: { atkPct: value } }); given.set(a, value); }
    }, { owner: u });
    b.on('death', ({ unit }) => { if (unit === u) clear(); }, { owner: u });
  },
};

// --- Renature (Incantation Medic) -------------------------------------------------------------------------------------
const renature = {
  customize({ b, u, kit }) {
    const s = u.def.skill, first = s.id.endsWith('_1'), t = talent(u, 'trigger_delay');
    kit.trait = attack(b, { clip: 'Attack', speed: 10, dmgType: 'arts',
      dmgMul: (_b, a, e) => t && b.time - (a.mem.renatuSeen?.get(e) ?? Infinity) >= t.trigger_delay - 1e-6 ? t.damage_scale : 1 });
    if (first) { kit.skill = next(u, { atkScale: s.bb.atk_scale, tags: ['renatu:s1'] }); return; }
    const pose = form(b, u, 'Skill_2', 'Skill_2_Loop');
    kit.skill = timed(u, { mods: { atkPct: s.bb.atk }, targeting: { maxTargets: 2 }, onEnd: pose.end,
      onStart: () => { u.mem.renatuBound = new Set(); pose.start(); },
      attack: { attackVisual: 'Skill_2_Loop', windup: (_b, a) => model(a).hits.Skill_2_Loop[0] / rate(a) } });
  },
  install({ b, u }) {
    const seen = u.mem.renatuSeen = new Map();
    b.on('tick', () => {
      if (!live(u)) { seen.clear(); return; }
      const here = new Set(inRange(b, u));
      for (const e of seen.keys()) if (!here.has(e)) seen.delete(e);
      for (const e of here) if (!seen.has(e)) seen.set(e, b.time);
      const bound = u.mem.renatuBound, bb = u.skill?.bb;
      if (slot(u) === 2 && bound) for (const e of here) if (bound.size < bb.trigger_limit && !bound.has(e)
        && b.applyStatus(e, 'bind', { source: u, duration: bb.bind_duration })) bound.add(e);
    }, { owner: u });
    // The trait follows every damage she deals; Contactless Aid heals one more operator.
    b.on('damaged', c => {
      if (c.source !== u || !live(u) || c.target?.side !== 'enemy' || !(c.amount > 0) || ['element', 'elemental'].includes(c.type)) return;
      const allies = b.injuredAlliesInKeys(u.rangeKeys, u).slice(0, c.dmg?.tags?.includes('renatu:s1') ? 2 : 1);
      for (const a of allies) b.heal(u, a, c.amount * u.def.traitBb.scale, { tags: ['incantation', slot(u) === 2 || c.dmg?.tags?.includes('renatu:s1') ? 'renatu:skill-heal' : 'renatu:heal'] });
    }, { owner: u });
  },
};

// --- Caleido (Primal Protector) ---------------------------------------------------------------------------------------
const injure = (b, source, target, amount) => { if (live(target)) b.dealDamage(source, target, { amount, type: 'element', element: 'rampage', canDodge: false, isSkill: true, applyWay: 'none', tags: ['caledo:rampage'] }); };
const caleido = {
  customize({ b, u, kit }) {
    const s = u.def.skill, first = s.id.endsWith('_1');
    kit.trait = attack(b, { clip: 'Attack', fly: false });
    if (first) {
      kit.skill = next(u, { atkScale: s.bb.atk_scale, maxTargetsByBlock: true, attackVisual: 'Skill_1', windup: (_b, a) => model(a).hits.Skill_1[0] / rate(a),
        onEachHit: ({ target }) => injure(b, u, target, u.s.atk * s.bb.ep_damage_ratio) });
      return;
    }
    const pose = form(b, u, 'Skill_2', 'Skill_2_Loop'), kept = 1 - s.bb.damage_resistance;
    kit.skill = timed(u, { mods: { atkPct: s.bb.atk, hpPct: s.bb.max_hp, physTakenMul: kept, artsTakenMul: kept }, onStart: pose.start, onEnd: pose.end,
      attack: { maxTargetsByBlock: true, attackVisual: 'Skill_2_Loop', windup: (_b, a) => model(a).hits.Skill_2_Loop[0] / rate(a),
        onEachHit: ({ target }) => injure(b, u, target, u.s.atk * s.bb['attack@ep_damage_ratio']) } });
  },
  install({ b, u }) {
    const t = talent(u, 'hp_ratio_1'), key = 'caledo:recovery';
    // Multifaceted Mirror turns part of each Physical or Arts hit into Rampage on herself: a share of the hit as it was
    // before the reduction.
    b.on('calculatedDamage', c => {
      if (c.target !== u || slot(u) !== 2 || !['phys', 'arts'].includes(c.dmg.type) || !(c.amount > 0)) return;
      const bb = u.skill.bb, amount = c.amount / (1 - bb.damage_resistance) * bb.ep_damage_ratio;
      b.after(0, () => injure(b, u, u, amount), { owner: u });
    }, { owner: u });
    if (t) b.on('tick', () => {
      const burst = live(u) && u.s.flags.burstLock, value = burst ? u.findBuff('rampageBurst') ? t.hp_ratio_2 : t.hp_ratio_1 : 0, has = u.findBuff(key);
      if (!value) { if (has) b.removeBuff(u, key); } else if (has?.mods?.hpRegenRatio !== value) b.addBuff(u, { key, source: u, mods: { hpRegenRatio: value } });
    }, { owner: u });
  },
};

// --- Homebound (Alchemist) --------------------------------------------------------------------------------------------
const UNIT_THROW = { canHitFly: false, maxTargets: 1, attack: 'ranged' };
function throwPoint(b, u) {
  const e = acquireTargets(b, u, UNIT_THROW)[0]; if (e) return { x: e.x, y: e.y };
  const cells = u.rangeKeys.filter(k => b.grid.tiles[k]); if (!cells.length) return null;
  const k = b.rng.pick(cells); return { x: k % COLS, y: Math.floor(k / COLS) };
}
function alchemicField(b, u, s, point, atk) {
  const bb = s.bb, t = talent(u, 'hitrate'), key = `hbound:${++u.mem.hboundFields}`, inside = new Map(), second = s.id.endsWith('_2');
  let age = 0; b.fx('zone', { ...point, radius: bb.projectile_range, dur: bb.projectile_delay_time, id: u.id, skill: 'hbound', effect: `hbound:s${s.id.at(-1)}` });
  const burn = (e, scale) => { if (live(e)) b.dealDamage(u, e, { amount: atk * scale, type: 'arts', sourceless: true, canDodge: false, isSkill: true, applyWay: 'none', tags: ['dot', 'hbound:field', `hbound:s${s.id.at(-1)}`] }); };
  const leave = e => { b.removeBuff(e, key); inside.delete(e); };
  const sync = dt => {
    age += dt;
    const now = new Set(b.foesInRadius(point.x, point.y, bb.projectile_range).filter(e => live(e) && e.side === 'enemy' && !e.isFlying));
    for (const e of inside.keys()) if (!now.has(e)) leave(e);
    for (const e of now) {
      const heavy = e.s.massLevel >= (t?.value ?? bb.value ?? 3), slow = !second || e.s.massLevel >= bb.value ? 1 + bb.move_speed : 1;
      const miss = t ? heavy ? t.heavy_hitrate : t.hitrate : 0, state = `${slow}|${miss}`, had = inside.get(e);
      if (had?.state !== state) b.addBuff(e, { key, source: u, tags: second && e.s.massLevel >= bb.value ? ['hbound:heavy'] : [], mods: { moveMul: slow, hitRatePhys: miss, hitRateArts: miss } });
      const entry = had ?? { since: 0, hits: 0 }; entry.state = state; if (had) entry.since += dt; inside.set(e, entry);
      while (entry.since + 1e-9 >= (entry.hits + 1) * bb.interval && live(e)) {
        entry.hits++; burn(e, bb.atk_scale); if (second && e.s.massLevel >= bb.value) burn(e, bb.heavy_atk_scale);
      }
    }
  };
  sync(0);
  // The field stays for its whole time, also after Homebound has left.
  b.every(b.dt, (_b, timer) => { sync(b.dt); if (age + 1e-9 >= bb.projectile_delay_time) { for (const e of [...inside.keys()]) leave(e); timer.cancel(); } });
}
const homebound = {
  customize({ b, u, kit }) {
    const s = u.def.skill, clip = `Skill_${s.id.at(-1)}`;
    u.mem.hboundFields = 0;
    kit.trait = attack(b, { clip: a => facing(a) === 'DOWN' ? 'Attack_Down' : 'Attack', speed: 15 });
    kit.skill = { id: s.id, name: s.name, kind: 'instant', trigger: 'NEVER', canActivate: () => u.canAct && !u.s.flags.disarm && !!throwPoint(b, u),
      onStart: () => cast(b, u, clip, () => {
        const to = throwPoint(b, u), atk = u.s.atk; if (!to) { u.skill.addCharge(1); return; }
        b.addProjectile({ from: u, source: u, to, speed: 10, maxAge: 100, visual: 'orb', data: { arkpediaTrackedVisual: true, skillShot: true },
          onHit: ({ x, y }) => alchemicField(b, u, s, { x, y }, atk) });
      }, () => u.skill.addCharge(1)) };
  },
};

// --- de Toledo (Hexer) ------------------------------------------------------------------------------------------------
const LEGEND = 'token_10067_toledo_tldptm';
function legendRecord(b, u) {
  const token = b.data.rawToken(LEGEND); if (!token) throw Error('Missing the Legend of the Conquerors record');
  const { elite, level } = u.def.raw.arkpedia, phase = token.phases[elite], frames = phase.attributesKeyFrames, [lo, hi] = [frames[0], frames.at(-1)];
  const part = hi.level === lo.level ? 0 : (level - lo.level) / (hi.level - lo.level);
  const stats = Object.fromEntries(Object.entries(lo.data).filter(([, v]) => typeof v === 'number').map(([k, v]) => [k, v + (hi.data[k] - v) * part]));
  for (const key of ['maxHp', 'atk', 'def']) stats[key] = Math.round(stats[key]);
  const bb = Object.fromEntries(token.talents.flatMap(t => t.candidates ?? []).flatMap(c => c.blackboard).map(x => [x.key, x.value]));
  return { duration: bb.duration, record: { id: LEGEND, name: token.name, rarity: 5, profession: 'TOKEN', subProfessionId: token.subProfessionId, position: token.position,
    stats, rangeGrid: phase.rangeGrid, dmgType: 'phys', attackKind: 'melee', canHitFly: false, talents: [] } };
}
function summonLegend(b, u) {
  const free = u.rangeKeys.filter(k => {
    const r = Math.floor(k / COLS), c = k % COLS, tile = b.grid.inRect(r, c) && b.grid.tile(r, c);
    return tile && ['MELEE', 'ALL'].includes(tile.build) && tile.pass !== 'NONE' && !b.grid.isObstacle(r, c) && !b.downOn(r, c) && !b.unitAt(r, c)?.deployed;
  });
  if (!free.length) return null;
  const key = b.rng.pick(free), r = Math.floor(key / COLS), c = key % COLS, { record, duration } = legendRecord(b, u);
  const token = b.spawnToken(u, LEGEND, r, c, { def: record, dir: 'RIGHT', duration,
    kit: { skill: null, talents: [], trait: { attack: 'melee', dmgType: 'phys', projectile: 'none', noAttack: true, canAttack: () => false },
      install: (_b, t) => b.addBuff(t, { key: 'toledo:legend', flags: { healFree: true }, persist: true, allowDead: true }) } });
  if (token) for (const e of b.enemies) if (live(e) && e.side === 'enemy' && Math.abs(Math.round(e.y) - r) <= 1 && Math.abs(Math.round(e.x) - c) <= 1)
    b.applyStatus(e, 'tremble', { source: u, duration: u.def.skill.bb.not_combat });
  return token;
}
const toledo = {
  customize({ b, u, kit }) {
    const s = u.def.skill;
    kit.trait = attack(b, { clip: 'Attack', speed: 6, dmgType: 'arts' });
    if (s.id.endsWith('_1')) {
      kit.skill = timed(u, { mods: { atkPct: s.bb.atk }, attack: { attackVisual: 'Skill_1', windup: (_b, a) => model(a).hits.Skill_1[0] / rate(a) } });
      return;
    }
    const pose = form(b, u, 'Skill_2', 'Skill_2_Loop');
    kit.skill = timed(u, { onEnd: pose.end, onStart: () => { pose.start(); u.mem.toledoLegend = summonLegend(b, u); },
      attack: { attackVisual: 'Skill_2_Loop', windup: (_b, a) => model(a).hits.Skill_2_Loop[0] / rate(a) } });
  },
  install({ b, u }) {
    const t = talent(u, 'damage_scale');
    b.on('tick', () => {
      if (!live(u)) return;
      const n = slot(u), hold = b.dt + 1e-6;
      for (const e of inRange(b, u)) if (e.blockedBy) {
        if (t) b.applyStatus(e, 'fragile', { source: u, duration: hold, value: (t.damage_scale - 1) * (n === 2 ? u.skill.bb['talent@s2_talent_scale'] : 1) });
        if (n === 1) b.applyStatus(e, 'weaken', { source: u, duration: hold, value: -u.skill.bb['attack@atk'] });
      }
    }, { owner: u });
    b.on('death', ({ unit }) => { if (unit === u && live(u.mem.toledoLegend)) b.retreat(u.mem.toledoLegend, { permanent: true, reason: 'owner-left' }); }, { owner: u });
  },
};

// --- Roland (Mechanised Rifleman) ---------------------------------------------------------------------------------------
const MARY = 'token_10072_roland_rabbtr';
const mary = (b, u) => b.allyUnits.find(t => live(t) && t.ownerUnit === u && t.defId === MARY);
/** With Mary Ann placed he turns to her and attacks inside her range instead of his own. */
function followMary(b, u) {
  const t = mary(b, u);
  u.mem.regularVisualDirection = t ? t.tileC > u.tileC ? 'RIGHT' : t.tileC < u.tileC ? 'LEFT' : t.tileR > u.tileR ? 'UP' : 'DOWN' : u.dir;
  if (t && !u.findBuff('roland:turned')) b.addBuff(u, { key: 'roland:turned' }); else if (!t) b.removeBuff(u, 'roland:turned');
  b.setBorrowedRange(u, t ? [...new Set([...absoluteRangeKeys(t.rangeGrid, t.tileR, t.tileC, t.dir), t.tileR * COLS + t.tileC])] : null);
}
const roland = {
  customize({ b, u, kit }) {
    const s = u.def.skill, loop = a => slot(a) ? facing(a) === 'DOWN' ? 'Skill_Down_Loop' : 'Skill_Loop' : 'Attack_Loop';
    kit.trait = attack(b, { clip: loop, speed: 10, visual: 'arrow', onEachHit: (_b, a, e) => {
      const t = talent(a, 'atk_scale'); if (!t || !live(e) || !mary(b, a)) return;
      b.dealDamage(a, e, { amount: a.s.atk * a.s.atkScaleMul * t.atk_scale, type: 'phys', isAttack: true, noSp: true, applyWay: 'ranged', tags: ['roland:extra'] });
    } });
    const pose = form(b, u, 'Skill', 'Skill_Loop');
    if (s.id.endsWith('_1')) kit.skill = timed(u, { mods: { atkPct: s.bb.atk }, onEnd: pose.end, onStart: () => {
      pose.start(); const t = mary(b, u), state = b.regularSummons?.get(t?.mem.regularSummonCard);
      if (t) { b.retreat(t, { permanent: true, reason: 'recalled' }); if (state) state.readyAt = b.time; }
    } });
    else kit.skill = timed(u, { mods: { atkPct: s.bb.atk, aspd: s.bb.attack_speed }, targeting: { maxTargets: s.bb['attack@max_target'] }, onStart: pose.start, onEnd: pose.end,
      attack: { onEachHit: ({ target: e }) => {
        if (live(e) && mary(b, u)) b.addBuff(e, { key: 'roland:def', source: u, duration: s.bb['attack@buff_duration'], mods: { defPct: s.bb['attack@def'] } });
      } } });
  },
  install({ b, u }) {
    u.mem.regularSummonFactory = (battle, state, row, col, dir) => battle.spawnToken(u, MARY, row, col, { dir, def: state.record,
      kit: { skill: null, talents: [], trait: { attack: 'melee', dmgType: 'phys', projectile: 'none', noAttack: true, canAttack: () => false },
        install: (_b, t) => {
          b.addBuff(t, { key: 'roland:mary', flags: { healFree: true }, persist: true, allowDead: true });
          b.on('deploy', ({ unit }) => { if (unit === t) followMary(b, u); }, { owner: t });
          b.on('death', ({ unit }) => {
            if (unit !== t) return;
            state.stock = Math.min(1, state.stock + 1); state.readyAt = b.time + stageCardRespawnTime(b, state.record);
            if (live(u)) followMary(b, u);
          }, { owner: t });
        } } });
    b.on('deploy', ({ unit }) => { if (unit === u) followMary(b, u); }, { owner: u });
    b.on('death', ({ unit }) => { if (unit === u && mary(b, u)) b.retreat(mary(b, u), { permanent: true, reason: 'owner-left' }); }, { owner: u });
  },
};

// --- Herdbells (Dispatcher) -------------------------------------------------------------------------------------------
/** The beast runs ahead at 2 tiles a second and strikes each ground enemy it touches once. */
function sendBeast(b, u, grid, { scale, radius, force = null, step = 0, most = 1 }) {
  const [fr, fc] = u.fwd, reach = Math.max(...grid.map(([, forward]) => forward)); let length = 0;
  while (length < reach && b.grid.inRect(u.tileR + fr * (length + 1), u.tileC + fc * (length + 1))) length++;
  if (!length) return;
  const struck = new Set(), dir = { x: fc, y: fr }, from = { x: u.x, y: u.y };
  b.addProjectile({ from: u, source: u, to: { x: u.x + fc * length, y: u.y + fr * length }, speed: 2, maxAge: 10, visual: 'beast', data: { arkpediaTrackedVisual: true, skillShot: true },
    onMove: ({ projectile: p, x, y }) => {
      if (!live(u)) { p.removed = true; return; }
      const passed = Math.floor(Math.hypot(x - from.x, y - from.y) + 1e-6);
      for (const e of b.foesInRadius(x, y, radius)) {
        if (struck.has(e) || e.side !== 'enemy' || !canTargetEnemy(u, e, { canHitFly: false })) continue;
        struck.add(e);
        b.dealDamage(u, e, { amount: u.s.atk * u.s.atkScaleMul * scale * Math.min(most, 1 + step * passed), type: 'phys', isAttack: true, isSkill: true, isProjectile: true, applyWay: 'ranged', tags: ['hdbell:beast'] });
        if (force != null && live(e)) b.push(e, force, { from: u, dir, fixed: true });
      }
    } });
}
const herdbells = {
  customize({ b, u, kit }) {
    const s = u.def.skill, bb = s.bb;
    kit.trait = attack(b, { clip: 'Attack', fly: false });
    if (s.id.endsWith('_1')) {
      const keys = () => new Set(absoluteRangeKeys(s.rangeGrid, u.tileR, u.tileC, u.dir));
      const ahead = () => { const range = keys(); return b.enemies.some(e => live(e) && canTargetEnemy(u, e, { canHitFly: false }) && bodyInKeys(e, range)); };
      kit.skill = { id: s.id, name: s.name, kind: 'instant', trigger: { rule: 'SKILL_RANGE', grid: s.rangeGrid },
        canActivate: () => u.canAct && !u.s.flags.disarm && u.atkCd <= 1e-9 && ahead(),
        onStart: () => { u.atkCd = u.s.interval; cast(b, u, 'Skill_1', () => sendBeast(b, u, s.rangeGrid, { scale: bb.atk_scale, radius: bb.projectile_range, force: bb.force }), () => u.skill.addCharge(1)); } };
      return;
    }
    const pose = form(b, u, 'Skill_2', 'Skill_2_Loop');
    kit.skill = timed(u, { mods: { atkPct: bb.atk, batFlat: bb.base_attack_time }, targeting: { rangeGrid: s.rangeGrid }, onStart: pose.start, onEnd: pose.end,
      attack: { attackVisual: 'Skill_2_Loop', windup: (_b, a) => model(a).hits.Skill_2_Loop[0] / rate(a),
        launchAttack: () => sendBeast(b, u, s.rangeGrid, { scale: 1, radius: bb['attack@projectile_range'], step: bb['attack@delta_atk_scale'], most: bb['attack@max_atk_scale'] }) } });
  },
  install({ b, u }) {
    const t = talent(u, 'atk'), key = 'hdbell:atk'; if (!t) return;
    b.on('tick', () => {
      const free = live(u) && !u.blocking.some(live), has = !!u.findBuff(key);
      if (free && !has) b.addBuff(u, { key, source: u, mods: { atkPct: t.atk } }); else if (!free && has) b.removeBuff(u, key);
    }, { owner: u });
  },
};

const KITS = { char_4245_alga: olga, char_4241_renatu: renature, char_4169_caledo: caleido, char_4232_hbound: homebound,
  char_393_toledo: toledo, char_4240_roland: roland, char_4170_hdbell: herdbells };

export function customizeLaterCNKit({ battle: b, id, unit: u, kit }) {
  if (!LATER_CN_OPERATORS[id]) return;
  kit.talents = []; kit.install = null;
  KITS[id].customize({ b, u, kit });
}
export function installLaterCN({ battle: b, unit: u, def }) {
  if (!LATER_CN_OPERATORS[def.charId]) return;
  KITS[def.charId].install?.({ b, u });
}
