// SPDX-License-Identifier: GPL-3.0-or-later
// Lone Trail traffic units: 'Traffic Tower' (enemy_1332_cbterm[_2]) and the 'Traffic Officer' it ejects
// (enemy_1333_cbbgen[_2]). Every number arrives in `p` from the reviewed contract
// (shared/arkpedia/enemy-lone-trail-traffic-features.js).
import { ordinaryEnemyAttackSequence, validateEnemyAttackAnimation } from './arkpedia-enemy-attack-sequence.js';
import { projectileSingleAttack } from './arkpedia-enemy-projectiles.js';
import { deathAreaDebuff } from './arkpedia-enemy-death-area.js';
import { remainingRoute, spawnChildren } from './arkpedia-enemy-spawn.js';
import { groundSummonPosition } from './arkpedia-enemy-summons.js';
import { damageStatDecay } from './enemies.js';

const pos = v => Number.isFinite(v) && v > 0;

/** The Tower's ranged shot, its damage-counted DEF/RES loss and, on death, the ejected Officer (not silenceable). */
export function trafficTower(p) {
  if (!pos(p?.shot?.speed) || !pos(p.shot.lifetime) || !pos(p.decay?.maxStacks) || !pos(p.decay.stackCap)
    || !Number.isFinite(p.decay.defTotal) || !Number.isFinite(p.decay.resTotal) || typeof p.summon?.key !== 'string'
    || !(p.summon.delay >= 0) || !pos(p.summon.count)) throw Error('Invalid Traffic Tower parameters');
  validateEnemyAttackAnimation(p.attack);
  const shot = projectileSingleAttack({ speed: p.shot.speed, lifetime: p.shot.lifetime, type: 'phys' });
  const sequence = ordinaryEnemyAttackSequence(() => p.attack,
    (b, e, target, cast) => shot.attack({ targets: [target], attackId: cast.attackId }, b, e));
  const decay = damageStatDecay(p.decay);
  return {
    ...sequence,
    spawn(b, e, a) { shot.spawn(b, e); sequence.spawn(b, e, a); },
    taken: decay.taken,
    // enemy_cbterm_summon, ON_OWNER_KILLED: SummonEnemiesFollowMyRoute after 1.1 s, scheduler-owned, walkable tiles only.
    death(c, b, e) {
      if (c.reason !== 'killed') return;
      const route = remainingRoute(e), at = [e.y, e.x];
      const spawn = () => {
        const place = groundSummonPosition(b.grid, at);
        return place ? spawnChildren(b, e, p.summon.key, p.summon.count, { route, pos: place }) : [];
      };
      if (b.stageWaveScheduler) b.stageWaveScheduler.scheduleSummon(e, p.summon.delay, spawn);
      else b.after(p.summon.delay, spawn, { holdsBattle: true });
    },
  };
}

/** Boom: projectile_on_killed, unless Silenced: a Physical SPLASH of ATK x atk_scale on every ground or aerial
 *  operator in the 1.25 circle. */
export function trafficBoom(p) {
  if (!pos(p?.radius) || !pos(p.scale)) throw Error('Invalid Traffic Tower Boom parameters');
  return deathAreaDebuff({ radius: p.radius, scale: p.scale, type: 'phys', key: 'trafficBoom', air: true });
}

/** Invisible: enemy_cbbgen_start (switch_mode_restart_fsm, mode 1 'Start') for invisible_duration s: Invisible and
 *  MOVE_SPEED MULTIPLIER move_speed. Start replaces the Move clip with its Start loop; at the end it returns to mode 0. */
export function trafficOfficerStart(p) {
  if (!pos(p?.duration) || !Number.isFinite(p.movePct)) throw Error('Invalid Traffic Officer parameters');
  const KEY = 'enemy_cbbgen_start';
  return {
    spawn(b, e, a) {
      a.until = b.time + p.duration;
      b.addBuff(e, { key: KEY, source: e, duration: p.duration, visible: true, flags: { stealth: true }, mods: { movePct: p.movePct } });
    },
    tick(b, e, a) {
      const start = !!e.findBuff(KEY);
      const walking = start && e.alive && e.moving && !(e.skillAnimUntil > b.time);
      if (walking) {
        if (e.mem.regularFormVisual?.playId !== 'trafficOfficerStart')
          e.mem.regularFormVisual = { clip: 'Start', loop: true, speed: e.s.slowDownRate, playId: 'trafficOfficerStart' };
      } else if (e.mem.regularFormVisual?.playId === 'trafficOfficerStart') e.mem.regularFormVisual = null;
    },
  };
}
