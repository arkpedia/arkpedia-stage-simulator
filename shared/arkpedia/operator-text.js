// SPDX-License-Identifier: GPL-3.0-or-later
// English skill, trait and talent text for operators, and names for enemies, whose records come from the Chinese server. It is only shown: the
// battle keeps reading the original records, so a wording change never touches a result. tools/arkpedia/operator-text.mjs
// writes the file from Arkpedia's own operator records.
import { SITE_BASE } from './site-paths.js';

export const OPERATOR_TEXT_URL = `${SITE_BASE}/data/arkpedia-operator-text.json`;
const CHINESE = /[\u3400-\u9fff]/;
export const isChinese = text => CHINESE.test(text ?? '');

export function createOperatorText(file = null) {
  const operators = file?.schemaVersion === 1 ? file.operators ?? {} : {};
  const enemies = file?.schemaVersion === 1 ? file.enemies ?? {} : {};
  const skill = (id, skillId) => operators[id]?.skills?.[skillId]; // an operator's id, or a summon's
  const phrase = (id, text) => operators[id]?.phrases?.[text] ?? text;
  return {
    /** A skill keeps one name across its ranks. */
    skillName: (id, skillId, original) => skill(id, skillId)?.name ?? original,
    /** One rank of a skill, ready to show; the original level when there is no English for it. */
    skillLevel(id, skillId, rank, level) {
      const english = skill(id, skillId);
      return english && level ? { ...level, name: english.name, description: english.levels[rank - 1] ?? level.description } : level;
    },
    /** A talent or trait as the reader sees it. */
    passage: (id, entry) => ({ ...entry, name: phrase(id, entry.name), description: phrase(id, entry.description) }),
    enemyName: (id, original) => enemies[id] ?? original,
    has: id => id in operators,
  };
}

/** The text is a convenience: without it the original wording is shown. */
export async function loadOperatorText(fetchImpl = fetch) {
  try {
    const response = await fetchImpl(OPERATOR_TEXT_URL);
    return createOperatorText(response.ok ? await response.json() : null);
  } catch { return createOperatorText(); }
}
