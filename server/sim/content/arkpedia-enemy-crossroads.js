// SPDX-License-Identifier: GPL-3.0-or-later
// 'Crossroads' Production Model and Prototype (enemy_1331_cbsisy[_2]). Every number arrives in `p` from the reviewed
// contract (shared/arkpedia/enemy-crossroads-features.js).
import { canTargetAlly } from '../targeting.js';
import { ALLY_COLLIDER_RADIUS } from '../constants.js';
import { segmentCircleEntry } from '../projectile-collision.js';
import { moveDirection } from './arkpedia-stage-gravity.js';

const pos = v => Number.isFinite(v) && v > 0;
const DIRS = [[1, 0], [-1, 0], [0, 1], [0, -1]];
// [dx, dy] in map axes (x = column, y = row; row 0 at the bottom) to a facing.
const DIR_NAME = { '1,0': 'RIGHT', '-1,0': 'LEFT', '0,1': 'UP', '0,-1': 'DOWN' };
/** A circle (the Debris's 0.4 body) against an axis-aligned box given by its centre and half sizes. */
const overlap = (t, R, bx, by, hx, hy) => {
  const dx = Math.max(Math.abs(t.x - bx) - hx, 0), dy = Math.max(Math.abs(t.y - by) - hy, 0);
  return dx * dx + dy * dy <= R * R + 1e-9;
};
const debris = b => b.enemies.filter(t => t.alive && !t.removed && t.mem.ristarApi);

