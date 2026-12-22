// SPDX-License-Identifier: GPL-3.0-or-later
// The client's own shot effects (tools/arkpedia/export-shot-effects.py), at one pinned art revision.
import art from '../../data/arkpedia-shot-art.json' with { type: 'json' };
import { artBase, fetchArtFile, withLocalArtBase } from './stage-art.js';
import { parseClientEffect } from './client-effect.js';
import { clipOf } from './battle-visuals.js';

const base = sd => artBase(withLocalArtBase(art, sd)) + art.path, json = bytes => JSON.parse(new TextDecoder().decode(bytes));
/** The table of who fires what: { units, projectiles, effects }. */
export async function fetchShotTable(sd, fetcher) {
  const table = json(await fetchArtFile(base(sd), art.manifest, fetcher));
  if (table.schemaVersion !== 1 || !table.units || !table.projectiles || !table.effects) throw Error('Invalid shot effect table');
  return table;
}
/** One checked effect and a function that fetches one of its pictures as bytes. */
export async function fetchShotEffect(table, name, sd, fetcher) {
  const spec = parseClientEffect(json(await fetchArtFile(base(sd), table.effects[name], fetcher)));
  return { spec, texture: key => fetchArtFile(base(sd), spec.textures[key], fetcher) };
}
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
/** The skill a unit is set up with (`s1` to `s3`), or null. */
export const chosenSkill = unit => skillSlot(unit?.def?.raw, unit?.skill?.def?.id);
export function skillSlot(operator, skillId) {
  const at = operator?.skills?.findIndex?.(s => (s.id ?? s.skillId) === skillId) ?? -1;
  return at < 0 ? null : `s${at + 1}`;
}
/** The skill a unit's strike right now belongs to, or null for its usual attack. */
export function strikingSkill(unit, strikes) {
  if (!strikes) return null;
  if (unit.side !== 'enemy') return chosenSkill(unit);
  const number = /skill_?(\d)/i.exec(String(clipOf(unit.profile?.attackVisual) ?? ''))?.[1];
  return number ? `s${number}` : 'skill';
}
