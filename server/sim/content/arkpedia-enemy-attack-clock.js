// SPDX-License-Identifier: GPL-3.0-or-later
// Default enemy attack clocks for native combat (tools/arkpedia/extract-enemy-attack-clocks.py).
// Each prefab's default mode names a combat ability (used while blocked) and an attack ability
// (ranged); both play their clip scaled to the attack interval and release at its OnAttack event.
// Reviewed enemy content that sets `def.attackAnim` keeps its own clip (ai.js attackStand).
import table from '../../../data/arkpedia-enemy-attack-clocks.json' with { type: 'json' };

export const ENEMY_ATTACK_CLOCKS = table.clocks;

export function enemyAttackClocks(def, key) {
  return ENEMY_ATTACK_CLOCKS[def?.prefabKey] ?? ENEMY_ATTACK_CLOCKS[def?.key] ?? ENEMY_ATTACK_CLOCKS[key] ?? null;
}

/** Attach the default clocks to every enemy spawned in a native-combat battle. */
export function installEnemyAttackClocks(battle) {
  if (!battle.nativeCombat) return;
  battle.on('enemySpawn', ({ enemy }) => {
    const clocks = enemyAttackClocks(enemy.def, enemy.defId);
    if (clocks && enemy.mem) enemy.mem.nativeAttackClocks = clocks;
  });
}
