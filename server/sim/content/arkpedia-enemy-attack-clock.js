// SPDX-License-Identifier: GPL-3.0-or-later
// Default enemy attack clocks for native combat (tools/arkpedia/extract-enemy-attack-clocks.mjs)
// plus the reusable data-driven `ordinaryEnemyAttack` runtime factory.
// Each prefab's default mode names a combat ability (used while blocked) and an attack ability
// (ranged); both play their clip scaled to the attack interval and release at their OnAttack event(s).
// Reviewed enemy content that sets `attackProfile` or legacy `def.attackAnim` keeps precedence (ai.js).
import table from '../../../data/arkpedia-enemy-attack-clocks.json' with { type: 'json' };
import {
  applyEnemyAttackProfile,
  normalizeEnemyAttackProfile,
  validateEnemyAttackProfile,
} from '../../../shared/arkpedia/enemy-attack-profile.js';

export const ENEMY_ATTACK_CLOCKS = table.clocks;

export function enemyAttackClocks(def, key) {
  return ENEMY_ATTACK_CLOCKS[def?.prefabKey] ?? ENEMY_ATTACK_CLOCKS[def?.key] ?? ENEMY_ATTACK_CLOCKS[key] ?? null;
}

/** Attach the default clocks to every enemy spawned in a native-combat battle. */
export function installEnemyAttackClocks(battle) {
  if (!battle.nativeCombat) return;
  battle.enemyAttackClocksInstalled = true;
  battle.on('enemySpawn', ({ enemy }) => {
    const clocks = enemyAttackClocks(enemy.def, enemy.defId);
    if (clocks && enemy.mem) enemy.mem.nativeAttackClocks = clocks;
  });
}

/**
 * Reusable data-driven ordinary enemy attack factory.
 * Accepts a validated EnemyAttackProfile (`combat`, `attack`, `modes`, projectile transport,
 * targeting filters/priority, multi-hit `releases[]`) and delegates execution to server/sim/ai.js
 * without mutating `e.def` or duplicating timing logic.
 */
export function ordinaryEnemyAttack(params) {
  const profile = normalizeEnemyAttackProfile(params);
  return {
    spawn(_b, e) {
      applyEnemyAttackProfile(e, profile);
    },
  };
}
ordinaryEnemyAttack.validate = validateEnemyAttackProfile;
