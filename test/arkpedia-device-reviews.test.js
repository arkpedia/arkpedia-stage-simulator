// SPDX-License-Identifier: GPL-3.0-or-later
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import table from '../data/arkpedia-device-reviews.json' with { type: 'json' };
import { STAGE_DEVICES } from '../shared/arkpedia/stage-devices.js';
import { deviceReviews } from '../shared/arkpedia/stage-device-review.js';

test('every stage device still agrees with its evidence, and the browser table says so', () => {
  assert.deepEqual(table, deviceReviews());
  for (const [name, { keys = [] }] of Object.entries(STAGE_DEVICES)) assert.deepEqual(table.reviewed[name], keys, name);
  assert.equal(table.pulse.length, 13);
  assert.equal(table.ristar, true);
  assert.equal(table.crossroadsRistar, true);
});
test('the device list brings no evidence into the browser', async () => {
  const source = await readFile(new URL('../shared/arkpedia/stage-devices.js', import.meta.url), 'utf8');
  assert.deepEqual([...source.matchAll(/from '([^']+)'/g)].map(m => m[1]).sort(), ['../../data/arkpedia-device-reviews.json', './stage-device-geometry.js']);
});
