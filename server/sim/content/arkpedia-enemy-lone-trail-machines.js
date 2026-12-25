// SPDX-License-Identifier: GPL-3.0-or-later
// Lone Trail machines that react to their own Movement Speed: 'Arc Commando' (enemy_1327_cbrokt[_2]) and 'Offender'
// (enemy_1330_cbrush[_2]). Every number arrives in `p` from the reviewed contract (shared/arkpedia/enemy-lone-trail-features.js).
import { ordinaryEnemyAttackSequence, validateEnemyAttackAnimation } from './arkpedia-enemy-attack-sequence.js';
import { projectileSingleAttack } from './arkpedia-enemy-projectiles.js';
import { enemyAttackClocks } from './arkpedia-enemy-attack-clock.js';
import { ALLY_COLLIDER_RADIUS } from '../constants.js';

const f32 = Math.fround;
const pos = v => Number.isFinite(v) && v > 0;
/** IfEnemyIsMovingBySelf: walking its own way, not pulled (attract) or shifted. */
export const movingBySelf = e => !!e.moving && !e.s.flags.attract && !e.mem.regularShift;
const CAST = 'ab:arcCommandoTakeoff', TAKEOFF = 'enemy_cbrokt_s[takeoff]', FLY = 'enemy_cbrokt_s[fly]', CRASH = 'enemy_cbrokt_crash';

export function arcCommando(p) {
  if (!pos(p?.check?.interval) || !pos(p.check.add) || !pos(p.check.max) || !Number.isFinite(p.flySpeed) || !pos(p.takeoff?.dur)
    || !Number.isFinite(p.takeoff.movePct) || !pos(p.takeoff.stun) || !pos(p.range?.ground) || !pos(p.range.fly) || !pos(p.shot?.speed)
    || !pos(p.shot.lifetime)) throw Error('Invalid Arc Commando parameters');
  validateEnemyAttackAnimation(p.attack?.ground); validateEnemyAttackAnimation(p.attack?.fly);
  const shot = projectileSingleAttack({ speed: p.shot.speed, lifetime: p.shot.lifetime, type: 'phys' });
  const sequence = ordinaryEnemyAttackSequence((_b, _e, a) => a.fly ? p.attack.fly : p.attack.ground,
    (b, e, target, cast) => shot.attack({ targets: [target], attackId: cast.attackId }, b, e));
  const range = (e, a) => { e.base.rangeRadius = a.groundRange * (a.fly ? p.range.fly / p.range.ground : 1); e.markDirty?.(); };
  const endCast = (b, e, a) => {
    a.takeoff = null; e.profile.noAttack = false; e.mem.regularFormVisual = null; e.skillAnimUntil = b.time; b.removeBuff(e, CAST);
  };
  // ON_SPELL_END: mode 1 (Fly, +move_speed MULTIPLIER); Fly's Ability0: released from its blocker, Low-Altitude Hovering.
  const takeOff = (b, e, a) => {
    endCast(b, e, a);
    a.fly = true; a.flights += 1;
    b.addBuff(e, { key: TAKEOFF, persist: true, visible: true, mods: { movePct: p.takeoff.movePct } });
    b.addBuff(e, { key: FLY, persist: true, flags: { float: true } });
    b._unblock?.(e);
    range(e, a);
  };
  // A control effect disables both durable mode buffs: [fly] stuns 0.5 s and ends (WALK), the switch ends (mode 0).
  const crash = (b, e, a) => {
    a.fly = false; a.crashed = true;
    sequence.cancel(b, e, a);
    b.removeBuff(e, TAKEOFF); b.removeBuff(e, FLY);
    range(e, a);
    b.applyStatus(e, 'stun', { duration: p.takeoff.stun, key: CRASH });
  };
  const disabled = e => e.s.flags.stun || e.s.flags.silence || e.s.flags.levitate;
  return {
    ...sequence,
    spawn(b, e, a) {
      shot.spawn(b, e); sequence.spawn(b, e, a);
      // enemy_cbrokt_t: the raw MOVE_SPEED at start.
      Object.assign(a, { origin: e.base.moveSpeed, count: 0, t: 0, armed: true, takeoff: null, fly: false, crashed: false, flights: 0,
        groundRange: e.base.rangeRadius });
    },
    tick(b, e, a, dt) {
      if (!e.alive) return;
      if (a.fly && disabled(e)) crash(b, e, a);
      if (a.takeoff) {
        // The cast is interrupted by any control effect; the passive has already ended.
        if (!e.canAct || e.s.flags.silence) { endCast(b, e, a); return; }
        a.takeoff.elapsed += dt * e.s.slowDownRate;
        if (a.takeoff.elapsed + 1e-9 >= a.takeoff.dur) takeOff(b, e, a);
        return;
      }
      sequence.tick(b, e, a, dt);
      if (!a.armed) return;
      // enemy_cbrokt_s, every 0.2 s from 0.2 s.
      a.t += dt;
      while (a.armed && a.t + 1e-9 >= p.check.interval) {
        a.t -= p.check.interval;
        const cur = e.s.moveSpeed;
        if (!(a.origin < cur || p.flySpeed < cur)) continue;   // not sped up: the count stays
        if (!movingBySelf(e)) { a.count = 0; continue; }
        a.count = f32(a.count + p.check.add);
        if (a.count >= p.check.max && !e.s.flags.silence && e.canAct) {
          // TakeOff interrupts the current ability; its Takeoff clip plays (FROM_ATTACK_SPEED, at most 1x).
          a.armed = false; sequence.cancel(b, e, a);
          const dur = p.takeoff.dur * Math.min(1, Math.max(e.s.interval / p.takeoff.dur, .1));
          a.takeoff = { elapsed: 0, dur };
          e.profile.noAttack = true; b.addBuff(e, { key: CAST, persist: true, flags: { noMove: true } });
          e.mem.regularFormVisual = { clip: 'Takeoff', loop: false, speed: e.s.slowDownRate, playId: 'arcCommandoTakeoff' };
          e.skillAnimUntil = b.time + dur;
        }
      }
    },
  };
}

