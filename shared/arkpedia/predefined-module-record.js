// SPDX-License-Identifier: GPL-3.0-or-later
// Applies a preset operator's compiled module (tools/arkpedia/stage-predefined-operators.mjs stores the definition that
// shared/arkpedia/predefined-modules.js reviewed) to its operator record. No source data is imported here.
const finite = (...values) => values.every(v => typeof v === 'number' && Number.isFinite(v));
const cell = p => Array.isArray(p) && p.length === 2 && p.every(Number.isSafeInteger);

// The one effect each reviewed module's trait has. A definition carries exactly one of them:
// - Logos's Necrosis injury (epDamageRatio, element), Mantra's scale on damage to a unit in an element burst
//   (burstDamageScale), Closure's scale on the damage her reinforcements take from units they block (blockedDamageScale);
// - Buildr's ATK/DEF while she blocks (blockingStatPct), Rockrock's first Deployment Cost (firstDeployCost), Ptilopsis's
//   attack range and SP recovery for every ally (rangeGrid, spAuraAll), Mulberry's trait values (traitBb).
const EFFECTS = {
  blockedDamageScale: m => finite(m.blockedDamageScale) && m.blockedDamageScale > 0 && m.blockedDamageScale <= 1 ? { blockedDamageScale: m.blockedDamageScale } : null,
  epDamageRatio: m => finite(m.epDamageRatio) && m.epDamageRatio >= 0 && m.epDamageRatio <= 1 && m.element === 'apoptosis'
    ? { epDamageRatio: m.epDamageRatio, element: m.element } : null,
  burstDamageScale: m => finite(m.burstDamageScale) && m.burstDamageScale >= 1 && m.burstDamageScale <= 2 ? { burstDamageScale: m.burstDamageScale } : null,
  blockingStatPct: m => finite(m.blockingStatPct?.atk, m.blockingStatPct?.def) && Object.keys(m.blockingStatPct).length === 2
    && [m.blockingStatPct.atk, m.blockingStatPct.def].every(v => v >= 0 && v <= 1) ? { blockingStatPct: { ...m.blockingStatPct } } : null,
  firstDeployCost: m => Number.isSafeInteger(m.firstDeployCost) && m.firstDeployCost < 0 && m.firstDeployCost >= -10 ? { firstDeployCost: m.firstDeployCost } : null,
  spAuraAll: m => finite(m.spAuraAll) && m.spAuraAll > 0 && m.spAuraAll <= 1 && Array.isArray(m.rangeGrid) && m.rangeGrid.length && m.rangeGrid.every(cell)
    ? { spAuraAll: m.spAuraAll } : null,
  // Ptilopsis's stage 1: the attack range alone.
  rangeOnly: m => m.rangeOnly === true && Array.isArray(m.rangeGrid) && m.rangeGrid.length && m.rangeGrid.every(cell) ? {} : null,
  traitBb: m => m.traitBb && typeof m.traitBb === 'object' && Object.keys(m.traitBb).length && Object.values(m.traitBb).every(v => finite(v))
    ? { traitBb: { ...m.traitBb } } : null,
};
const OTHER_KEYS = { epDamageRatio: ['element'], spAuraAll: ['rangeGrid'], rangeOnly: ['rangeGrid'] };
const traitOf = module => {
  const kinds = Object.keys(EFFECTS).filter(k => k in module);
  const allowed = new Set(kinds.flatMap(k => OTHER_KEYS[k] ?? []));
  const extra = Object.values(OTHER_KEYS).flat().filter(k => k in module && !allowed.has(k));
  return kinds.length === 1 && !extra.length ? EFFECTS[kinds[0]](module) : null;
};

/** An operator record (loadout.js `recordFor`) wearing `module`. The input record is not changed. A module may leave
 * every talent as it is (`talent: null`). */
export function withPredefinedModule(record, module) {
  const talent = module?.talent, old = talent === null ? true : record?.talents?.[talent?.index], effect = module && traitOf(module);
  if (!module || record.charId !== module.operator || !old || !effect || !finite(module.stats?.maxHp, module.stats?.atk)
    || module.stats.maxHp < 0 || module.stats.atk < 0 || 'def' in module.stats && !(finite(module.stats.def) && module.stats.def >= 0)
    || talent !== null && (!talent?.bb || !Object.values(talent.bb).every(v => finite(v)))
    || effect.traitBb && (!record.trait?.bb || Object.keys(effect.traitBb).some(k => !finite(record.trait.bb[k]))))
    throw Error(`Invalid predefined operator module: ${module?.id}`);
  const talents = talent === null ? record.talents : record.talents.map((t, i) => i === talent.index
    ? { ...t, name: talent.name, description: talent.description, blackboard: talent.blackboard, bb: { ...talent.bb } } : t);
  return { ...record, talents,
    ...(effect.traitBb ? { trait: { ...record.trait, bb: { ...record.trait.bb, ...effect.traitBb } } } : {}),
    ...(module.rangeGrid ? { rangeGrid: module.rangeGrid.map(p => [...p]) } : {}),
    stats: { ...record.stats, maxHp: record.stats.maxHp + module.stats.maxHp, atk: record.stats.atk + module.stats.atk,
      ...(module.stats.def ? { def: record.stats.def + module.stats.def } : {}) },
    module: { id: module.id, stage: module.stage, name: module.name, ...effect, trait: module.trait } };
}
