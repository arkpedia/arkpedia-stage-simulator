// SPDX-License-Identifier: GPL-3.0-or-later
// "Emperor's Blade", the Broken (kind brokenBlade). Every number arrives in `p` from the reviewed contract
// (shared/arkpedia/enemy-broken-blade-features.js); its ordinary attack is the generic enemy attack.
import { timedEnemyCasts } from './arkpedia-enemy-timed-casts.js';
import { enemyAttackTargets, sortAllyTargets, areaSelectable, targetableNeutrals } from '../targeting.js';

const live = u => u?.alive && u.deployed !== false && !u.hidden;
export const BLEEDING = 'dyegrd_t[delay_dot_core]';

export function brokenBlade(p) {
  const pos = v => Number.isFinite(v) && v > 0;
  if (!(p?.aoe && pos(p.aoe.cooldown) && p.aoe.initial >= 0 && pos(p.aoe.duration) && p.aoe.release >= 0 && p.aoe.release <= p.aoe.duration
    && typeof p.aoe.clip === 'string' && pos(p.aoe.range) && pos(p.aoe.radius) && pos(p.aoe.scale)
    && p.bleed && pos(p.bleed.delay) && pos(p.bleed.interval) && pos(p.bleed.ratio) && p.bleed.ratio <= 1)) throw Error('Invalid Broken Blade parameters');
  // AOE: the trigger takes one unit in its attack range; at the clip's attack event, every ground unit of the players'
  // side (a Miner Guerrilla too) within the radius of that unit takes the damage, the unit itself included.
  const casts = timedEnemyCasts([{ initial: p.aoe.initial, cooldown: p.aoe.cooldown, ability: 'AOE', duration: p.aoe.duration, release: p.aoe.release, slowDown: true,
    select: (b, e) => sortAllyTargets(e, enemyAttackTargets(b, e, p.aoe.range)).slice(0, 1),
    fire(b, e, targets) {
      const t = targets[0];
      if (!live(t)) return;
      const a = e.mem.ab.list.find(x => 'aoes' in x);
      if (a) a.aoes += 1;
      const hit = [...b.alliesInRadius(t.x, t.y, p.aoe.radius), ...targetableNeutrals(b, e, t.x, t.y, p.aoe.radius)];
      for (const u of new Set(hit)) if (live(u) && !u.isFlying && (u === t || areaSelectable(e, u)))
        b.dealDamage(e, u, { amount: e.s.atk * p.aoe.scale, type: 'phys', isAttack: false, applyWay: 'none', tags: ['brokenBlade:aoe'] });
    } }]);
  return {
    spawn(b, e, a) {
      casts.spawn(b, e, a); e.profile.noProjectile = true; // its Attack names none: the blow lands as it strikes
      Object.assign(a, { aoes: 0, bleedIn: p.bleed.delay, bleeding: false, bleedT: 0, bled: 0 });
    },
    tick(b, e, a, dt) {
      if (!e.alive) return;
      // DelayBloodDot: world time from its appearance; then it stands and bleeds, the first tick one interval later.
      if (!a.bleeding) {
        a.bleedIn -= dt;
        if (a.bleedIn <= 1e-9) {
          a.bleeding = true;
          b.addBuff(e, { key: BLEEDING, persist: true, visible: true, flags: { noMove: true } });
        }
      } else {
        a.bleedT += dt;
        while (e.alive && a.bleedT + 1e-9 >= p.bleed.interval) {
          a.bleedT -= p.bleed.interval; a.bled += 1;
          b.dealDamage(null, e, { amount: e.s.maxHp * p.bleed.ratio, type: 'true', applyWay: 'none', tags: ['brokenBlade:bleed'] });
        }
        if (!e.alive) return;
      }
      casts.tick(b, e, a, dt);
    },
    status(c, b, e, a) { casts.status(c, b, e, a); },
    death(c, b, e, a) { casts.death(c, b, e, a); },
  };
}
