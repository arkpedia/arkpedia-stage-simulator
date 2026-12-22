// SPDX-License-Identifier: GPL-3.0-or-later
// Which of the client's effects belong to the conditions, areas and extra hits of the operators in later-cn-operators.js.
// The links come from the CN client's own records (`overrideEffectKey`, `_effectKey` and `_effectsWhenReached` in its
// buffs, skills and projectiles); the names on the left are those of server/sim/content/arkpedia-later-cn*.js.

/** What the exported table of effects does not say, because the client names it in a skill's logic. Same shape as that table. */
export const LINKS = {
  units: { char_4240_roland: { s1: 'projectile_chr_roland_skill', s2: 'projectile_chr_roland_skill' } },
  projectiles: { projectile_chr_roland_skill: { fly: 'roland_skill_01_trail', hit: ['roland_skill_01_hit'], straight: 1 } },
  acts: {
    char_4245_alga: { s1: { cast: [], hit: [] },
      s2: { cast: [{ n: ['alga_skill_02_start_02', 'alga_skill_02_start_01', 'alga_skill_02_start_03', 'alga_skill_02_start_01'] }], hit: ['alga_skill_02_hit'] } },
    // The client has a drawn flash only for the shots upwards.
    char_4244_tocka: { attack: { cast: [{ n: ['tocka_attack_01_start_01_up', null, null, null] }] } },
    char_4241_renatu: { s2: { cast: [{ n: 'renatu_skill_02_start_01' }, { n: 'renatu_skill_02_start_02' }] } },
  },
  skills: { skchr_alga_1: { start: [{ n: ['alga_skill_01_start_02', 'alga_skill_01_start_01', 'alga_skill_01_start_03', 'alga_skill_01_start_01'] }], strike: ['alga_skill_01_hit_1'] },
    skchr_toledo_2: { buff: ['toledo_f_skill_2_buff_01', 'toledo_f_skill_2_weapon_01'] },
    skchr_clemnt_3: { buff: [{ n: ['clemnt_skill_03_buff_01_r', 'clemnt_skill_03_buff_01_r', 'clemnt_skill_03_buff_01_r', 'clemnt_skill_03_buff_01_l'] }, 'clemnt_skill_03_buff_02', 'clemnt_skill_03_range'] },
    skchr_tocka_3: { buff: ['tocka_skill_03_buff_05', 'tocka_skill_03_buff_06'] },
    skchr_morphs_2: { buff: ['morphs_skill_02_buff_01', 'morphs_skill_02_buff_weapon', 'morphs_skill_02_range_01'] },
    skchr_morphs_3: { buff: ['morphs_skill_03_buff_01', 'morphs_skill_03_buff_weapon', 'morphs_skill_03_range_01'] } },
};
/** Shots a skill or a talent sends out beside the attack, by the `art` in their data. */
export const SHOTS = {
  'oxi:wave': { fly: 'oxi_skill_03_trail_01', straight: 1 }, 'clemnt:pod': { fly: 'clemnt_skill_02_bullet_01', straight: 1 }, 'clemnt:pod-upright': { fly: 'clemnt_skill_02_bullet_02', straight: 1 },
  'tocka:s1': { fly: 'tocka_attack_01_trail_01', straight: 1 }, 'tocka:s2': { fly: 'tocka_attack_01_trail_01', hit: ['tocka_skill_02_hit_01'], straight: 1 },
  'tocka:snow': { fly: 'tocka_attack_02_trail_01', hit: ['tocka_attack_02_range_01'], straight: 1 }, 'tocka:pass': { fly: 'tocka_skill_03_buff_trail_01' }, 'morphs:bump': { fly: 'morphs_ghost_attack_01_trail_01' },
};
/** Shown on whoever carries a buff with this key or tag, for as long as it does. */
export const CARRIED = { 'alga:atk': 'alga_buff', 'alga:taunt': 'alga_skill_02_debuff', 'roland:turned': 'roland_buff', 'roland:def': 'roland_skill_02_debuff', 'hbound:heavy': 'hbound_skill2_buff_01',
  'oxi:arcane': 'oxi_buff_02', 'oxi:arcane-full': 'oxi_buff_03', 'oxi:stack': 'oxi_skill_02_buff_01', 'clemnt:carried': 'clemnt_skill_02_mark_enemy',
  'tocka:guard': 'tocka_skill_01_buff_02', 'tocka:shield': 'tocka_skill_01_buff_01', 'tocka:urge': 'tocka_skill_02_buff_02', 'tocka:haste': 'tocka_skill_02_buff_01', 'tocka:bloom': 'tocka_skill_03_buff_04',
  'morphs:nightmare': 'common_nightmare_debuff', 'lappland:s3-attach': 'whitw2_skill_03_mark_02' };
