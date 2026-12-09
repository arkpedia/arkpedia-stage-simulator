// SPDX-License-Identifier: GPL-3.0-or-later
// Strategic Simulation (a `six_star` stage, stage_table `main_xx-yy#s`). The level's `optionalRunes` hold four optional
// conditions, two per level (`rune_level1_1`, `rune_level1_2`, `rune_level2_1`, `rune_level2_2`; stage_table
// `advancedRuneIdList1`/`2`, rune ids ending `_1a`, `_1b`, `_2a`, `_2b`). At most one per level is chosen. Each chosen
// condition's runes are added to the level's own before anything is compiled, so the build compiles the whole stage
// once for every allowed set and the battle loads the compiled stage of the chosen set.

export const STRATEGIC_KEYS = Object.freeze(['rune_level1_1', 'rune_level1_2', 'rune_level2_1', 'rune_level2_2']);
const level = key => Number(key[10]);
const letter = key => 'ab'[Number(key[12]) - 1];

/** The URL form of a set: `1a,2b`. */
export const strategicParam = keys => strategicSet(keys).map(k => `${level(k)}${letter(k)}`).join(',');

/** Keys from the URL form (`1a,2b`); throws on anything else, two of one level, or a repeat. */
export function parseStrategicParam(text) {
  const parts = String(text ?? '').split(',').map(s => s.trim()).filter(Boolean);
  return strategicSet(parts.map(p => {
    const m = /^([12])([ab])$/.exec(p);
    if (!m) throw Error(`Unknown Strategic Simulation condition: ${p}`);
    return `rune_level${m[1]}_${m[2] === 'a' ? 1 : 2}`;
  }));
}

/** A valid set, in level order. */
export function strategicSet(keys) {
  if (!Array.isArray(keys) || keys.some(k => !STRATEGIC_KEYS.includes(k))) throw Error('Invalid Strategic Simulation condition');
  if (new Set(keys).size !== keys.length) throw Error('A Strategic Simulation condition is chosen twice');
  const sorted = [...keys].sort();
  if (sorted.length > 2 || sorted.length === 2 && level(sorted[0]) === level(sorted[1]))
    throw Error('At most one Strategic Simulation condition per level');
  return sorted;
}

export const strategicSetKey = keys => strategicSet(keys).join('+');

/** Every non-empty allowed set: 2 of level one alone, 2 of level two alone, and the 4 pairs. */
export function strategicSets() {
  const one = STRATEGIC_KEYS.filter(k => level(k) === 1), two = STRATEGIC_KEYS.filter(k => level(k) === 2);
  return [...one.map(k => [k]), ...two.map(k => [k]), ...one.flatMap(a => two.map(b => [a, b]))];
}

/** The level's runes for a chosen set, as they are added to the level's own. */
export function strategicRunes(level, keys) {
  const optional = level?.optionalRunes;
  if (!optional || Object.keys(optional).sort().join() !== STRATEGIC_KEYS.join()) throw Error('The level has no Strategic Simulation conditions');
  return strategicSet(keys).flatMap(key => {
    const runes = optional[key];
    if (!Array.isArray(runes) || !runes.length || runes.some(r => r.difficultyMask !== 'SIX_STAR'
      || (r.blackboard ?? []).filter(x => x.key === 'six_star_rune_alias').map(x => x.valueStr).join() !== key))
      throw Error(`Unsupported Strategic Simulation condition: ${key}`);
    return runes;
  });
}

/** The stage-page text of a stage's conditions (data/arkpedia-strategic-simulation.json), checked against its level. */
export function strategicOptions(text, level) {
  if (!text?.condition?.text || !Array.isArray(text.options) || text.options.map(o => o.key).join() !== STRATEGIC_KEYS.join())
    throw Error('Invalid Strategic Simulation text');
  if (!level?.optionalRunes) throw Error('The level has no Strategic Simulation conditions');
  return text.options.map(o => ({ key: o.key, runeId: o.runeId, level: o.level, text: o.text,
    ...(o.translated ? { original: o.original, translated: true } : {}) }));
}
