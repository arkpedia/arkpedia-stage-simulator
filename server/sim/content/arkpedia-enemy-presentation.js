// SPDX-License-Identifier: GPL-3.0-or-later
// What a behaviour tells the picture, by the names the client's prefab uses: the phase an enemy is in, the ability it
// casts and what happens to it at once. The poses and effects follow from the client's own table
// (shared/arkpedia/enemy-kits.js), so a behaviour names no clip and no effect. Buffs under their client name show theirs
// by themselves. Nothing here reaches the fight.

/** The enemy enters a phase of its prefab (`Modes/<name>`), which has poses and effects of its own. */
export const inPhase = (e, name) => { e.mem.enemyPhase = name; };
/** The enemy begins to cast an ability of its prefab, for `duration` seconds; it strikes `release` seconds in, and is aimed at `target`. */
export const beginCast = (b, e, name, duration, release = 0, target = null) => { e.mem.enemyCast = { name, at: b.time, for: duration, hit: release, target: target?.id ?? null, speed: 1 }; };
/** The cast is over, or was broken off. */
export const endCast = e => { e.mem.enemyCast = null; };
const note = (e, what) => { e.mem.enemyMoments = [...(e.mem.enemyMoments ?? []).slice(-15), { ...what, nth: (e.mem.enemyMoments?.at(-1)?.nth ?? 0) + 1 }]; };
/** A buff that is over as soon as it starts, or `Reborn`: what it shows is shown once. */
export const moment = (b, e, name) => note(e, { name, at: b.time });
/** A projectile that the behaviour moves itself (`e.mem.enemyShots`: [{ id, shot, x, y }]) strikes. `shot` is the ability that sent it. */
export const shotStrikes = (b, e, shot, x, y) => note(e, { shot, x, y, at: b.time });
