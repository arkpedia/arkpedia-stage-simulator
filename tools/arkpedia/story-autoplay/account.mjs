// SPDX-License-Identifier: GPL-3.0-or-later
// Convert an Arkpedia account backup (stores.arkpediaAccount.operatorBuilds) into simulator builds.
// The export has no trust data: trust defaults to `trust` (100 caps stat trust). Modules (`modules: {slot: stage0}`,
// slots numbered as shared/arkpedia/player-modules.js moduleForSlot does) are equipped: the highest stage, then the
// first slot.
import { readFileSync } from 'node:fs';
import { moduleCatalogue, moduleForSlot } from '../../../shared/arkpedia/player-modules.js';

const normal = s => String(s).normalize('NFKC').toLowerCase().replace(/[’'`]/g, "'").trim();

export function readAccount(path) {
  const backup = JSON.parse(readFileSync(path, 'utf8'));
  const account = backup.stores?.arkpediaAccount;
  if (!account?.operatorBuilds) throw Error('Backup has no arkpediaAccount.operatorBuilds');
  return account;
}

/** Map roster display names to ids. Alternate forms carry their form name, e.g. "Amiya (Guard)". */
export function rosterNameIndex(roster) {
  const byName = new Map();
  for (const op of Object.values(roster)) {
    const names = [op.name, op.appellation, op.formName && `${op.name} (${op.formName})`].filter(Boolean);
    for (const n of names) if (!byName.has(normal(n))) byName.set(normal(n), op.id);
  }
  return byName;
}

const rankCaps = [4, 7, 10];
/** Skill rank for skill index `i`: masteries are ranks 8–10 at E2. */
export function skillRankFor(entry, i, elite, levels) {
  const mastery = Number(entry.masteries?.[i] ?? entry.masteries?.[String(i)] ?? 0);
  const rank = elite >= 2 && mastery > 0 ? 7 + mastery : Number(entry.skillLevel) || 1;
  return Math.max(1, Math.min(rank, rankCaps[elite] ?? 1, levels));
}

/**
 * Candidate builds per owned operator: one per unlocked skill (or one skill-less build).
 * `ops` must be full or summary roster records exposing phases, potentialRanks and skills with unlockCondition.
 */
export function accountBuilds(account, roster, { trust = 100 } = {}) {
  const index = rosterNameIndex(roster), builds = {}, unmatched = [];
  for (const [name, entry] of Object.entries(account.operatorBuilds)) {
    const id = index.get(normal(name));
    if (!id) { unmatched.push(name); continue; }
    const op = roster[id];
    const elite = Math.max(0, Math.min(op.phases.length - 1, Number(entry.elite) || 0));
    const level = Math.max(1, Math.min(op.phases[elite].maxLevel, Number(entry.level) || 1));
    const potential = Math.max(1, Math.min(op.potentialRanks.length + 1, Number(entry.potential) || 1));
    const skills = (op.skills ?? []).map((skill, i) => ({ skill, i })).filter(({ skill }) => {
      const u = skill.unlockCondition ?? { phase: 'PHASE_0', level: 1 };
      const e = Number(String(u.phase).replace('PHASE_', ''));
      return elite > e || (elite === e && level >= u.level);
    });
    const module = elite === 2 ? equippedModule(id, entry.modules, level) : null;
    const base = { id, elite, level, potential, trust, ...(module ? { module } : {}) };
    builds[id] = {
      name, id,
      options: skills.length
        ? skills.map(({ skill, i }) => ({ ...base, skillId: skill.id, skillRank: skillRankFor(entry, i, elite, skill.levels.length), skillIndex: i }))
        : [{ ...base, skillId: null, skillRank: null }],
    };
  }
  return { builds, unmatched };
}

/** The module an operator wears: its highest unlocked stage, the first slot on a tie (null when none is unlocked). */
export function equippedModule(id, modules, level) {
  let best = null;
  for (const [slot, stage0] of Object.entries(modules ?? {})) {
    const moduleId = moduleForSlot(id, Number(slot)), stage = Number(stage0) + 1;
    const entry = moduleCatalogue(id).find(m => m.id === moduleId);
    if (!entry || level < entry.minLevel || !(stage >= 1 && stage <= entry.maxStage)) continue;
    if (!best || stage > best.stage || (stage === best.stage && Number(slot) < best.slot)) best = { id: moduleId, stage, slot: Number(slot) };
  }
  return best && { id: best.id, stage: best.stage };
}