export function crossroads(p) {
  const { close, laser, loops } = p ?? {};
  if (!pos(p?.interval) || !pos(p.maxWait) || !pos(close?.radius) || !(close.scale >= 0) || !pos(laser?.speed) || !pos(laser.life)
    || !pos(laser.radius) || !(laser.scale >= 0) || !['Move', 'Idle'].every(k => pos(loops?.[k]?.dur) && loops[k].events?.length))
    throw Error('Invalid Crossroads parameters');
  const reach = laser.speed * laser.life, R = p.ristar;
  if (R && (!pos(R.body) || !pos(R.closeInterval) || !pos(R.laserRadius) || !(R.closeScale >= 0) || !(R.laserScale >= 0)
    || !(R.slow < 0) || !pos(R.slowHalf) || !R.cross?.length || !R.slowBoxes?.length)) throw Error('Invalid Crossroads Debris parameters');
  const inCross = (e, t) => R.cross.some(([hx, hy]) => overlap(t, R.body, e.x, e.y, hx, hy));
  const inSlow = (e, t) => R.slowBoxes.some(([ox, oy]) => overlap(t, R.body, e.x + ox, e.y + oy, R.slowHalf, R.slowHalf));
  // CloseAttackForRistar: one Debris inside the cross (the selector ignores its hit range), Arts, ATK x closeScale.
  const closeRistar = (b, e) => {
    const t = debris(b).filter(t => inCross(e, t)).sort((x, y) => Math.hypot(x.x - e.x, x.y - e.y) - Math.hypot(y.x - e.x, y.y - e.y))[0];
    if (t) b.dealDamage(e, t, { amount: e.s.atk * R.closeScale, type: 'arts', isAttack: true, applyWay: 'melee', tags: ['crossroadsRistarClose'] });
  };
  const fire = (b, e) => {
    const attackId = ++b._attackSeq, atk = e.s.atk;
    // CloseAttack: every ground operator inside the 0.7 collider.
    const near = new Set(b.alliesInRadius(e.x, e.y, close.radius + ALLY_COLLIDER_RADIUS)
      .filter(u => u.alive && !u.isFlying && canTargetAlly(e, u, true)));
    for (const u of near) b.dealDamage(e, u, { amount: atk * close.scale, type: 'arts', isAttack: true, applyWay: 'ranged',
      attackId, tags: ['crossroadsClose'] });
    // Four lasers from the body: each stops at its first unit (ground or aerial). A unit the close attack already hit
    // takes nothing more (the handbook's 0-0.7: 100%, >0.7-1.2: 50%).
    for (const [dx, dy] of DIRS) {
      const to = { x: e.x + dx * reach, y: e.y + dy * reach };
      const hit = b.allies(null, { includeTargetableDevices: true })
        .filter(u => u.alive && canTargetAlly(e, u, true))
        .map(u => ({ u, t: segmentCircleEntry(e, to, u, laser.radius + ALLY_COLLIDER_RADIUS) }))
        .filter(x => x.t != null).sort((x, y) => x.t - y.t || x.u.deploySeq - y.u.deploySeq)[0];
      b.fx('crossroadsLaser', { x: e.x, y: e.y, dx, dy, r: reach, id: e.id });
      if (!hit || near.has(hit.u)) continue;
      const u = hit.u;
      b.after(hit.t * laser.life, () => {
        if (u.alive) b.dealDamage(e, u, { amount: atk * laser.scale, type: 'arts', isAttack: true, applyWay: 'ranged',
          attackId, tags: ['crossroadsLaser'] });
      });
    }
    // FourDirAttackForRistar: projectile_enemy_cbsisy_2 on the same cast hits only a Debris; it is pushed along the flight.
    if (R) for (const [dx, dy] of DIRS) {
      const to = { x: e.x + dx * reach, y: e.y + dy * reach };
      const hit = debris(b).map(t => ({ t, at: segmentCircleEntry(e, to, t, R.laserRadius + R.body) }))
        .filter(x => x.at != null).sort((x, y) => x.at - y.at)[0];
      if (!hit) continue;
      const flight = 'ristarDir:' + DIR_NAME[dx + ',' + dy];
      b.after(hit.at * laser.life, () => {
        if (hit.t.alive) b.dealDamage(e, hit.t, { amount: atk * R.laserScale, type: 'arts', isAttack: true, applyWay: 'ranged',
          tags: ['crossroadsRistarLaser', flight] });
      });
    }
  };
  return {
    spawn(b, e, a) {
      if (!R) for (const t of b.grid.tiles ?? []) if (String(t?.key ?? '').startsWith('tile_ristar'))
        throw Error('Crossroads debris pushing (tile_ristar_road) is not reviewed');
      e.profile.noAttack = true; // an empty Combat: no ordinary attack
      b.addBuff(e, { key: 'enemy_cbsisy_t', persist: true, flags: { noDisplace: true } });
      a.left = 0; a.pending = null; a.clip = null; a.t = 0; a.leftR = 0; a.pendingR = false;
    },
    tick(b, e, a, dt) {
      if (!e.alive) return;
      const clip = e.moving ? 'Move' : 'Idle', loop = loops[clip];
      if (clip !== a.clip) { a.clip = clip; a.t = 0; }
      const from = a.t; a.t += dt;
      // The next OnAttack event of the looping clip releases a waiting cast.
      const crossed = loop.events.some(ev => {
        const k = Math.ceil((from - ev) / loop.dur - 1e-9);
        return ev + k * loop.dur > from + 1e-9 && ev + k * loop.dur <= a.t + 1e-9;
      });
      if (R) {
        // AntiRistar and RistarSpeedDown auras (every 0.01 s; here once a step).
        for (const t of debris(b)) {
          const api = t.mem.ristarApi;
          if (inSlow(e, t)) { api.hold(); api.speedDown(R.slow); }
          if (inCross(e, t)) { api.hold(); api.auraPush(moveDirection(e, t)); }
        }
        // AttackTriggerForRistar: every 0.1 s, CloseAttackForRistar on the next OnAttack event (preDelay 0: no cap).
        a.leftR -= dt;
        if (a.leftR <= 1e-9) { a.leftR += R.closeInterval; a.pendingR = true; }
        if (a.pendingR && crossed) { a.pendingR = false; closeRistar(b, e); }
      }
      a.left -= dt;
      if (a.left <= 1e-9) { a.left += p.interval; if (!a.pending) a.pending = { waited: 0 }; }
      if (!a.pending) return;
      a.pending.waited += dt;
      // preDelay caps the wait.
      if (crossed || a.pending.waited + 1e-9 >= p.maxWait) { a.pending = null; fire(b, e); }
    },
  };
}