export function offenderRush(p) {
  if (!pos(p?.rush?.radius) || !(p.rush.scale >= 0) || !(p.rush.speedScale >= 0) || !pos(p.combat?.interval) || !(p.combat.scale >= 0)
    || !(p.combat.speedScale >= 0) || !pos(p.attack?.dur) || !pos(p.attack.hit)) throw Error('Invalid Offender parameters');
  // The two Physical packets: rush_damage x ATK, and DamageViaAttr = its own MOVE_SPEED x atk_scale.
  const packets = (b, e, u, s, tag) => {
    b.dealDamage(e, u, { amount: e.s.atk * s.scale, type: 'phys', isAttack: false, applyWay: 'none', tags: [tag] });
    if (u.alive) b.dealDamage(e, u, { amount: e.s.moveSpeed * s.speedScale, type: 'phys', isAttack: false, applyWay: 'melee', noSp: true,
      tags: [tag, 'offenderSpeed'] });
  };
  return {
    spawn(b, e, a) {
      if (!(b.nativeCombat && b.enemyAttackClocksInstalled && enemyAttackClocks(e.def, e.defId))) e.def = { ...e.def, attackAnim: { dur: p.attack.dur, hit: p.attack.hit } };
      Object.assign(a, { inside: new Set(), trigger: false, ct: 0, rushes: 0, bonuses: 0 });
    },
    tick(b, e, a, dt) {
      if (!e.alive) return;
      // Rush: any operator (target motion 3: ground and air) entering the 0.3 circle gets the buff; its start strikes while the Offender moves by itself
      // and the operator stands on low ground. Leaving removes it, so a new entry strikes again.
      const now = new Set(b.alliesInRadius(e.x, e.y, p.rush.radius + ALLY_COLLIDER_RADIUS)
        .filter(u => u.alive && u.deployed !== false && !u.hidden));
      for (const u of now) {
        if (a.inside.has(u)) continue;
        if (movingBySelf(e) && b.grid.tile(u.tileR, u.tileC)?.height === 'LOW') { a.rushes += 1; packets(b, e, u, p.rush, 'offenderRush'); }
        if (!e.alive) return;
      }
      a.inside = now;
      // Combat [a] then [b], every 0.2 s: a Stun clears the [trigger]; free of its blocker, it is set.
      a.ct += dt;
      while (a.ct + 1e-9 >= p.combat.interval) {
        a.ct -= p.combat.interval;
        if (e.s.flags.stun) a.trigger = false;
        if (!e.blockedBy && !a.trigger) a.trigger = true;
      }
    },
    // Each Combat hit consumes the [trigger] for the same two packets.
    dealt(c, b, e, a) {
      if (!a.trigger || !c.target?.alive || c.target.side === e.side) return;
      a.trigger = false; a.bonuses += 1;
      packets(b, e, c.target, p.combat, 'offenderCombat');
    },
  };
}
