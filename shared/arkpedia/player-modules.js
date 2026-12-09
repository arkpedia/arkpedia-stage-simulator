// SPDX-License-Identifier: GPL-3.0-or-later
// Player modules (data/arkpedia-player-modules.json, tools/arkpedia/extract-player-modules.mjs) applied to an
// operator record built by loadout.js recordFor.
//
// What is simulated, by part:
// - Attribute bonuses of the stage (max HP, ATK, DEF, ASPD, RES, cost, redeploy time, block): always.
// - TALENT_DATA_ONLY, and TALENT whose candidate keeps the talent's own prefab: the candidate's blackboard replaces
//   the talent's values (keys it adds are kept too), so a kit that reads its talent numbers gets the module's.
// - TRAIT_DATA_ONLY: the candidate's blackboard replaces the trait's values the same way.
// Not simulated (listed in record.module.unapplied): a module trait effect (TRAIT parts add a class-specific effect,
// e.g. UNY-X "damage from blocked enemies x0.85"), a talent whose prefab changes or that the operator did not have,
// keys a talent gains with the module (the kit does not read them), parts for tokens, and parts limited to game or
// map tags.
import table from '../../data/arkpedia-player-modules.json' with { type: 'json' };

const phaseNumber = phase => Number(String(phase).replace('PHASE_', ''));
const bb = rows => Object.fromEntries((rows ?? []).map(r => [r.key, r.valueStr ?? r.value]));

/** Modules an operator can equip, in account slot order, as the loadout catalogue lists them. */
export function moduleCatalogue(operatorId) {
  const entry = table.operators[operatorId];
  return entry ? entry.slots.map(id => ({ id, maxStage: entry.modules[id].maxStage, unlockElite: 2,
    minLevel: entry.modules[id].unlockLevel, code: entry.modules[id].code, name: entry.modules[id].name })) : [];
}

/** The module in an Arkpedia account export slot (`modules: {slot: stage0}`), or null. */
export function moduleForSlot(operatorId, slot) {
  return table.operators[operatorId]?.slots[slot] ?? null;
}

const reaches = (c, build) => {
  const elite = phaseNumber(c.unlockCondition.phase);
  return (build.elite > elite || (build.elite === elite && build.level >= c.unlockCondition.level))
    && build.potential - 1 >= (c.requiredPotentialRank ?? 0);
};

/**
 * Apply `build.module` to the record parts recordFor is assembling. `talents` is indexed like op.talents (a talent
 * the build has not unlocked is null); `stats` and `trait` are changed in place. Returns record.module.
 */
export function applyPlayerModule({ op, build, stats, talents, trait }) {
  const module = table.operators[op.id]?.modules[build.module.id];
  const phase = module?.phases[build.module.stage - 1];
  if (!phase) throw Error(`Unavailable module: ${build.module.id}`);
  for (const [key, value] of Object.entries(phase.attributes)) stats[key] = (stats[key] ?? 0) + value;
  const applied = [], unapplied = [];
  for (const part of phase.parts) {
    const label = part.resKey;
    if (part.isToken || part.validInGameTag || part.validInMapTag) { unapplied.push({ part: label, reason: part.isToken ? 'token' : 'tagged' }); continue; }
    for (const c of pick(part.talents, build, x => x.talentIndex)) {
      const talent = talents[c.talentIndex];
      const same = part.target === 'TALENT_DATA_ONLY' || (talent && String(c.prefabKey) === String(talent.prefabKey));
      if (!talent || !same) { unapplied.push({ part: label, reason: talent ? 'talent effect' : 'new talent', talentIndex: c.talentIndex }); continue; }
      const values = bb(c.blackboard), added = Object.keys(values).filter(k => !(k in talent.bb));
      Object.assign(talent.bb, values);
      applied.push({ part: label, talentIndex: c.talentIndex });
      if (added.length) unapplied.push({ part: label, reason: 'talent keys', talentIndex: c.talentIndex, keys: added });
    }
    for (const c of pick(part.traits, build, () => 0)) {
      if (part.target === 'TRAIT_DATA_ONLY' && trait) { Object.assign(trait.bb, bb(c.blackboard)); applied.push({ part: label, trait: true }); }
      else unapplied.push({ part: label, reason: 'trait effect', bb: bb(c.blackboard) });
    }
  }
  return { id: build.module.id, stage: build.module.stage, code: module.code, name: module.name, applied, unapplied };
}

/** Per key (talent index / trait), the last candidate the build reaches, as recordFor picks talent candidates. */
function pick(candidates, build, keyOf) {
  const best = new Map();
  for (const c of candidates ?? []) if (reaches(c, build)) best.set(keyOf(c), c);
  return [...best.values()];
}
