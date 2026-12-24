// SPDX-License-Identifier: GPL-3.0-or-later
// How the client shows its enemies, from the `kits` of the shot effect table (tools/arkpedia/enemy_kits.py describes them).
// A behaviour names an enemy's phase, its cast and its buffs as the client does (server/sim/content/
// arkpedia-enemy-presentation.js); these functions say which pose and which effects that means.
const NONE = Object.freeze({});
/** The kit of an enemy. A later form that has none of its own is shown as the first. */
export const kitOf = (table, id) => table?.kits?.units[id] ?? table?.kits?.units[id?.replace(/_\d$/, '')] ?? NONE;
/** The name of the prefab an enemy behaves as. */
export const prefabOf = unit => unit.def?.raw?.prefabKey ?? unit.defId;
/** The cast an enemy is in the middle of: what it is called, since when, and its row of the kit. */
export function castOf(kit, unit, time) {
  const cast = unit.mem?.enemyCast, row = cast && kit.casts?.[cast.name];
  return row && time < cast.at + cast.for + 1e-6 ? { ...cast, row } : null;
}
/**
 * The pose of an enemy, as BattleActor.setRegularVisual takes it, or null where its usual clips do. `lengthOf` gives the
 * length of a clip: a channel begins, loops, and ends so that its last clip is over with the cast.
 */
export function poseOf(kit, unit, time, lengthOf) {
  const phase = kit.poses?.[unit.mem?.enemyPhase], cast = castOf(kit, unit, time);
  const rest = phase && { ...(phase.Idle ? { idle: phase.Idle } : {}), ...(phase.Move ? { move: phase.Move } : {}), ...(phase.Attack ? { attack: phase.Attack } : {}), ...(phase.Die ? { die: phase.Die } : {}) };
  if (!cast) return rest?.idle ? { ...rest, clip: rest.idle, loop: true, speed: 1 } : null;
  const { row, name, at, speed = 1 } = cast, rate = slot => (row.rate?.[slot] ?? 1) * speed, idle = rest?.idle ?? 'Idle';
  const once = (slot, then) => ({ ...rest, clip: row[slot], loop: false, idle: then, speed: rate(slot), playId: `${name}:${slot}:${at}` });
  if (row.clip) return once('clip', idle);
  if (row.end && time >= at + cast.for - lengthOf(row.end) / rate('end')) return once('end', idle);
  if (row.begin && time < at + lengthOf(row.begin) / rate('begin')) return once('begin', row.loop ?? idle);
  return row.loop ? { ...rest, clip: row.loop, move: row.loop, loop: true, speed: rate('loop'), playId: `${name}:loop:${at}` } : null;
}
/** The client's name of a buff: ours may tell several apart by who gave them. */
const plain = key => key.replace(/:\d+$/, '');
/** What a buff shows: `show` for as long as it lasts, `start`, `trigger` and `end` once, and the effects it `stops`. */
export const buffShow = (table, key) => table?.kits?.buffs[key] ?? table?.kits?.buffs[plain(key)] ?? null;
/** The buffs of a unit that show something, by key. What one of ours gives is never an enemy's, whatever it is called. */
export const shownBuffs = (table, unit) => new Map((unit.buffs ?? []).filter(buff => buff.source?.side !== 'ally').map(({ key }) => [key, buffShow(table, key)]).filter(([, shows]) => shows));
/** The effects a unit shows right now: those of its phase, its cast and its buffs. */
export function shownEffects(table, unit, time) {
  const shown = new Set(), kit = unit.side === 'enemy' ? kitOf(table, prefabOf(unit)) : NONE;
  for (const name of kit.wears?.[unit.mem?.enemyPhase] ?? []) shown.add(name);
  for (const name of castOf(kit, unit, time)?.row.wears ?? []) shown.add(name);
  for (const { show } of shownBuffs(table, unit).values()) if (show) shown.add(show);
  return shown;
}
/** The projectile that an ability of an enemy sends out. */
export const kitShot = (table, unit, ability) => table?.projectiles?.[kitOf(table, prefabOf(unit)).shots?.[ability]] ?? null;
/** Every effect an enemy may show, so that they are here in time. */
export function kitEffects(table, id) {
  const kit = kitOf(table, id), buffs = (kit.buffs ?? []).map(name => table.kits.buffs[name]), shots = Object.values(kit.shots ?? {}).map(key => table.projectiles[key]).filter(Boolean);
  return [...new Set([kit.birth, kit.death, ...kit.reborn ?? [], ...Object.values(kit.wears ?? {}).flat(),
    ...Object.values(kit.casts ?? {}).flatMap(cast => [...cast.wears ?? [], ...cast.hit ?? [], ...cast.main ?? [], ...(cast.start ?? []).flatMap(entry => entry.n)]),
    ...buffs.flatMap(({ show, start = [], trigger = [], end = [] }) => [show, ...start, ...trigger, ...end]),
    ...shots.flatMap(shot => [shot.fly, ...shot.hit ?? [], ...shot.spent ?? []])].filter(Boolean))];
}
