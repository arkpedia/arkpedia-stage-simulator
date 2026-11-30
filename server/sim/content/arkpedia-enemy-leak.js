// SPDX-License-Identifier: GPL-3.0-or-later
// Chapter 17: what an enemy does when a Leak Source affects it (kinds leakHeal, leakArtsShot). Reviewed in
// shared/arkpedia/enemy-leak-features.js.
//
// `affectedByLeakSource(b, unit)` is the one entry: the Leak Source's ray calls it for a non-character unit it hits.
// No Leak Source is built yet, so in the stages that pass today nothing calls it (stage-mainline17.js).
const live = u => !!u && u.alive && u.deployed !== false;

/** Run the unit's "affected by a Leak Source" ability, if it has one. Returns how many abilities reacted. */
export function affectedByLeakSource(b, unit) {
  if (!live(unit)) return 0;
  let n = 0;
  for (const a of unit.mem?.ab?.list ?? []) if (typeof a.leak === 'function') { a.leak(b, unit, a); n += 1; }
  return n;
}

// enemy_muinf_t: HealViaMaxHpRatio on itself.
export function leakHeal(p) {
  if (!(p?.ratio > 0 && p.ratio <= 1)) throw Error('Invalid Leak Source heal parameters');
  return {
    spawn(b, e, a) { a.leaks = 0; },
    leak(b, e, a) { a.leaks += 1; b.heal(e, e, e.s.maxHp * p.ratio, { tags: ['leakSource:heal'] }); },
  };
}

// enemy_mubow_t / enemy_mubow_switch_back: the next attack deals Arts damage; at that attack it is itself again and the
// attack's cooldown starts over.
export function leakArtsShot() {
  return {
    spawn(b, e, a) { a.leaks = 0; a.arts = false; a.artsShots = 0; },
    leak(b, e, a) { a.leaks += 1; a.arts = true; e.profile.dmgType = 'arts'; },
    attack(c, b, e, a) {
      if (!a.arts) return;
      a.arts = false; a.artsShots += 1;
      delete e.profile.dmgType;
      e.atkCd = e.s.interval;
    },
  };
}
