// SPDX-License-Identifier: GPL-3.0-or-later
// Morpheus (Soulcaster): Kaltons that rise where enemies fall, sleep that turns into nightmares.
import { canTargetEnemy, sortEnemyTargets } from '../targeting.js';
import { bodyInKeys } from '../body.js';
import { COLS } from '../constants.js';
import { attack, cast, form, freeGround, inRange, live, model, rate, slot, talent, timed, tokenRecord } from './arkpedia-later-cn-shared.js';

export const KALTON = 'token_10073_morphs_ghost', NIGHTMARE = 'morphs:nightmare', PIERCE = 'morphs:pierce', BUMP = 'morphs:bump';
// The client's buff database gives the nightmare its length and the share of maximum HP that ends it.
const DREAM = { duration: 6, wake: .4 }, KALTON_HIT = .4, SPAWN_DELAY = .1;
export const kaltons = (b, u) => b.allyUnits.filter(t => live(t) && t.ownerUnit === u && t.defId === KALTON);

/** His own range, and whoever his Kaltons block; enemies in a nightmare first. */
function targets(b, u, p) {
  const list = b.enemiesInKeys(u.rangeKeys, u, p);
  for (const t of [u, ...kaltons(b, u)]) for (const e of t.blocking) if (!list.includes(e) && canTargetEnemy(u, e, p)) list.push(e);
  sortEnemyTargets(b, u, list, p.priority);
  if (slot(u) === 2) list.sort((a, c) => !!c.findBuff(NIGHTMARE) - !!a.findBuff(NIGHTMARE));
  return list.slice(0, Math.max(1, Math.floor((p.maxTargets || 1) + u.s.maxTargets)));
}

