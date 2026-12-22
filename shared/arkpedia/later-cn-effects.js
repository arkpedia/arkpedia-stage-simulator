// SPDX-License-Identifier: GPL-3.0-or-later
// Which of the client's effects belong to the conditions, areas and extra hits of the operators in later-cn-operators.js.
// The links come from the CN client's own records (`overrideEffectKey`, `_effectKey` and `_effectsWhenReached` in its
// buffs, skills and projectiles); the names on the left are those of server/sim/content/arkpedia-later-cn.js.

/** What the exported table of effects does not say, because the client names it in a skill's logic. Same shape as that table. */
export const LINKS = {
  units: { char_4240_roland: { s1: 'projectile_chr_roland_skill', s2: 'projectile_chr_roland_skill' } },
  projectiles: { projectile_chr_roland_skill: { fly: 'roland_skill_01_trail', hit: ['roland_skill_01_hit'], straight: 1 } },
  acts: {
    char_4245_alga: { s1: { cast: [], hit: [] },
      s2: { cast: [{ n: ['alga_skill_02_start_02', 'alga_skill_02_start_01', 'alga_skill_02_start_03', 'alga_skill_02_start_01'] }], hit: ['alga_skill_02_hit'] } },
    char_4241_renatu: { s2: { cast: [{ n: 'renatu_skill_02_start_01' }, { n: 'renatu_skill_02_start_02' }] } },
  },
  skills: { skchr_alga_1: { start: [{ n: ['alga_skill_01_start_02', 'alga_skill_01_start_01', 'alga_skill_01_start_03', 'alga_skill_01_start_01'] }], strike: ['alga_skill_01_hit_1'] },
    skchr_toledo_2: { buff: ['toledo_f_skill_2_buff_01', 'toledo_f_skill_2_weapon_01'] } },
};
/** Shown on whoever carries a buff with this key or tag, for as long as it does. */
export const CARRIED = { 'alga:atk': 'alga_buff', 'alga:taunt': 'alga_skill_02_debuff', 'roland:turned': 'roland_buff', 'roland:def': 'roland_skill_02_debuff', 'hbound:heavy': 'hbound_skill2_buff_01' };
/** The effects of what a unit carries. */
export const carriedEffects = unit => [...new Set((unit.buffs ?? []).flatMap(buff => [buff.key, ...buff.tags ?? []]).map(key => CARRIED[key]).filter(Boolean))];
/** In place of the usual effect of a condition, when this operator caused it. */
export const CONDITION_OF = { 'char_4241_renatu:bind': 'renatu_skill_02_debuff' };
/** A hit with this tag, and a heal with this tag. */
const tagged = table => tags => table[tags?.find(tag => table[tag])] ?? null;
export const TAGGED_HITS = { 'hbound:s1': 'hbound_skill1_hit_01', 'hbound:s2': 'hbound_skill2_hit_01', 'roland:extra': 'roland_buff_hit' };
export const TAGGED_HEALS = { 'renatu:heal': 'renatu_heal_01', 'renatu:skill-heal': 'renatu_heal_02' };
export const hitEffect = tagged(TAGGED_HITS), healEffect = tagged(TAGGED_HEALS);
/** The effect of a condition of a unit, given the usual one. */
export function conditionEffect(unit, status, usual) {
  const buff = unit.buffs?.find(b => (b.status ?? b.key) === status && CONDITION_OF[`${b.source?.defId}:${status}`]);
  return buff ? CONDITION_OF[`${buff.source.defId}:${status}`] : usual;
}
/** An area on the ground, by the `effect` of its `zone` report. */
export const AREAS = { 'hbound:s1': 'hbound_skill1_range_01', 'hbound:s2': 'hbound_skill2_range_01' };
/** What the units of an operator play together: every effect the client files under its name. */
export const effectsOf = (table, id) => { const stem = `${id.split('_').slice(2).join('_')}_`; return Object.keys(table.effects).filter(name => name.startsWith(stem)); };
