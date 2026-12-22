// SPDX-License-Identifier: GPL-3.0-or-later
// Clementia (Primal Guard): erosion injury, the banishing pod and the sea that answers every erosion burst.
import { canTargetEnemy } from '../targeting.js';
import { resolveHit } from '../ai.js';
import { attack, facing, form, injure, live, model, next, rate, slot, talent, timed } from './arkpedia-later-cn-shared.js';

const GROUND = { canHitFly: false }, POD = { speed: 2, tiles: 3, half: .55 }, POOL = { radius: 1.5, time: 2 };
const erode = (b, u, e, amount) => injure(b, u, e, amount, 'erosion', 'clemnt:erosion');
const strike = (b, u, e, scale, type, tag) => { if (live(e)) b.dealDamage(u, e, { amount: u.s.atk * u.s.atkScaleMul * scale, type, element: 'erosion', isSkill: true, canDodge: type === 'phys', applyWay: 'none', tags: [tag] }); };

/** The pod carries ground enemies along until it stops, then leaves a whirlpool. */
function sendPod(b, u, bb, done) {
  const [fr, fc] = u.fwd; let tiles = 0;
  while (tiles < POD.tiles && b.grid.groundPassable(u.tileR + fr * (tiles + 1), u.tileC + fc * (tiles + 1))) tiles++;
  const held = new Map(), at = { x: u.x, y: u.y }; let weight = 0;
  const drop = e => { held.delete(e); b.removeBuff(e, 'clemnt:carried'); if (e.route) e.route.pts = null; };
  const take = () => {
    for (const e of b.foesInRadius(at.x, at.y, 1.5)) {
      if (held.has(e) || held.size >= bb['attack@max_passenger_cnt'] || e.side !== 'enemy' || !canTargetEnemy(u, e, GROUND)) continue;
      if (Math.abs(e.x - at.x) > POD.half || Math.abs(e.y - at.y) > POD.half || e.isBoss || e.s.flags.noDisplace || e.def?.staticBody || e.def?.immune?.has('be_teleported')) continue;
      if (weight + e.s.massLevel > bb['attack@max_passenger_mass']) continue;
      weight += e.s.massLevel; held.set(e, true); b._unblock(e);
      b.addBuff(e, { key: 'clemnt:carried', source: u, flags: { noMove: true, unblockable: true } });
    }
  };
  const stop = () => {
    for (const e of [...held.keys()]) drop(e);
    const pool = { ...at }; b.fx('zone', { ...pool, radius: POOL.radius, dur: POOL.time, id: u.id, skill: 'clemnt', effect: 'clemnt:pool' });
    let age = 0; const slowed = new Set();
    const inside = () => b.foesInRadius(pool.x, pool.y, POOL.radius).filter(e => live(e) && e.side === 'enemy');
    const sync = () => {
      const now = new Set(age + 1e-9 < POOL.time ? inside() : []);
      for (const e of slowed) if (!now.has(e)) { b.removeBuff(e, 'clemnt:pool'); slowed.delete(e); }
      for (const e of now) if (!slowed.has(e)) { slowed.add(e); b.addBuff(e, { key: 'clemnt:pool', source: u, mods: { moveMul: 1 + bb['attack@move_speed'] } }); }
    };
    sync();
    b.every(b.dt, (_b, timer) => {
      const second = Math.floor(age + 1e-9); age += b.dt;
      if (Math.floor(age + 1e-9) > second) for (const e of inside()) { erode(b, u, e, bb['attack@water_element']); strike(b, u, e, bb['attack@physical_atk_scale'], 'phys', 'clemnt:pool'); }
      sync(); if (age + 1e-9 >= POOL.time) timer.cancel();
    });
    done();
  };
  if (!tiles) { stop(); return; }
  take();
  b.addProjectile({ from: { ...at }, source: u, to: { x: at.x + fc * tiles, y: at.y + fr * tiles }, speed: POD.speed, maxAge: 10, visual: 'orb', data: { arkpediaTrackedVisual: true, art: fc ? 'clemnt:pod' : 'clemnt:pod-upright' },
    onMove: ({ x, y }) => {
      const dx = x - at.x, dy = y - at.y; at.x = x; at.y = y;
      for (const e of [...held.keys()]) {
        if (!live(e)) { held.delete(e); continue; }
        if (!b.grid.groundPassable(Math.round(e.y + dy), Math.round(e.x + dx))) { drop(e); continue; }
        e.x += dx; e.y += dy;
      }
      take();
    },
    onHit: stop });
}

