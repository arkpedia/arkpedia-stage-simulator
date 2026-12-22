// SPDX-License-Identifier: GPL-3.0-or-later
// Территория (Ambusher): the Kingdom, a ground of her own that hurts, slows and in the end collapses.
import { canTargetEnemy } from '../targeting.js';
import { bodyInKeys } from '../body.js';
import { COLS } from '../constants.js';
import { attack, form, live, model, rate, slot, talent, timed } from './arkpedia-later-cn-shared.js';

const GROUND = { canHitFly: false, hitSleep: true }, CROSS = [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]], AURA = 'dminon:kingdom';
const standing = (b, u, keys) => b.enemies.filter(e => live(e) && e.side === 'enemy' && canTargetEnemy(u, e, GROUND) && bodyInKeys(e, keys));

export const territory = {
  customize({ b, u, kit }) {
    const s = u.def.skill, bb = s.bb, n = Number(s.id.at(-1)), stem = `Skill_${n}`, pose = form(b, u, stem, `${stem}_Loop`);
    kit.trait = attack(b, { clip: a => slot(a) ? `${stem}_Loop` : 'Attack', fly: false, allInRange: true });
    const start = more => () => { pose.start(); more?.(); };
    if (n === 1) kit.skill = timed(u, { mods: { aspd: bb.attack_speed }, onStart: start(() => { u.mem.dminonSlowed = new Set(); }), onEnd: pose.end });
    else if (n === 2) kit.skill = timed(u, { mods: { atkPct: bb.atk }, targeting: { rangeGrid: s.rangeGrid }, onEnd: pose.end,
      onStart: start(() => {
        if (++u.mem.dminonUses < 2) return;
        u.skill.timeLeft = Infinity; b.addBuff(u, { key: 'dminon:again', source: u, mods: { aspd: bb.attack_speed } });
      }) });
    else kit.skill = timed(u, { mods: { atkPct: bb.atk, aspd: bb.attack_speed }, targeting: { rangeGrid: s.rangeGrid }, onStart: start(),
      // When she leaves during the skill, the Kingdom she spread still collapses with the rest.
      onEnd: ctx => { pose.end(ctx); if (live(u)) u.mem.dminonSpread.clear(); } });
  },
  install({ b, u }) {
    const ground = talent(u, 'attack_speed'), end = talent(u, 'stun'), spread = u.mem.dminonSpread = new Set(), age = new Map(), trait = u.def.traitBb?.prob ?? .5;
    let kingdom = new Set(), atk = 0, ready = 0;
    b.addBuff(u, { key: 'trait:stalker', mods: { dodgePhys: trait, dodgeArts: trait, taunt: -1 }, persist: true, allowDead: true });
    const leave = e => { b.removeBuff(e, AURA); age.delete(e); };
    b.on('deploy', ({ unit }) => { if (unit === u) { u.mem.dminonUses = 0; spread.clear(); ready = 0; } }, { owner: u });
    b.on('tick', () => {
      if (!live(u) || !ground) { for (const e of [...age.keys()]) leave(e); u.mem.tileEffects = null; return; }
      kingdom = new Set([...u.rangeKeys, ...spread]); atk = u.s.atk;
      u.mem.tileEffects = { name: 'dminon:kingdom', keys: kingdom };
      const now = standing(b, u, kingdom), here = new Set(now), n = slot(u), open = n === 2;
      for (const e of [...age.keys()]) if (!here.has(e)) leave(e);
      for (const e of now) {
        const had = e.findBuff(AURA);
        if (!had || had.data?.open !== open) b.addBuff(e, { key: AURA, source: u, data: { open }, mods: { aspd: ground.attack_speed, ...(open ? { dodgePhys: -1, dodgeArts: -1 } : {}) } });
        if (n === 1 && !u.mem.dminonSlowed.has(e)) { u.mem.dminonSlowed.add(e); b.applyStatus(e, 'sluggish', { source: u, duration: u.skill.bb.sluggish }); }
        const time = (age.get(e) ?? 0) + b.dt; age.set(e, time);
        if (Math.floor(time + 1e-9) > Math.floor(time - b.dt + 1e-9))
          b.dealDamage(u, e, { amount: u.s.atk * ground.atk_scale, type: 'arts', canDodge: false, applyWay: 'melee', tags: ['dot', 'dminon:kingdom'] });
      }
    }, { owner: u });
    // Uninhabited Kingdom: whoever strikes a unit on the Kingdom finds it under their own feet.
    b.on('damaged', c => {
      const { source: e, target: a, dmg } = c;
      if (slot(u) !== 3 || !live(u) || a.side !== 'ally' || e?.side !== 'enemy' || e.isFlying || !live(e) || !(dmg?.isAttack || dmg?.isSkill) || b.time + 1e-9 < ready) return;
      if (!kingdom.has(a.tileR * COLS + a.tileC)) return;
      const { bb } = u.skill, r = Math.round(e.y), k = Math.round(e.x), cells = new Set(); ready = b.time + bb['attack@cd'];
      for (const [dr, dc] of CROSS) if (b.grid.inRect(r + dr, k + dc)) { cells.add((r + dr) * COLS + k + dc); spread.add((r + dr) * COLS + k + dc); }
      const hit = u.s.atk * bb['attack@aoe_atk_scale'];
      b.after(0, () => { for (const v of standing(b, u, cells)) b.dealDamage(u, v, { amount: hit, type: 'phys', isSkill: true, applyWay: 'none', tags: ['dminon:spread'] }); }, { owner: u });
    }, { owner: u });
    // This Body Is the Border: when she leaves, the Kingdom collapses on everyone who stands on it.
    if (end) b.on('death', ({ unit, reason }) => {
      if (unit !== u) return;
      const keys = kingdom, power = atk; kingdom = new Set();
      const collapse = () => {
        for (const key of keys) b.fx('zone', { x: key % COLS, y: Math.floor(key / COLS), radius: .5, dur: .7, id: u.id, skill: 'dminon', effect: 'dminon:collapse' });
        for (const e of standing(b, u, keys)) {
          b.applyStatus(e, 'stun', { source: u, duration: end.stun });
          b.dealDamage(u, e, { amount: power * end.atk_scale, type: 'arts', applyWay: 'none', tags: ['dminon:end'] });
        }
      };
      if (reason === 'killed') b.after(.6, collapse); else collapse();
    }, { owner: u });
  },
};