/** Played once as one of those begins. */
export const BEGINS = { tocka_skill_01_buff_01: 'tocka_skill_01_buff_02_start_01', tocka_skill_02_buff_01: 'tocka_skill_02_buff_02_start_01', tocka_skill_03_buff_04: 'tocka_skill_03_buff_start_02', whitw2_skill_03_buff_01: 'whitw2_skill_03_buff_start' };
/** Played as such a unit arrives and, for a summon, as it is gone. */
export const ARRIVES = { char_4247_oxi: 'oxi_birth_01', char_1038_whitw2: 'whitw2_birth_01', token_10073_morphs_ghost: 'morphs_ghost_start_01' };
/** The effects of what a unit carries. */
export const carriedEffects = unit => [...new Set((unit.buffs ?? []).flatMap(buff => [buff.key, ...buff.tags ?? []]).map(key => CARRIED[key]).filter(Boolean))];
/** In place of the usual effect of a condition, when this operator caused it. */
export const CONDITION_OF = { 'char_4241_renatu:bind': 'renatu_skill_02_debuff' };
/** A hit with this tag, and a heal with this tag. */
const tagged = table => tags => table[tags?.find(tag => table[tag])] ?? null;
export const TAGGED_HITS = { 'hbound:s1': 'hbound_skill1_hit_01', 'hbound:s2': 'hbound_skill2_hit_01', 'roland:extra': 'roland_buff_hit',
  'oxi:counter': 'oxi_skill_02_hit_01', 'clemnt:verdict': 'clemnt_talent_hit_01', 'dminon:kingdom': 'dminon_talent_hit_01', 'dminon:end': 'dminon_talent_hit_01', 'dminon:spread': 'dminon_talent_range_hit_01' };
/** Such a hit is the attack itself: what the attack shows stays. */
export const BESIDE = new Set(['clemnt:verdict']);
export const TAGGED_HEALS = { 'renatu:heal': 'renatu_heal_01', 'renatu:skill-heal': 'renatu_heal_02', 'tocka:heal': 'tocka_heal_01_hit_01' };
export const hitEffect = tagged(TAGGED_HITS), healEffect = tagged(TAGGED_HEALS);
/** The effect of a condition of a unit, given the usual one. */
export function conditionEffect(unit, status, usual) {
  const buff = unit.buffs?.find(b => (b.status ?? b.key) === status && CONDITION_OF[`${b.source?.defId}:${status}`]);
  return buff ? CONDITION_OF[`${buff.source.defId}:${status}`] : usual;
}
/** An area on the ground, by the `effect` of its `zone` report. */
export const AREAS = { 'hbound:s1': 'hbound_skill1_range_01', 'hbound:s2': 'hbound_skill2_range_01', 'oxi:fire': 'oxi_buff_01', 'oxi:burst': 'oxi_skill_03_hit_01', 'clemnt:pool': 'clemnt_skill_02_bullet_range_01',
  'clemnt:sea': 'clemnt_skill_03_mark_all_01', 'dminon:collapse': 'dminon_talent_range_hit_01', 'morphs:wake': 'morphs_skill_02_hit_01_02' };
/** What lies on every tile of an area that follows its operator, by the `name` in `unit.mem.tileEffects`. */
export const TILES = { 'dminon:kingdom': 'dminon_talent_range_01' };
/** What the units of an operator play together: every effect the client files under its name. */
export const effectsOf = (table, id) => { const stem = `${id.split('_').slice(2).join('_')}_`; return Object.keys(table.effects).filter(name => name.startsWith(stem) || name === CARRIED[`${stem.slice(0, -1)}:nightmare`]); };
