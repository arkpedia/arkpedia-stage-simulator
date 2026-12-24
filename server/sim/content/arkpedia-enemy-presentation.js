// SPDX-License-Identifier: GPL-3.0-or-later
// What a behaviour tells the picture, by the names the client's prefab uses: the phase an enemy is in, the ability it
// casts and what happens to it at once. The poses and effects follow from the client's own table
// (shared/arkpedia/enemy-kits.js), so a behaviour names no clip and no effect. Buffs under their client name show theirs
// by themselves. Nothing here reaches the fight.

/** The enemy enters a phase of its prefab (`Modes/<name>`), which has poses and effects of its own. */
export const inPhase = (e, name) => { e.mem.enemyPhase = name; };
/** The enemy begins to cast an ability of its prefab, for `duration` seconds; it strikes `release` seconds in, and is aimed at `target`. */
export const beginCast = (b, e, name, duration, release = 0, target = null) => { e.mem.enemyCast = { name, at: b.time, for: duration, hit: release, target: target?.id ?? null, speed: 1 }; };
/**
 * A slow-down stretches the cast: it runs at `rate` now, with `left` seconds of it and `wait` seconds up to its strike still
 * to come at full speed. `wait` is null once it has struck.
 */
export const paceCast = (b, e, rate, left, wait = null) => {
  const cast = e.mem.enemyCast; if (!cast) return;
  const past = b.time - cast.at, slow = Math.max(.001, rate);
  cast.speed = slow; cast.for = past + Math.max(0, left) / slow;
  if (wait !== null) cast.hit = past + Math.max(0, wait) / slow;
};
/** It falls and rises again as another phase, by an ability of its prefab. What the new phase wears shows once it stands. */
export const riseAs = (b, e, phase, name, duration) => { inPhase(e, phase); beginCast(b, e, name, duration); e.mem.enemyCast.rises = true; moment(b, e, 'Reborn'); };
/** The cast is over, or was broken off. */
export const endCast = e => { e.mem.enemyCast = null; };
const note = (e, what) => { e.mem.enemyMoments = [...(e.mem.enemyMoments ?? []).slice(-15), { ...what, nth: (e.mem.enemyMoments?.at(-1)?.nth ?? 0) + 1 }]; };
/** A buff that is over as soon as it starts, or `Reborn`: what it shows is shown once. */
export const moment = (b, e, name) => note(e, { name, at: b.time });
/** A projectile that the behaviour moves itself (`e.mem.enemyShots`: [{ id, shot, x, y }]) strikes. `shot` is the ability that sent it. */
export const shotStrikes = (b, e, { id, shot }, x, y) => note(e, { id, shot, x, y, at: b.time });
/** A buff that ends effects of its holder for good as it starts: remembered, so that whoever looks later does not see them again. */
export const effectStops = (e, name) => { e.mem.enemyStops = [...e.mem.enemyStops ?? [], name]; };
export { OWN_SHOT } from '../../../shared/arkpedia/enemy-kits.js';
