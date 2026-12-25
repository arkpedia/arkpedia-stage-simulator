// SPDX-License-Identifier: GPL-3.0-or-later
// The client's own shot effects (tools/arkpedia/export-shot-effects.py), at one pinned art revision.
import art from '../../data/arkpedia-shot-art.json' with { type: 'json' };
import { artBase, fetchArtFile, withLocalArtBase } from './stage-art.js';
import { parseClientEffect } from './client-effect.js';
import { clipOf } from './battle-visuals.js';
import { LINKS } from './later-cn-effects.js';
import { DRONES } from './drones.js';

// The Global client's set first, then those of clients that have operators before it does.
const SETS = [art, ...art.more ?? []];
const base = (sd, set) => artBase(withLocalArtBase(art, sd)) + set.path, json = bytes => JSON.parse(new TextDecoder().decode(bytes));
/** The table of who fires and plays what: { units, projectiles, acts, effects }. */
export async function fetchShotTable(sd, fetcher) {
  const tables = await Promise.all(SETS.map(async set => {
    const table = json(await fetchArtFile(base(sd, set), set.manifest, fetcher));
    if (table.schemaVersion !== 2 || !table.units || !table.projectiles || !table.effects) throw Error('Invalid shot effect table');
    return table;
  }));
  return { ...joinTables(tables, { ...LINKS, drones: DRONES }), sets: tables.map(table => table.effects) };
}
/** Where an effect's file is, as fetchArtFile takes it. The table keeps its size, the start of its checksum and, only where it differs from the effect's, its name. */
export function effectFile({ sets }, name) {
  const set = sets.findIndex(effects => Object.hasOwn(effects, name)); if (set < 0) throw Error(`Unknown shot effect: ${name}`);
  const [bytes, sha256, file = name] = sets[set][name]; return { set, path: `${file}.json`, bytes, sha256 };
}
/** One table of several: an earlier one wins, and `links` adds to what they say of a unit or a skill. */
export function joinTables(tables, links = {}) {
  const joined = {}, parts = ['units', 'projectiles', 'acts', 'skills', 'drones', 'wears', 'mounts', 'effects'];
  for (const part of parts) joined[part] = Object.assign({}, ...tables.map(table => table[part] ?? {}).reverse());
  for (const part of parts) for (const [key, value] of Object.entries(links[part] ?? {})) joined[part][key] = { ...value, ...joined[part][key], ...(part === 'acts' ? value : {}) };
  // Only the leading client's enemies are read.
  joined.kits = tables.find(table => table.kits)?.kits ?? { units: {}, buffs: {} };
  return joined;
}
/** One checked effect and a function that fetches one of its pictures as bytes. */
export async function fetchShotEffect(table, name, sd, fetcher) {
  const entry = effectFile(table, name), at = base(sd, SETS[entry.set]), spec = parseClientEffect(json(await fetchArtFile(at, entry, fetcher)));
  return { spec, texture: key => fetchArtFile(at, spec.textures[key], fetcher) };
}
/** What a unit shows all the time (`all`) and while it attacks as usual or uses a skill. Without a `slot`, all it may ever show. */
export const wornEffects = (table, unitId, slot) => { const worn = table.wears?.[unitId] ?? {}; return slot ? [...worn.all ?? [], ...worn[slot] ?? []] : [...new Set(Object.values(worn).flat())]; };
/** Whether the client's table has a unit at all. */
export const knownTo = (table, unitId) => [unitId, unitId?.replace(/_\d$/, '')].some(id => !!(table.units?.[id] ?? table.acts?.[id]));
/**
 * What a unit's shot looks like: `fly` on its way, `hit` where it lands, `mark` on its target as it leaves, and whether
 * it keeps to a `straight` line. For a skill (`s1` to `s3`, or `skill` for an enemy's), or for its usual attack.
 */
export function projectileOf(table, unitId, skill) {
  const unit = table.units[unitId] ?? table.units[unitId?.replace(/_\d$/, '')];
  if (!unit) return null;
  const own = skill && (unit[skill] ?? (skill === 'skill' ? unit.s1 ?? unit.s2 : unit.skill));
  return table.projectiles[own || unit.attack] ?? null;
}
/**
 * What a unit plays as it strikes, during a skill or with its usual attack: `cast` on itself and `hit` on its target,
 * `nearCast` and `nearHit` for one it blocks. What a skill does not change is that of the usual attack.
 */
export function actOf(table, unitId, skill) {
  const unit = table.acts?.[unitId] ?? table.acts?.[unitId?.replace(/_\d$/, '')];
  if (!unit) return null;
  const own = skill && (unit[skill] ?? unit.skill);
  return own ? { ...unit.attack, ...own } : unit.attack ?? null;
}
/** What a skill itself plays: `start` as it begins, `strike` on whom that hits and `buff` for as long as it lasts. */
export const skillActOf = (table, skillId) => table.skills?.[skillId?.replace(/\[.*$/, '')] ?? null;
/** Every effect a unit may play with a skill, by name. */
export function actEffects(table, unitId, skill, skillId) {
  const acts = [actOf(table, unitId, null), actOf(table, unitId, skill), skillActOf(table, skillId)];
  return [...new Set(acts.flatMap(act => Object.values(act ?? {})).flat().flatMap(entry => entry.n ?? entry).filter(Boolean))];
}
/** The skill a unit is set up with (`s1` to `s3`), or null. */
export const chosenSkill = unit => skillSlot(unit?.skill?.def?.id);
/** The place of a skill among its operator's, which its id ends with; a skill many share (`skcom_`) has none. */
export function skillSlot(skillId) {
  const number = /^sk(?:chr|tok)_.+_(\d)$/.exec(skillId ?? '')?.[1];
  return number ? `s${number}` : null;
}
/** The skill a unit's strike right now belongs to, or null for its usual attack. */
export function strikingSkill(unit, strikes) {
  if (!strikes) return null;
  if (unit.side !== 'enemy') return chosenSkill(unit);
  const number = /skill_?(\d)/i.exec(String(clipOf(unit.profile?.attackVisual) ?? ''))?.[1];
  return number ? `s${number}` : 'skill';
}
/** A download that failed is tried twice more: without the table every effect of a battle would be a stand-in. */
export const again = (load, wait = 1500, tries = 3) => load().catch(error => { if (tries <= 1) throw error; return new Promise(done => setTimeout(done, wait)).then(() => again(load, wait * 2, tries - 1)); });
