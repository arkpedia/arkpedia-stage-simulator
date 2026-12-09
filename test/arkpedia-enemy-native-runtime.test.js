// SPDX-License-Identifier: GPL-3.0-or-later
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { enemyNativeRuntime, SOURCE, OUT } from '../tools/arkpedia/enemy-native-runtime.mjs';
import { cartsNativeReviewed } from '../shared/arkpedia/stage-carts.js';
import full from '../data/arkpedia-enemy-native-abilities.json' with { type: 'json' };

test('the browser subset of the enemy evidence is derived from the full file, and reviews the same', async () => {
  const raw = await readFile(new URL(`../${SOURCE}`, import.meta.url)), subset = JSON.parse(await readFile(new URL(`../${OUT}`, import.meta.url), 'utf8'));
  assert.deepEqual(subset, enemyNativeRuntime(raw), 'stale: run node tools/arkpedia/enemy-native-runtime.mjs');
  assert.ok(cartsNativeReviewed(undefined, undefined, full) && cartsNativeReviewed(), 'the cart reviews the same against either');
  assert.ok(JSON.stringify(subset).length < JSON.stringify(full).length / 5);
});
