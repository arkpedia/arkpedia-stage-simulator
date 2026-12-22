// SPDX-License-Identifier: GPL-3.0-or-later
// Where the drones of the Mech-Accord casters are, read from what their kits keep. Drawing only; the fight never asks.
import { skillSlot } from './shot-art.js';

const HOME = Object.freeze({ at: 'home' });
const locked = target => target?.alive ? { at: 'target', target } : HOME;
const more = (u, key = 'attack@cnt') => 1 + (u.skill?.bb?.[key] ?? u.skill?.def?.bb?.[key] ?? 0);

/** Each drone of a unit during its skill: at home beside it, at a target, or on its own way across the board. */
const DURING_SKILL = {
  char_328_cammou: { s2: u => [locked(u.mem.clickDrone?.target)] },
  char_4013_kjera: { s2: u => Array.from({ length: more(u) }, (_, i) => locked(u.mem.kjeraDrones?.[i]?.target)) },
  char_4040_rockr: { s2: u => [{ ...locked(u.mem.rockDrone?.target), over: !!u.mem.rockOverload }] },
  char_4236_tmslot: { s2: u => (u.mem.tmslot?.slots ?? []).map(s => locked(s.target)) },
};
for (const s of ['s1', 's2', 's3']) (DURING_SKILL.char_377_gdglow ??= {})[s] = u => (u.mem.gdglowSlots ?? []).slice(0, more(u)).map(slot => locked(slot.lock));

function lappland(u, battle) {
  const c = u.mem.lapplandController; if (!c) return [];
  if (!u.skill?.active) {
    // One leap at a time: a wolf is away for as long as its strike is under way.
    const away = new Map(battle.projectiles.list.filter(p => p.data?.lapplandOwner === c && p.data.lapplandKind === 'drone').map(p => [p.data.slot, p.target]));
    return Array.from({ length: c.count() }, (_, i) => locked(away.get(i)));
  }
  if (c.s3) return (c.s3.drones ?? []).map(d => d.phase === 'attach' && d.target ? locked(d.target) : { at: 'way', x: d.x, y: d.y, angle: d.heading });
  return c.slots.slice(0, c.count()).map(slot => locked(slot.lock));
}
/** The part of the exported table a unit's drones are in now, and where each of them is. */
export function dronesOf(u, battle) {
  const slot = u.skill?.active ? skillSlot(u.skill.def?.id) : null;
  if (u.defId === 'char_1038_whitw2') return { slot: slot ?? 'attack', drones: lappland(u, battle) };
  const read = slot && DURING_SKILL[u.defId]?.[slot];
  return { slot: slot ?? 'attack', drones: read ? read(u) : [] };
}
/** What the client's table does not say. Timeslot's own bundle is not in it: their drones are named as Goldenglow's are. */
const TIMESLOT = [['tmslot_token_hit_l_01', 'tmslot_token_hit_r_01'], ['tmslot_token_hit_r_01', 'tmslot_token_hit_l_01']];
export const DRONES = { char_4236_tmslot: { s2: TIMESLOT.map((hit, i) => ({ idle: `tmslot_token_0${i + 1}`, show: `tmslot_token_hide_0${i + 1}`, hide: `tmslot_token_hide_0${i + 1}`, hit })) } };
/** A drone that blows itself up at its target. */
export const BANGS = { char_377_gdglow: [1, 2, 3, 4].map(n => [`gdglow_token_exp_${n < 3 ? 'l' : 'r'}_0${2 - n % 2}`, 'gdglow_token_explosion_01']) };
/** The drones a table lists for a unit with a skill or its usual attack. */
export const droneRow = (table, id, slot) => table?.drones?.[id]?.[slot] ?? table?.drones?.[id]?.attack ?? [];
/** Every effect of a unit's drones, and what it wears all the time. */
export const droneEffects = (table, id) => [...new Set([...Object.values(table.drones?.[id] ?? {}).flat().flatMap(({ key, ...effects }) => Object.values(effects)), ...Object.values(table.wears?.[id] ?? {}), ...BANGS[id] ?? []].flat(2))];
