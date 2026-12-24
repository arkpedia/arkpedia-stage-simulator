// SPDX-License-Identifier: GPL-3.0-or-later
// How the client shows its enemies, from the `kits` of the shot effect table (tools/arkpedia/enemy_kits.py describes them).
// A behaviour names an enemy's phase, its cast and its buffs as the client does (server/sim/content/
// arkpedia-enemy-presentation.js); these functions say which pose and which effects that means.
const NONE = Object.freeze({});
/** The tag of the damage of a projectile that a behaviour moves itself: the blow comes from it, not from whoever sent it. */
export const OWN_SHOT = 'own-shot';
/** The kit of an enemy. A later form that has none of its own is shown as the first. */
export const kitOf = (table, id) => table?.kits?.units[id] ?? table?.kits?.units[id?.replace(/_\d$/, '')] ?? NONE;
/** The name of the prefab an enemy behaves as. */
export const prefabOf = unit => unit.def?.raw?.prefabKey ?? unit.defId;
/** How many of the clips of a phase a pose that a behaviour names itself has. */
const alike = (pose, form) => ['Idle', 'Move', 'Attack'].filter(slot => pose[slot] && pose[slot] === (form[slot.toLowerCase()] ?? (slot === 'Idle' && form.loop ? form.clip : null))).length;
/** The phase an enemy is in: the one its behaviour names, else the one whose clips it plays, else the first. */
export function phaseOf(kit, unit) {
  const { enemyPhase, regularFormVisual: form } = unit.mem ?? {};
  if (enemyPhase) return enemyPhase;
  const [best] = form ? Object.entries(kit.poses ?? {}).map(([name, pose]) => [alike(pose, form), name]).filter(([same]) => same).sort((a, b) => b[0] - a[0]) : [];
  return best?.[1] ?? kit.first ?? 'Default';
}
/** What the usual attack of an enemy shows in its phase, or null. */
export const strikesOf = (kit, unit) => kit.strikes?.[phaseOf(kit, unit)] ?? kit.strikes?.['*'] ?? null;
/** Whether an enemy has a clip for coming onto the board. One that the client's table does not know may. */
export const comesIn = kit => kit === NONE || !!kit.entrance;
/** What an enemy shows as it falls, 0 for nothing, and as it rises again. */
export const deathOf = (kit, unit) => kit.deaths?.[phaseOf(kit, unit)] ?? kit.death;
export const risesOf = (kit, unit) => kit.rebornIn?.[phaseOf(kit, unit)] ?? kit.reborn ?? [];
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
  const phase = kit.poses?.[unit.mem?.enemyPhase], now = castOf(kit, unit, time), cast = now && (now.row.clip || now.row.begin || now.row.loop) ? now : null;
  const rest = phase && { ...(phase.Idle ? { idle: phase.Idle } : {}), ...(phase.Move ? { move: phase.Move } : {}), ...(phase.Attack ? { attack: phase.Attack } : {}), ...(phase.Die ? { die: phase.Die } : {}) };
  // A phase may change only how the enemy walks, attacks or dies: it then rests as ever.
  if (!cast) return rest && Object.keys(rest).length ? { ...rest, ...(rest.idle ? { clip: rest.idle } : {}), loop: true, speed: kit.rates?.[unit.mem.enemyPhase]?.Idle ?? 1 } : null;
  const { row, name, at, speed = 1 } = cast, rate = slot => (row.rate?.[slot] ?? 1) * speed, idle = rest?.idle ?? 'Idle';
  const once = (slot, then) => ({ ...rest, clip: row[slot], loop: false, idle: then, speed: rate(slot), playId: `${name}:${slot}:${at}` });
  if (row.clip) return once('clip', idle);
  // `ends`: a behaviour says when the channel is over and its last clip begins.
  if (row.end && time >= at + (cast.ends ?? cast.for - lengthOf(row.end) / rate('end'))) return once('end', idle);
  if (row.begin && time < at + lengthOf(row.begin) / rate('begin')) return once('begin', row.loop ?? idle);
  return row.loop ? { ...rest, clip: row.loop, move: row.loop, loop: true, speed: rate('loop'), playId: `${name}:loop:${at}` } : null;
}
/** The client's name of a buff: ours may tell several apart by who gave them. */
const plain = key => key.replace(/:\d+$/, '');
/**
 * What a buff shows: `show` for as long as it lasts, `start`, `trigger` and `end` once, and the effects it `stops`. Some
 * enemies give the same name to a buff that looks different: `units` are those that may say so, whoever gave it first.
 */
export function buffShow(table, key, ...units) {
  const buffs = table?.kits?.buffs; if (!buffs) return null;
  const name = buffs[key] || units.some(unit => unit?.side === 'enemy' && kitOf(table, prefabOf(unit)).shows?.[key] !== undefined) ? key : plain(key), usual = buffs[name] ?? null;
  for (const unit of units) {
    const own = unit?.side === 'enemy' ? kitOf(table, prefabOf(unit)).shows?.[name] : undefined;
    if (own === 0) return null;
    if (own) return { ...usual, show: own };
  }
  return usual;
}
/** The buffs of a unit that show something, by key. What one of ours gives is never an enemy's, whatever it is called; one that nobody gave is the holder's own. */
export const shownBuffs = (table, unit) => new Map((unit.buffs ?? []).filter(buff => (buff.source?.side ?? unit.side) !== 'ally').map(({ key, source }) => [key, buffShow(table, key, source, unit)]).filter(([, shows]) => shows));
/** The effects a unit shows right now: those of its phase, its cast and its buffs. */
export function shownEffects(table, unit, time) {
  const shown = new Set(), kit = unit.side === 'enemy' ? kitOf(table, prefabOf(unit)) : NONE;
  const cast = castOf(kit, unit, time);
  if (!cast?.rises) for (const name of [...kit.wears?.['*'] ?? [], ...kit.wears?.[phaseOf(kit, unit)] ?? []]) shown.add(name);
  for (const name of cast?.row.wears ?? []) shown.add(name);
  for (const { show } of shownBuffs(table, unit).values()) if (show) shown.add(show);
  return shown;
}
/** The projectile that an ability of an enemy sends out. */
export const kitShot = (table, unit, ability) => table?.projectiles?.[kitOf(table, prefabOf(unit)).shots?.[ability]] ?? null;
/** Every effect an enemy may show, so that they are here in time. */
export function kitEffects(table, id) {
  const kit = kitOf(table, id), buffs = (kit.buffs ?? []).map(name => table.kits.buffs[name]), shots = Object.values(kit.shots ?? {}).map(key => table.projectiles[key]).filter(Boolean);
  // An entry is a name, one for each way of facing or, in the blows of one attack, a list of them.
  const names = entry => typeof entry === 'string' ? [entry] : Array.isArray(entry) ? entry.flatMap(names) : entry?.n ? names(entry.n) : [], of = rows => Object.values(rows ?? {}).flatMap(names);
  return [...new Set([kit.birth, kit.death, ...kit.reborn ?? [], ...of(kit.rebornIn), ...of(kit.deaths), ...of(kit.shows), ...of(kit.wears), ...Object.values(kit.strikes ?? {}).flatMap(of),
    ...Object.values(kit.casts ?? {}).flatMap(({ start, target, hit, main, wears }) => of({ start, target, hit, main, wears })),
    ...buffs.flatMap(({ show, start = [], trigger = [], end = [] }) => [show, ...start, ...trigger, ...end]),
    ...shots.flatMap(shot => [shot.fly, ...shot.hit ?? [], ...shot.spent ?? []])].filter(Boolean))];
}
