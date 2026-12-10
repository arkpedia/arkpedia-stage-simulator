// SPDX-License-Identifier: GPL-3.0-or-later
// 'Planetary Debris' (enemy_1334_ristar), Default mode. Numbers arrive in `p` from shared/arkpedia/enemy-ristar-features.js;
// the gravity fall and the slow start come from the controller (arkpedia-stage-gravity.js). Review:
// docs/STAGE-GRAVITY-REVIEW.md.
// - RistarMove(dir): from its tile, the farthest tile of the unbroken run of rails (tile_ristar_road[_forbidden])
//   starting next to it; occupancy is not checked. Its route becomes MOVE there (straight) and WAIT 99999 s; the hit
//   count clears. No rail next to it, or already bound there: nothing.
// - Gravity fall: every 0.1 s, RistarMove(gravity), unless anti-gravity (anti_duration after a push) holds it.
// - Hits: each landed hit (any amount, HP stays full) records a direction — a non-enemy source's facing; an enemy
//   source: away from it, and the count restarts — and adds 1 while it stands. Every 0.03 s, at max_hit_count with a
//   rail next to it that way: RistarMove that way, 0.2 s INVINCIBLE and +100 % move speed, anti-gravity. A push it
//   refuses (cannot be shifted) sets the count to max_hit_count.
// - While it moves by itself: other WALK enemies within 0.6 (+ their 0.1 body) take enemy_damage x damage_scale
//   Physical and a knockback along its motion; operators on low ground within 0.6 (+ 0.25) take ally_damage x
//   damage_scale Physical; each unit at most once per 2 s per circle.
// - While it stands, its tile is obstacle-like for enemies and refuses deployment.
// - Only units on its tile or the 4 next to it select it (targeting.js `plusHitRange`). Not blockable, not shiftable,
//   immune to Slow, aggression -1.
// - After a turn of gravity: two `enemy_ristar_gractrl_speed` buffs, each MOVE_SPEED MULTIPLIER -0.64 x remaining
//   ratio of 2.2 s, while it moves vertically (wiki: -128 % decaying to 0 over 2.2 s).
// - Crossroads (arkpedia-enemy-crossroads.js) acts through `e.mem.ristarApi`: its auras hold the gravity fall
//   (gractrl_block) and slow it while it is in range, its aura pushes it away (no start buff), and its hits zero the
//   count and push it at once with the start buff (never adding a hit).
import { ALLY_COLLIDER_RADIUS } from '../constants.js';
import { DIR_VEC } from '../../../shared/direction.js';
import { moveDirection } from './arkpedia-stage-gravity.js';

const BODY = .1; // an enemy unit's own collider (the engine's convention, arkpedia-enemy-mirbst.js)
const IMMUNE = 'enemy_ristar_immune', START = 'enemy_ristar_start', SLOW = 'enemy_ristar_gractrl_speed';
const CB_SLOW = 'enemy_cbsisy_ristar_speed_down';
const SLOW_START = Object.freeze({ duration: 2.2, value: -.64, count: 2, interval: .05 });
const installed = new WeakSet();
const live = u => !!u && u.alive && u.deployed !== false && !u.hidden && !u.removed;

function install(b) {
  if (installed.has(b)) return;
  installed.add(b);
  b.on('beforeStatus', c => { if (c.target?.mem?.ristar && (c.status === 'slow' || c.status === 'sluggish')) c.cancel = true; });
  b.on('pushAttempt', ({ enemy }) => { const a = enemy?.mem?.ristarState; if (a && live(enemy)) a.hit = Math.max(a.hit, a.p.maxHit); });
  b.on('gravityChanged', () => {
    for (const e of b.enemies) if (e.mem.ristarState && live(e)) e.mem.ristarState.slowUntil = b.time + SLOW_START.duration;
  });
}

