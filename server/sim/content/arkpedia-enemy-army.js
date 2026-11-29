// SPDX-License-Identifier: GPL-3.0-or-later
// Chapter 16's army soldiers. Every number arrives in `p` from the reviewed contract
// (shared/arkpedia/enemy-army-features.js).
//
// Kind minerEngage (Army Infiltrator, Phantom, Shieldguards):
// - Every `engage.interval` s, while it engages fewer than `engage.count` Miner Guerrillas, the nearest free ground one
//   within `engage.radius` is engaged: both it and the soldier stand (UNMOVABLE) until the Miner Guerrilla is further
//   than `engage.radius + engage.add`, or either is gone.
// - `neutralOnly`: its ordinary attack takes only ground units carrying the neutral mark.
// - `reach` (a melee soldier): blocked, it strikes the operator blocking it; not blocked, it strikes one marked neutral
//   ground unit within `reach`.
// A circle catches a Miner Guerrilla when it touches its collider (MINER_BODY).
//
// Kind orderedProtection (Shieldguards): while it holds the commander's order, Physical and Arts damage it takes is
// reduced by `reduction`.
//
// Kind interferedShot (Crossbowmen): every `interval` s it looks for a player-side unit (operators and placed devices
// alike) or a Miner Guerrilla inside a circle of `radius` (`orderedRadius` under the commander's order). With one
// there it has no ranged attack. Its bolt deals ATK x `shotScale`; blocked, it strikes its blocker at its ATK.
//
// The commander's order is the buff ARMY_ORDER_BUFF. Nothing gives it yet (the Army Frontline Commander is not built).
import { MINER_BODY } from './arkpedia-enemy-miner-guerrilla.js';
import { ALLY_COLLIDER_RADIUS } from '../constants.js';

export const ARMY_ORDER_BUFF = 'ab:armyOrder';
const ordered = e => !!e.findBuff(ARMY_ORDER_BUFF);

const HELD = 'ab:minerEngaged', SELF = 'ab:minerEngaging';
const live = u => u?.alive && u.deployed !== false && !u.hidden;
const dist = (a, u) => Math.hypot(u.x - a.x, u.y - a.y);

export function minerEngage(p) {
  const g = p?.engage;
  if (!(typeof p?.mark === 'string' && g?.interval > 0 && g.radius > 0 && g.add >= 0 && Number.isSafeInteger(g.count) && g.count >= 1)
    || !p.neutralOnly && !(p.reach > 0))
    throw Error('Invalid Miner Guerrilla engagement parameters');
  const marked = u => u.side === 'neutral' && !u.isFlying && !!u.findBuff?.(p.mark);
  // A melee soldier is an ordinary melee enemy while blocked; otherwise its attack circle takes marked neutral units.
  const stance = e => { e.profile.melee = !!e.blockedBy; };
  const release = (b, e, a, m) => {
    a.held.delete(m);
    if (m.mem.minerEngagedBy === e) { m.mem.minerEngagedBy = null; if (m.alive) b.removeBuff(m, HELD); }
  };
  const sync = (b, e, a) => {
    if (a.held.size && e.alive) { if (!e.findBuff(SELF)) b.addBuff(e, { key: SELF, persist: true, flags: { noMove: true } }); }
    else if (e.findBuff(SELF)) b.removeBuff(e, SELF);
  };
  return {
    spawn(b, e, a) {
      Object.assign(a, { t: 0, held: new Set(), engaged: 0 });
      e.profile.strikeInReach = true; // neither attack of these soldiers has a projectile
      // Its record names no attack type; the prefab's Attack is a Physical strike on a marked neutral ground unit.
      if (p.neutralOnly) { e.profile.noAttack = false; e.profile.dmgType = 'phys'; e.profile.canTarget = marked; }
      else { e.base.rangeRadius = p.reach; stance(e); e.profile.canTarget = u => e.blockedBy ? u === e.blockedBy : marked(u); }
    },
    ...(p.neutralOnly ? {} : { blocked(c, b, e) { stance(e); return false; }, unblocked(c, b, e) { stance(e); return false; } }),
    tick(b, e, a, dt) {
      if (!e.alive) { for (const m of [...a.held]) release(b, e, a, m); return; }
      if (!p.neutralOnly) stance(e);
      a.t += dt;
      if (a.t + 1e-9 < g.interval) return;
      a.t -= g.interval;
      // block_mcreep[to_mcreep]: the hold ends once the Miner Guerrilla is out of the widened circle.
      for (const m of [...a.held]) if (!live(m) || dist(e, m) > g.radius + g.add + MINER_BODY + 1e-9) release(b, e, a, m);
      if (a.held.size < g.count && live(e)) {
        const m = b.neutralUnits.filter(u => live(u) && u.mem.minerGuerrilla && !u.isFlying && !u.mem.minerEngagedBy
          && dist(e, u) <= g.radius + MINER_BODY + 1e-9).sort((x, y) => dist(e, x) - dist(e, y) || String(x.id).localeCompare(String(y.id)))[0];
        if (m) {
          a.held.add(m); a.engaged += 1; m.mem.minerEngagedBy = e;
          b.addBuff(m, { key: HELD, persist: true, flags: { noMove: true } });
        }
      }
      sync(b, e, a);
    },
    killed(c, b, e, a) { for (const m of [...a.held]) release(b, e, a, m); return false; },
  };
}

const PROTECTED = 'ab:orderedProtection';
export function orderedProtection(p) {
  if (!(typeof p?.order === 'string' && p.reduction > 0 && p.reduction < 1)) throw Error('Invalid ordered protection parameters');
  return {
    tick(b, e) {
      const has = !!e.findBuff(PROTECTED);
      if (ordered(e) && e.alive) { if (!has) b.applyStatus(e, 'sanctuary', { key: PROTECTED, source: e, value: p.reduction }); }
      else if (has) b.removeBuff(e, PROTECTED);
    },
  };
}

export function interferedShot(p) {
  if (!(typeof p?.order === 'string' && p.interval > 0 && p.orderedRadius > 0 && p.radius >= p.orderedRadius && p.shotScale > 0))
    throw Error('Invalid interfered shot parameters');
  const near = (b, e, r) => b.alliesInRadius(e.x, e.y, r + ALLY_COLLIDER_RADIUS, null, { includeDevices: true }).length > 0
    || b.neutralUnits.some(u => live(u) && u.mem.minerGuerrilla && dist(e, u) <= r + MINER_BODY + 1e-9);
  // Blocked, it is an ordinary melee enemy at its ATK; otherwise it shoots, when nothing interferes.
  const stance = e => { e.profile.melee = !!e.blockedBy; e.profile.atkScale = e.blockedBy ? 1 : p.shotScale; };
  return {
    spawn(b, e, a) {
      Object.assign(a, { t: 0, able: false });
      stance(e); e.profile.canTarget = u => e.blockedBy ? u === e.blockedBy : a.able;
    },
    blocked(c, b, e) { stance(e); return false; },
    unblocked(c, b, e) { stance(e); return false; },
    tick(b, e, a, dt) {
      if (!e.alive) return;
      stance(e);
      a.t += dt;
      if (a.t + 1e-9 < p.interval) return;
      a.t -= p.interval;
      a.able = !near(b, e, ordered(e) ? p.orderedRadius : p.radius);
    },
  };
}