/** Three waves at the place of an erosion burst: the tile and the four around it. */
function seaStrike(b, u, bb, target) {
  const at = { x: Math.round(target.x), y: Math.round(target.y) }; let waves = 0;
  b.fx('zone', { ...at, radius: 1.5, dur: bb.projectile_life_time, id: u.id, skill: 'clemnt', effect: 'clemnt:sea' });
  b.every(1, (_b, timer) => {
    for (const e of [...b.enemies]) {
      if (!live(e) || !canTargetEnemy(u, e, { canHitFly: false, hitSleep: true }) || Math.abs(Math.round(e.x) - at.x) + Math.abs(Math.round(e.y) - at.y) > 1) continue;
      strike(b, u, e, bb.s3_atk_scale, 'phys', 'clemnt:sea'); strike(b, u, e, bb.ep_damage_scale, 'elemental', 'clemnt:sea');
    }
    if (++waves === 3) timer.cancel();
  });
}

export const clementia = {
  customize({ b, u, kit }) {
    const s = u.def.skill, bb = s.bb, n = Number(s.id.at(-1)), down = a => facing(a) === 'DOWN';
    const loop = a => slot(a) > 1 ? `Skill_${down(a) ? 'Down_' : ''}${n}_Loop` : down(a) ? 'Attack_Down' : 'Attack';
    kit.trait = attack(b, { clip: loop, fly: false });
    if (n === 1) {
      kit.skill = next(u, { atkScale: bb.atk_scale, attackVisual: 'Skill_1', windup: (_b, a) => model(a).hits.Skill_1[0] / rate(a),
        onEachHit: ({ target, dealt }) => erode(b, u, target, dealt * bb.ep_damage_ratio) });
      return;
    }
    const stem = `Skill_${u.dir === 'DOWN' ? 'Down_' : ''}${n}`, pose = form(b, u, stem, `${stem}_Loop`), LOCK = 'clemnt:pod';
    if (n === 2) {
      kit.skill = timed(u, { mods: { aspd: bb.attack_speed }, targeting: { rangeGrid: s.rangeGrid },
        onStart: ({ skill }) => {
          const act = skill.activations; pose.start(); b.addBuff(u, { key: LOCK, flags: { disarm: true } });
          const release = () => { if (u.skill.activations === act) b.removeBuff(u, LOCK); };
          b.after(model(u).hits[`${stem}_Begin`][0], () => { if (live(u) && u.skill.active && u.skill.activations === act) sendPod(b, u, bb, release); else release(); });
        },
        onEnd: ctx => { b.removeBuff(u, LOCK); pose.end(ctx); },
        attack: { atkScale: bb['attack@aoe_atk_scale'], launchAttack: (_b, a, p, target, info) => {
          const near = b.foesInRadius(target.x, target.y, 1.1).filter(e => e !== target && e.side === 'enemy' && canTargetEnemy(a, e, p))
            .sort((x, y) => Math.hypot(x.x - target.x, x.y - target.y) - Math.hypot(y.x - target.x, y.y - target.y));
          for (const e of [target, ...near].slice(0, bb['attack@max_target'])) if (live(e)) resolveHit(b, a, p, e, info, e.x, e.y);
        } } });
      return;
    }
    kit.skill = { ...timed(u, {}), kind: 'ammo', duration: 0, ammo: bb.trigger_time, manualCancel: true, targeting: { rangeGrid: s.rangeGrid, maxTargets: bb['attack@max_target'] },
      onStart: pose.start, onEnd: pose.end, onAttack: ctx => { ctx.noAmmo = true; },
      attack: { atkScale: bb['attack@atk_scale'], onEachHit: ({ target, dealt }) => erode(b, u, target, dealt * bb['attack@ep_damage_ratio']) } };
  },
  install({ b, u }) {
    const verdict = talent(u, 't1_atk_scale'), guard = talent(u, 'damage_resistance_normal');
    if (verdict) b.on('sourceAtkScale', c => {
      if (c.source !== u || c.dmg.type !== 'phys' || c.target.side !== 'enemy') return;
      const weak = c.target.s.def < c.target.base.def - 1e-6;
      if (b.rng() < (weak ? verdict.prob_special : verdict.prob_normal)) { c.scale *= verdict.t1_atk_scale; c.dmg.tags = [...c.dmg.tags ?? [], 'clemnt:verdict']; }
    }, { owner: u });
    if (guard) b.on('damageFinal', c => {
      const e = c.source;
      if (c.target !== u || !e || e.side !== 'enemy' || !['phys', 'arts'].includes(c.dmg.type)) return;
      const [fr, fc] = u.fwd, ahead = Math.round((e.y - u.y) * fr + (e.x - u.x) * fc) >= 0;
      if (ahead || e.blockedBy === u) c.amount *= 1 - (e.tags?.has?.('seamonster') ? guard.damage_resistance_seamonster : guard.damage_resistance_normal);
    }, { owner: u });
    if (u.def.skill.id.endsWith('_3')) b.on('elementBurst', ({ target, element }) => {
      if (element !== 'erosion' || target.side !== 'enemy' || target.isFlying || !live(u) || slot(u) !== 3) return;
      const { bb } = u.skill; if (u.skill.consumeAmmo(1, { triggerEvent: true })) seaStrike(b, u, bb, target);
    }, { owner: u });
  },
};
