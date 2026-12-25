// SPDX-License-Identifier: GPL-3.0-or-later
// Enemies that turn into something else, read from their prefabs and buff templates (docs/ENEMY-TRANSFORMS-REVIEW.md):
// - decodeBasis: 'Decode Basis' α and β (enemy_10081_mpplai, _2)
// - stoneRevive: the Tombkeeper Grotesques (enemy_1172_dugago, _2)
import { rebirthCleanse, rebirthCooldowns, setForm } from './arkpedia-enemy-forms.js';
import { beginCast, endCast, inPhase, paceCast } from './arkpedia-enemy-presentation.js';
import { sourceAbilityDelta } from './arkpedia-slow-down.js';

const onGround = u => !u.isFlying, isPillar = u => !!u?.tags?.has?.('dupilr');
/** A cast on the clock of its prefab, which a slow-down stretches. True once it is over. */
const running = (b, e, cast, dt) => {
  cast.left -= sourceAbilityDelta(e, dt, true);
  if (cast.left <= 1e-9) return true;
  paceCast(b, e, e.s.slowDownRate, cast.left);
  return false;
};

/** What each form is called in the prefab, and the skill that leads to it. */
const FORMS = Object.freeze({ fuchou: { skill: 'ChangeToB', phase: 'ModeB' }, youling: { skill: 'ChangeToC', phase: 'MoveC' }, shushi: { skill: 'ChangeToD', phase: 'ModeD' } });
const ORIGIN = 'enemy_mpplai_passive_p0', CHANGING = 'enemy_mpplai_passive_p0[inv]', ANGER = 'enemy_mpplai_modeb[anger]';
const ORIGIN_IMMUNE = Object.freeze(['stun', 'sleep', 'cold', 'freeze', 'levitate', 'fear']);

/**
 * It takes no damage and does not attack until it has counted enough Physical hits, enough Arts hits, or is blocked. Then it
 * changes for `change` seconds, invincible, and is another enemy: what `forms` holds is added to its own stats.
 */
export function decodeBasis(p) {
  const { forms, hits, change, anger, targets } = p ?? {};
  // The Blood Amber has the same talent key, and only stands there.
  if (!forms) return { spawn(b, e) { e.profile.noAttack = true; } };
  if (!(hits?.phys > 0 && hits.arts > 0 && change > 0 && anger?.ratio > 0 && anger.atk > 0 && targets > 0) || Object.keys(FORMS).some(form => !forms[form])) throw Error('Invalid Decode Basis parameters');
  const start = (b, e, a, form) => {
    if (a.form || !e.alive || e.hidden) return;
    a.form = form; a.change = { left: change };
    b.addBuff(e, { key: CHANGING, persist: true, flags: { invulnerable: true, noMove: true } });
    beginCast(b, e, FORMS[form].skill, change); paceCast(b, e, e.s.slowDownRate, change);
  };
  const finish = (b, e, a) => {
    const own = forms[a.form];
    a.change = null; endCast(e); inPhase(e, FORMS[a.form].phase); e.mem.ab.immune = null;
    b.removeBuff(e, ORIGIN); b.removeBuff(e, CHANGING);
    b.addBuff(e, { key: `enemy_mpplai_${a.form}`, persist: true,
      mods: { hpFlat: own.hp, atkFlat: own.atk, defFlat: own.def, resFlat: own.res, moveFlat: own.move, batFlat: own.bat, massFlat: own.mass },
      flags: a.form === 'youling' ? { unblockable: true } : null });
    // The origin's buff ends with SetDisappear on and off again: whoever blocked it lets go.
    if (e.blockedBy) b._unblock(e);
    if (a.form === 'youling') return;
    // The Avenger strikes who blocks it; the caster sends its two projectiles at the ground units in its range, blocked or not.
    if (a.form === 'fuchou') Object.assign(e.profile, { noAttack: false, melee: true, dmgType: 'phys', maxTargets: 1 });
    else Object.assign(e.profile, { noAttack: false, melee: false, dmgType: 'arts', maxTargets: targets, canTarget: onGround });
    e.atkCd = 0;
  };
  return {
    spawn(b, e, a, ab) {
      a.form = null; a.change = null; a.phys = 0; a.arts = 0; a.angry = false;
      e.profile.noAttack = true; inPhase(e, 'Default');
      ab.immune = new Set(ORIGIN_IMMUNE);
      b.addBuff(e, { key: ORIGIN, persist: true, flags: { noDisplace: true } });
    },
    hitIn(c, b, e, a) {
      if (a.form && !a.change) return;
      c.dmg.cancel = true;
      if (a.form) return;
      if (c.dmg.type === 'phys' && ++a.phys >= hits.phys) start(b, e, a, 'fuchou');
      else if (c.dmg.type === 'arts' && ++a.arts >= hits.arts) start(b, e, a, 'shushi');
    },
    blocked(c, b, e, a) { start(b, e, a, 'youling'); },
    // A loss of HP that is no damage cannot take it away before it has changed.
    killed(c, b, e, a) { if (a.form && !a.change) return false; e.hp = Math.max(1, e.hp); return true; },
    tick(b, e, a, dt) {
      if (a.change) { if (running(b, e, a.change, dt)) finish(b, e, a); return; }
      if (a.form !== 'fuchou') return;
      const angry = e.hpRatio <= anger.ratio + 1e-9;
      if (angry === a.angry) return;
      a.angry = angry;
      if (angry) b.addBuff(e, { key: ANGER, persist: true, visible: true, mods: { atkPct: anger.atk } }); else b.removeBuff(e, ANGER);
    },
  };
}

