// SPDX-License-Identifier: GPL-3.0-or-later
// ProjectileSystem.update passes target: null when a homing target dies in the arrival frame.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { canTargetEnemy } from '../server/sim/targeting.js';

test('canTargetEnemy rejects a missing enemy instead of throwing', () => {
  assert.equal(canTargetEnemy({ side: 'ally' }, null, null), false);
  assert.equal(canTargetEnemy({ side: 'ally' }, undefined, { canHitFly: true }), false);
});

test('projectile impact handlers guard a null arrival target', () => {
  for (const [file, guard] of [
    ['arkpedia-reed-alter.js', 'if(target&&canTargetEnemy(u,target,p))'],
    ['arkpedia-amiya-medic.js', 'if (target && canTargetEnemy(u, target, p))'],
    ['arkpedia-eyja-alter.js', 'if (!target || target.deploySeq !== targetSeq'],
  ]) assert.ok(readFileSync(new URL(`../server/sim/content/${file}`, import.meta.url), 'utf8').includes(guard), file);
});