export function ristar(p) {
  const pos = v => Number.isFinite(v) && v >= 0, opt = v => v === null || pos(v);
  // A level-2 record lacks values (enemy-ristar-features.js): it is inert without the controller and refused with it.
  const partial = !!p && [p.enemy?.damage, p.enemy?.scale, p.enemy?.force, p.enemy?.stun, p.ally?.damage, p.ally?.scale, p.maxHit, p.antiDuration].includes(null);
  if (!p || ![p.enemy?.damage, p.enemy.scale, p.enemy.force, p.enemy.stun, p.ally?.damage, p.ally.scale, p.antiDuration].every(opt)
    || !(p.maxHit === null || Number.isSafeInteger(p.maxHit) && p.maxHit >= 1) || p.radius !== .6 || p.cooldown !== 2 || !(p.counterInterval > 0)
    || !(p.startDuration > 0) || !(p.startMove > 0) || !Array.isArray(p.rails) || !p.rails.length)
    throw Error('Invalid Planetary Debris parameters');
  const rail = (b, r, c) => b.grid.inBounds(r, c) && p.rails.includes(b.grid.tile(r, c)?.key);
  /** RistarMove: true when the route was rewritten. */
  const move = (b, e, a, dir) => {
    // RistarMove needs the controller at (0,0); without it the Debris only walks its route.
    const v = DIR_VEC[dir];
    if (!v || !b.stageGravity) return false;
    let r = Math.round(e.y), c = Math.round(e.x), end = null;
    while (rail(b, r + v[0], c + v[1])) { r += v[0]; c += v[1]; end = [r, c]; }
    if (!end) return false;
    const R = e.route, leg = R?.legs?.[R.legIdx];
    if (!R || leg?.t === 'move' && leg.r === end[0] && leg.c === end[1]) return false;
    R.legs = [{ t: 'move', r: end[0], c: end[1], straight: true }, { t: 'wait', time: 99999 }, ...R.legs.filter(l => l.final)];
    R.legIdx = 0; R.pts = null; R.waitLeft = null;
    a.hit = 0;
    unpark(b, a);
    return true;
  };
  const park = (b, e, a) => {
    const r = Math.round(e.y), c = Math.round(e.x);
    if (a.parked?.[0] === r && a.parked[1] === c) return;
    unpark(b, a);
    a.parked = [r, c];
    b.grid.setObstacle(r, c, true, 'crate');
    (b.noDeployTiles ??= new Set()).add(`${r},${c}`);
  };
  const unpark = (b, a) => {
    if (!a.parked) return;
    const [r, c] = a.parked;
    a.parked = null;
    // Another Ristar may stand on the same tile only in transit; the last one to leave clears it.
    if (b.enemies.some(o => o.mem.ristarState?.parked?.[0] === r && o.mem.ristarState.parked[1] === c)) return;
    b.grid.setObstacle(r, c, false, 'crate');
    b.noDeployTiles?.delete(`${r},${c}`);
  };
  const ready = (a, key, u, now) => {
    const at = a.cool.get(key).get(u);
    if (at != null && now < at) return false;
    a.cool.get(key).set(u, now + p.cooldown);
    return true;
  };
  const collide = (b, e, a, motion) => {
    const now = b.time;
    for (const t of b.enemies) {
      if (t === e || !live(t) || t.motion !== 'WALK' || t.isFlying || t.findBuff?.('enemy_cbsisy_t')) continue;
      if (Math.hypot(t.x - e.x, t.y - e.y) > p.radius + BODY + 1e-9 || !ready(a, 'enemy', t, now)) continue;
      b.dealDamage(e, t, { amount: p.enemy.damage * p.enemy.scale, type: 'phys', isAttack: false, tags: ['ristarCollision'] });
      if (live(t) && motion) b.push(t, p.enemy.force, { dir: { x: motion.x, y: motion.y } });
      if (live(t) && p.enemy.stun > 0) b.applyStatus(t, 'stun', { duration: p.enemy.stun, source: e });
    }
    for (const u of b.alliesInRadius(e.x, e.y, p.radius + ALLY_COLLIDER_RADIUS)) {
      if (!live(u) || u.kind === 'device' || !b.grid.isLow(u.tileR ?? Math.round(u.y), u.tileC ?? Math.round(u.x))) continue;
      if (!ready(a, 'ally', u, now)) continue;
      b.dealDamage(e, u, { amount: p.ally.damage * p.ally.scale, type: 'phys', isAttack: false, tags: ['ristarCollision'] });
    }
  };
  return {
    spawn(b, e, a) {
      const g = b.stageGravity;
      if (g && partial) throw Error('Planetary Debris other than level 0 is not implemented');
      install(b);
      Object.assign(a, { p, hit: 0, dir: null, parked: null, counterAt: b.time, antiUntil: -Infinity, slowUntil: -Infinity, slowAt: b.time,
        last: { x: e.x, y: e.y }, cool: new Map([['enemy', new Map()], ['ally', new Map()]]), heldAt: -Infinity, cbSlowAt: -Infinity, cbSlow: 0 });
      e.mem.ristar = true; e.mem.ristarState = a; e.mem.plusHitRange = true;
      e.mem.ristarApi = {
        // gractrl_block: the gravity fall waits while a Crossroads aura covers it. A hold lasts through the next step
        // too, as the controller may tick before the Crossroads within a step.
        hold: () => { a.heldAt = b.time; },
        // RistarSpeedDown, refreshed every step while it covers the Debris.
        speedDown: value => { a.cbSlowAt = b.time; a.cbSlow = value; },
        // enemy_cbsisy_move_ristar: record the direction; with a rail that way, RistarMove (no start buff).
        auraPush: dir => { if (!live(e) || !dir) return; a.dir = dir; move(b, e, a, dir); },
      };
      e.profile.noAttack = true;
      b.addBuff(e, { key: IMMUNE, persist: true, flags: { unblockable: true, noDisplace: true }, mods: { taunt: -1, damageHpFloorRatio: 1 } });
      a.fall = () => { if (live(e) && b.time + 1e-9 >= a.antiUntil && b.time - a.heldAt > b.dt + 1e-9) move(b, e, a, g.dir); };
      g?.fall.add(a.fall);
    },
    tick(b, e, a) {
      if (!live(e)) return;
      const motion = { x: e.x - a.last.x, y: e.y - a.last.y };
      a.last = { x: e.x, y: e.y };
      const moving = e.moving && Math.hypot(motion.x, motion.y) > 1e-9;
      if (moving) {
        unpark(b, a);
        const d = Math.hypot(motion.x, motion.y);
        collide(b, e, a, { x: motion.x / d, y: motion.y / d });
      } else if (!e.moving) park(b, e, a);
      // The hit counter.
      while (b.time + 1e-9 >= a.counterAt) {
        a.counterAt += p.counterInterval;
        if (a.hit >= p.maxHit && a.dir && move(b, e, a, a.dir)) {
          a.antiUntil = b.time + p.antiDuration;
          b.addBuff(e, { key: START, duration: p.startDuration, refresh: 'replace', flags: { invulnerable: true }, mods: { movePct: p.startMove } });
        }
      }
      // Crossroads' RistarSpeedDown: present while an aura refreshed it this tick.
      const slowed = b.time - a.cbSlowAt <= b.dt + 1e-9;
      if (slowed && !e.findBuff(CB_SLOW)) b.addBuff(e, { key: CB_SLOW, persist: true, mods: { movePct: a.cbSlow } });
      else if (!slowed && e.findBuff(CB_SLOW)) b.removeBuff(e, CB_SLOW);
      // The slow start after a turn of gravity, while it moves vertically.
      if (b.time + 1e-9 >= a.slowAt) {
        a.slowAt = b.time + SLOW_START.interval;
        const left = a.slowUntil - b.time, vertical = moving && Math.abs(motion.y) > Math.abs(motion.x);
        if (left > 1e-9 && vertical)
          b.addBuff(e, { key: SLOW, duration: left, refresh: 'replace', mods: { movePct: SLOW_START.value * SLOW_START.count * left / SLOW_START.duration } });
        else if (e.findBuff(SLOW)) b.removeBuff(e, SLOW);
      }
    },
    taken(c, b, e, a) {
      const amount = c.hpFloor ? c.hpFloor.unflooredAmount : c.amount;
      if (!(amount > 0)) return;
      const s = c.source;
      if (s?.side === 'enemy' && s.kind === 'enemy') {
        // A projectile records its flight (a Crossroads laser carries it as a tag), else away from the enemy.
        const flight = c.dmg?.tags?.find(t => t.startsWith('ristarDir:'))?.slice(10);
        a.dir = flight || (moveDirection(s, e) ?? a.dir);
        a.hit = 0;
      } else if (s?.dir) a.dir = s.dir;
      if (s?.findBuff?.('enemy_cbsisy_t')) {
        // The Crossroads branch: no hit is added; with a rail that way it is pushed at once with the start buff.
        a.hit = 0;
        if (a.dir && move(b, e, a, a.dir))
          b.addBuff(e, { key: START, duration: p.startDuration, refresh: 'replace', flags: { invulnerable: true }, mods: { movePct: p.startMove } });
        return;
      }
      if (!e.moving) a.hit += 1;
    },
    death(c, b, e, a) {
      unpark(b, a);
      b.stageGravity?.fall.delete(a.fall);
    },
  };
}
