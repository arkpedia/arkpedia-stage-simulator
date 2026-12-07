// SPDX-License-Identifier: GPL-3.0-or-later
// Ursus Civilians: only the marked-shot selectors (Patrol Captain, Ursus Raider, story Talulah) take them.
// R8-9's Imperial Strikers stand beside the civilian spawns and used to kill both civilians on arrival.
import test from 'node:test';
import assert from 'node:assert/strict';
import { enemyAttackTargets, targetableNeutrals } from '../server/sim/targeting.js';

const unit = (id, x, y, profile = {}) => ({ id, x, y, alive: true, deployed: true, hidden: false, s: { flags: {} }, profile });

test('ordinary enemy selectors skip marked-shot-only civilians', () => {
  const civilian = unit('civ', 2, 4.5, { enemyTargetable: true, markedShotOnly: true });
  const fighter = unit('ftrtal', 2.5, 4.5, { enemyTargetable: true });
  const striker = { ...unit('striker', 2, 6), blockedBy: null };
  const b = { neutralUnits: [civilian, fighter], alliesInRadius: () => [] };
  assert.deepEqual(enemyAttackTargets(b, striker, 1.5).map(u => u.id), ['ftrtal']);
  assert.deepEqual(targetableNeutrals(b, striker, 2, 6, 1.75).map(u => u.id), ['ftrtal']);
  assert.deepEqual(targetableNeutrals(b, striker, 2, 6, 1.75, { markedShot: true }).map(u => u.id), ['civ', 'ftrtal']);
});