const STONE = 'enemy_dugago_t[stone]', TO_FLY = 'dugago_t_ability[fly]', FLIGHT = 'unbalance_immune';
/**
 * On foot it strikes who blocks it. The first time it falls, unless a Tattered Pillar fells it, it stands at once as a statue with full HP, for `duration` seconds;
 * then it takes off within `rise` seconds and is an aerial enemy that shoots at ground units.
 */
export function stoneRevive({ def, res, duration, rise }) {
  if (!(def > 0 && res > 0 && duration > 0 && rise > 0)) throw Error('Invalid stone statue parameters');
  return {
    spawn(b, e, a) { a.state = null; a.rise = null; e.profile.melee = true; },
    killed(c, b, e, a, ab) {
      // A Tattered Pillar that falls on it ends it for good (enemy_dugago_t[attack_by_dupilr]: NoReborn).
      if (a.state || isPillar(c?.killer)) return false;
      a.state = 'stone'; inPhase(e, 'Stone');
      rebirthCleanse(b, e); rebirthCooldowns(e);
      e.profile.noAttack = true; e.attackControlEpoch = (e.attackControlEpoch ?? 0) + 1;
      e.hp = e.s.maxHp; ab.immune = new Set([...ab.immune ?? [], 'levitate']);
      setForm(b, e, 'stone', 'stone', { dur: duration });
      b.addBuff(e, { key: STONE, duration, persist: true, visible: true, mods: { defFlat: def, resFlat: res },
        flags: { noMove: true, unblockable: true, noDisplace: true },
        onExpire: () => {
          if (!e.alive) return;
          a.state = 'rise'; a.rise = { left: rise };
          b.addBuff(e, { key: TO_FLY, persist: true, flags: { noMove: true, noDisplace: true } });
          beginCast(b, e, 'Born2Fly', rise); paceCast(b, e, e.s.slowDownRate, rise);
        } });
      return true;
    },
    tick(b, e, a, dt) {
      if (!a.rise || !running(b, e, a.rise, dt)) return;
      // Its route stays that of a ground enemy (ChangeEnemyRouteMotionMode WALK); only its body is in the air.
      a.state = 'fly'; a.rise = null; endCast(e); inPhase(e, 'Fly'); e.flying = true;
      b.removeBuff(e, TO_FLY); if (e.blockedBy) b._unblock(e);
      // `float` is what targeting and blocking read as airborne.
      b.addBuff(e, { key: FLIGHT, persist: true, flags: { float: true, unblockable: true, noDisplace: true } });
      Object.assign(e.profile, { noAttack: false, melee: false, dmgType: 'arts', maxTargets: 1, canTarget: onGround });
      e.atkCd = 0;
      setForm(b, e, 'fly', 'revive', { kind: 'fly' });
    },
  };
}