export const morpheus = {
  customize({ b, u, kit }) {
    const s = u.def.skill, bb = s.bb, n = Number(s.id.at(-1));
    kit.trait = attack(b, { clip: a => slot(a) > 1 ? `Skill_${n}_Loop` : 'Attack', speed: 12, dmgType: 'arts', acquireTargets: targets });
    if (n === 1) {
      const own = () => kaltons(b, u).filter(t => u.rangeKeySet.has(t.tileR * COLS + t.tileC));
      kit.skill = { id: s.id, name: s.name, kind: 'instant', trigger: 'NEVER', canActivate: () => u.canAct && !u.s.flags.disarm,
        onStart: () => cast(b, u, 'Skill_1', () => {
          const { morphs } = u.mem, scale = bb.base_atk_scale * (1 + bb.extra_atk_scale * morphs.stars), victims = [...inRange(b, u).filter(e => canTargetEnemy(u, e, { canHitFly: true, hitSleep: true })), ...own()];
          morphs.stars = 0;
          for (const e of victims) if (live(e)) b.dealDamage(u, e, { amount: u.s.atk * u.s.atkScaleMul * scale, type: 'arts', isSkill: true, ignoreSleep: true, applyWay: 'ranged', tags: ['morphs:stars'] });
        }, () => u.skill.addCharge(1)) };
      return;
    }
    const pose = form(b, u, `Skill_${n}`, `Skill_${n}_Loop`);
    if (n === 2) {
      kit.skill = timed(u, { mods: { atkPct: bb.atk, aspd: bb.attack_speed }, targeting: { maxTargets: bb['attack@max_target'] }, onStart: pose.start, onEnd: pose.end, attack: { hitSleep: true } });
      return;
    }
    const splash = bb['attack@splash_atk_scale'];
    kit.skill = timed(u, { mods: { atkPct: bb.atk }, targeting: { rangeGrid: s.rangeGrid, maxTargets: bb['attack@max_target'] }, onEnd: pose.end,
      onStart: () => { pose.start(); for (let i = 0; i < bb.spawn_cnt_start; i++) u.mem.morphs.rise(null); },
      attack: { hitSleep: true, atkScale: bb['attack@atk_scale'], splashRadius: 1.5, splashScale: splash / bb['attack@atk_scale'], splashHitsFly: true,
        afterHit: (_b, a, _t, { x, y }) => { for (const t of kaltons(b, u)) if (Math.hypot(t.x - x, t.y - y) <= 1.5 + 1e-9)
          b.dealDamage(a, t, { amount: a.s.atk * a.s.atkScaleMul * splash, type: 'arts', isSkill: true, isSplash: true, applyWay: 'ranged' }); } } });
  },
  install({ b, u }) {
    const t1 = talent(u, 'max_token_cnt'), t2 = talent(u, 'damage_scale'), n = Number(u.def.skill.id.at(-1)), bb = u.def.skill.bb;
    let wakeAtk = 0;
    const morphs = u.mem.morphs = { stars: 0, rise };

    /** One more Kalton: on `at` or on a free tile of his range; with the field full, one of them grows instead. */
    function rise(at) {
      if (!t1) return;
      const seq = u.deploySeq;
      b.after(SPAWN_DELAY, () => {
        if (!live(u) || u.deploySeq !== seq) return;
        const here = kaltons(b, u), most = t1.max_token_cnt + (slot(u) > 1 ? bb['talent@skill_token_cnt_add'] ?? 0 : 0);
        const wanted = at == null ? [] : freeGround(b, [at]), free = wanted.length ? wanted : freeGround(b, u.rangeKeys);
        if (here.length < most && free.length) { const key = b.rng.pick(free); summon(Math.floor(key / COLS), key % COLS); return; }
        const least = Math.min(...here.map(t => t.mem.layers)), low = here.filter(t => t.mem.layers === least); if (!low.length) return;
        layer(b.rng.pick(low), 1);
      }, { owner: u });
    }
    function layer(t, by) {
      t.mem.layers += by; b.removeBuff(t, 'morphs:layers');
      if (t.mem.layers > 0) b.addBuff(t, { key: 'morphs:layers', stacks: t.mem.layers, maxStacks: 1e6, mods: { blockCnt: t1.block_cnt }, visible: true });
      t.hp = t.s.maxHp;
    }
    function summon(r, c) {
      const { record } = tokenRecord(b, u, KALTON);
      return b.spawnToken(u, KALTON, r, c, { def: { ...record, dmgType: 'arts' }, dir: 'RIGHT',
        kit: { skill: null, talents: [], trait: { attack: 'melee', dmgType: 'arts', projectile: 'none', canHitFly: false, hitSleep: true, maxTargets: 1, hits: 1, heal: null, splashRadius: 0, chain: null,
          hitsFn: (_b, t) => 1 + (t.mem.layers ?? 0), windup: (_b, t) => KALTON_HIT / Math.min(1, t.base.bat / t.s.interval), attackVisual: 'Attack' },
          install: (_b, t) => {
            t.mem.layers = 0;
            // During Endless Sweet Dreams an operator may be placed on a Kalton, which knocks it out.
            t.mem.yieldsTile = () => slot(u) === 3;
            b.addBuff(t, { key: 'morphs:kalton', flags: { healFree: true }, persist: true, allowDead: true });
          } } });
    }
    /** A Kalton, or one layer of it, is knocked out: it bumps into an enemy nearby and may rise again. */
    function fall(t, by) {
      const key = t.tileR * COLS + t.tileC;
      if (n === 1) morphs.stars = Math.min(bb.max_stack_cnt, morphs.stars + 1);
      if (b.rng() < (by === u ? t1.spawn_prob_morphs : t1.spawn_prob)) rise(key);
      if (slot(u) === 3 && b.rng() < bb['talent@skill_spawn_prob']) rise(null);
      const near = t2 ? b.foesInRadius(t.x, t.y, t2.range_radius).filter(e => live(e) && e.side === 'enemy') : [];
      if (near.length) b.addProjectile({ from: { x: t.x, y: t.y }, source: u, target: b.rng.pick(near), speed: 3, visual: 'orb', data: { arkpediaTrackedVisual: true, art: 'morphs:bump' },
        onHit: ({ target: e }) => { if (live(e)) b.addBuff(e, { key: BUMP, source: u, duration: t2.damage_duration + 1e-6, refresh: 'extend', interval: t2.interval,
          onTick: () => { if (live(e)) b.dealDamage(u, e, { amount: u.s.atk * t2.damage_scale, type: 'arts', ignoreSleep: true, canDodge: false, applyWay: 'none', tags: ['dot', 'morphs:bump'] }); } }); } });
    }
    const wake = e => {
      b.removeBuff(e, NIGHTMARE);
      b.fx('zone', { x: e.x, y: e.y, radius: 1, dur: .6, id: u.id, skill: 'morphs', effect: 'morphs:wake' });
      for (const v of b.foesInRadius(e.x, e.y, 1)) if (live(v) && v.side === 'enemy')
        b.dealDamage(u, v, { amount: wakeAtk * bb['attack@wake_atk_scale'], type: 'arts', isSkill: true, ignoreSleep: true, applyWay: 'none', tags: ['morphs:wake'] });
    };

    b.on('deploy', ({ unit }) => { if (unit === u) morphs.stars = 0; }, { owner: u });
    b.on('tick', () => { if (slot(u) === 2) wakeAtk = u.s.atk; }, { owner: u });
    if (t1) {
      b.on('death', ({ unit, reason }) => {
        if (reason !== 'killed' || unit.side !== 'enemy' || !live(u) || !bodyInKeys(unit, u.rangeKeySet)) return;
        rise(Math.round(unit.y) * COLS + Math.round(unit.x));
      }, { owner: u });
      // A lethal hit takes one layer; the Kalton underneath stands there with full HP.
      b.on('fatal', c => {
        const t = c.unit; if (t.ownerUnit !== u || t.defId !== KALTON || c.prevented || !(t.mem.layers > 0)) return;
        c.prevented = true; c.afterHpLoss = () => layer(t, -1);
        b.after(0, () => { if (live(u)) fall(t, c.source); });
      }, { owner: u });
      b.on('death', ({ unit: t, reason, killer }) => {
        if (t === u) { for (const k of kaltons(b, u)) b.retreat(k, { permanent: true, reason: 'owner-left' }); return; }
        if (t.ownerUnit !== u || t.defId !== KALTON || reason !== 'killed' || !live(u)) return;
        for (let i = 0; i <= (t.mem.layers ?? 0); i++) fall(t, killer);
      }, { owner: u });
    }
    // Bumper Waltz: every hit of a Kalton opens the enemy's resistance to Morpheus.
    if (t2) {
      b.on('damaged', c => {
        if (c.source?.ownerUnit === u && c.source.defId === KALTON && live(c.target) && c.amount > 0)
          b.addBuff(c.target, { key: PIERCE, source: u, refresh: 'stack', stacks: 1, maxStacks: t2['morphs_t_2[penetrate].max_stack_cnt'] });
      }, { owner: u });
      b.on('hit', c => {
        const stacks = c.source === u && c.dmg.type === 'arts' && c.target.findBuff(PIERCE)?.stacks;
        if (stacks) c.dmg.resIgnoreFlat = (c.dmg.resIgnoreFlat ?? 0) + stacks * t2.pen_per_stack;
      }, { owner: u });
    }
    if (n > 1) b.on('outputDamage', c => { if (c.source === u && slot(u) > 1) c.dmg.ignoreSleep = true; }, { owner: u });
    if (n === 2) {
      b.on('damaged', c => {
        const e = c.target, buff = e.findBuff?.(NIGHTMARE);
        if (buff && c.type !== 'element') { buff.data.taken += c.amount; if (buff.data.taken + 1e-6 >= e.s.maxHp * DREAM.wake) b.after(0, () => { if (live(e) && e.findBuff(NIGHTMARE)) wake(e); }); }
        if (slot(u) !== 2 || e.side !== 'enemy' || !live(e) || buff || !(c.amount > 0) || c.type === 'element' || !(c.source === u || c.source?.ownerUnit === u && c.source.defId === KALTON)) return;
        if (b.rng() < bb['attack@sleep_prob']) b.applyStatus(e, 'sleep', { source: u, duration: bb['attack@sleep'] });
      }, { owner: u });
      // Quiet Alarm: while it runs, falling asleep is falling into a nightmare.
      b.on('beforeStatus', c => {
        const e = c.target; if (c.status !== 'sleep' || e.side !== 'enemy') return;
        if (e.findBuff(NIGHTMARE)) { c.cancel = true; return; }
        if (slot(u) !== 2 || !live(u)) return;
        c.cancel = true; wakeAtk = u.s.atk;
        const buff = b.addBuff(e, { key: NIGHTMARE, source: u, duration: DREAM.duration, flags: { stun: true, noBlock: true }, data: { taken: 0 }, visible: true,
          onExpire: () => { if (live(e)) wake(e); } });
        if (buff) { b._unblock(e); rise(Math.round(e.y) * COLS + Math.round(e.x)); }
      }, { owner: u });
    }
    // Endless Sweet Dreams: the Kalton with the least HP takes most of what hits him.
    if (n === 3) b.on('damageFinal', c => {
      if (c.target !== u || slot(u) !== 3 || !['phys', 'arts'].includes(c.dmg.type) || !(c.amount > 0)) return;
      const [t] = kaltons(b, u).sort((a, d) => a.hp - d.hp || a.deploySeq - d.deploySeq); if (!t) return;
      const passed = c.amount; c.amount *= 1 - bb.damage_morphs_resistance;
      b.after(0, () => { if (live(t)) b.dealDamage(c.source, t, { amount: passed * bb.damage_ghost_scale, type: 'true', sourceless: true, canDodge: false, applyWay: 'none', tags: ['morphs:passed'] }); });
    }, { owner: u });
  },
};
