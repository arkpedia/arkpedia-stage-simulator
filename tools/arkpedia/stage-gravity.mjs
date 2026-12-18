// SPDX-License-Identifier: GPL-3.0-or-later
// Gravity program from the original level (shared/arkpedia/stage-gravity.js).
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { readOriginalLevel } from './original-level.mjs';
import { GRACTRL, compileGravity, gravityNativeReviewed } from '../../shared/arkpedia/stage-gravity.js';

export async function prepareStageGravity({ root, rules, devices }) {
  if (!devices.some(d => d.key === GRACTRL)) return { gravity: null, sources: [] };
  if (!gravityNativeReviewed()) throw Error('Unreviewed gravity source');
  const { level, source } = await readOriginalLevel(root, rules);
  const gravity = compileGravity(level);
  if (!gravity) throw Error('Gravity controller differs from the level');
  const path = 'data/arkpedia-gravity-source.json';
  return { gravity, sources: [source, { path, sha256: createHash('sha256').update(await readFile(join(root, path))).digest('hex') }] };
}
