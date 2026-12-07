// SPDX-License-Identifier: GPL-3.0-or-later
import review from '../../data/arkpedia-closur-enemy-compatibility.json' with { type: 'json' };
import { REGULAR_ENEMIES } from './enemies.js';

// Reviewed ability-clock mappings this build runs (tools/arkpedia/closur-enemy-compatibility.mjs).
const CLOCK_REVIEWS = new Set(['chapter17-leak-kits-v1']);
const list = (value, pick) => Array.isArray(value ?? []) ? JSON.stringify((value ?? []).map(pick)) : null;

export function assertClosurEnemyCompatibility(data) {
  if (review.policy !== 'source-enemy-slow-down-clock-review-v2' || review.frameParity !== false)
    throw Error('Missing Closure enemy-clock compatibility review');
  if (!data?.enemies || typeof data.enemies !== 'object' || Array.isArray(data.enemies))
    throw Error('Closure needs the active regular enemy records');
  for (const [id, enemy] of Object.entries(data.enemies)) {
    const checked = review.enemies[id];
    if (!checked || REGULAR_ENEMIES[id] !== checked.policy) throw Error(`Closure S3 needs native clock review for regular enemy: ${id}`);
    if (!enemy || typeof enemy !== 'object' || Array.isArray(enemy))
      throw Error(`Closure S3 needs native clock review for enemy abilities: ${id}`);
    if (checked.policy === 'basic-stats-and-attacks') {
      if (checked.declaredSkills !== 0 || checked.enemyAbilityWrappers !== 0 || checked.activeGeneralOrCommonAbilities !== 0)
        throw Error(`Closure S3 needs native clock review for regular enemy: ${id}`);
      if (!Array.isArray(enemy.skills ?? []) || (enemy.skills?.length ?? 0) !== 0
        || !Array.isArray(enemy.abilities ?? []) || (enemy.abilities?.length ?? 0) !== 0)
        throw Error(`Closure S3 needs native clock review for enemy abilities: ${id}`);
      continue;
    }
    // An enemy with abilities passes only with the exact skills and abilities whose clocks were reviewed.
    if (!CLOCK_REVIEWS.has(checked.clockReview) || !Array.isArray(checked.skills) || !Array.isArray(checked.abilities))
      throw Error(`Closure S3 needs native clock review for regular enemy: ${id}`);
    if (list(enemy.skills, k => k?.prefabKey) !== JSON.stringify(checked.skills)
      || list(enemy.abilities, a => a?.text) !== JSON.stringify(checked.abilities))
      throw Error(`Closure S3 needs native clock review for enemy abilities: ${id}`);
  }
}
