// SPDX-License-Identifier: GPL-3.0-or-later
// Generic normal-attack timing for regular operators (native combat only): no attack
// during the deployment (born) clip, and the hit released at the attack clip's event.
//
// The client casts the default attack ability, plays its animation scaled to the
// attack interval, and releases the hit at the clip's OnAttack event:
//   scale = max(0.1, interval / clipDuration), capped by the ability's
//   _maxAnimScale when that is >= 0 (AbstractAnimatedAbility.UpdatePlaybackSpeed).
// data/arkpedia-operator-attack-clocks.json keeps only abilities that wait for a
// single OnAttack event without pre-delay (tools/arkpedia/extract-operator-attack-clocks.py).
// Operators whose own kit already times its attack keep that kit, including controllers that
// release their hit through forceAttack / launchAttack (selfTimed). Skill attacks that
// replace the attack profile also keep their existing release, since they play
// other clips.
import table from '../../../data/arkpedia-operator-attack-clocks.json' with { type: 'json' };

export const OPERATOR_ATTACK_CLOCKS = table.clocks;

/** Release delay (s) of a normal attack for a clock at attack interval `interval`. */
export function attackReleaseDelay(clock, interval) {
  if (!clock || !(clock.duration > 0) || !(interval > 0)) return 0;
  let scale = Math.max(0.1, interval / clock.duration);
  if (clock.maxAnimScale >= 0) scale = Math.min(scale, clock.maxAnimScale);
  return clock.hit * scale;
}

/** Give `unit` its source attack release when nothing else timed it. */
export function installOperatorAttackClock(battle, unit, id) {
  if (!battle.nativeCombat || !unit.profile) return false;
  // Character BornState (0x1807e63f0): no attack until the deployment clip ends
  // (or the override timer); battle.isUnitInBornState follows that clip.
  const canAttack = unit.profile.canAttack;
  if (typeof battle.isUnitInBornState === 'function') unit.profile.canAttack = (b, u) =>
    !b.isUnitInBornState(u) && (typeof canAttack !== 'function' || canAttack(b, u));
  const clock = OPERATOR_ATTACK_CLOCKS[id];
  if (!clock || unit.profile.windup != null) return false;
  unit.profile.windup = (b, u) => {
    if (!b.nativeCombat || u.skill?.attackOverride?.() || selfTimed(u.profile)) return 0;
    return attackReleaseDelay(clock, u.s.interval);
  };
  return true;
}

/**
 * A reviewed controller that plays its own attack clip and releases the hit through forceAttack / launchAttack
 * (`noAttack` or an accepted launch) has already waited for its event: a second wind-up would defer the release past
 * the controller's acceptance window and drop the hit.
 */
function selfTimed(p) {
  return !!(p && (p.noAttack || p.requiresAcceptedLaunch || typeof p.launchAttack === 'function'
    || typeof p.launchAreaAttack === 'function'));
}
