// SPDX-License-Identifier: GPL-3.0-or-later
// Nethersea Brand program from the original level (shared/arkpedia/stage-nethersea.js).
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { readOriginalLevel } from './original-level.mjs';
import { BRAND_TILE_KEYS, BRAND_DEVICE, compileNethersea, netherseaNativeReviewed } from '../../shared/arkpedia/stage-nethersea.js';

export async function prepareStageNethersea({ root, rules, geometry, devices }) {
  const brandTiles = geometry?.tileLegend?.some(t => BRAND_TILE_KEYS.includes(t.key));
  if (!brandTiles && !devices.some(d => d.key === BRAND_DEVICE)) return { nethersea: null, sources: [] };
  if (!netherseaNativeReviewed()) throw Error('Unreviewed Nethersea Brand source');
  const { level, source } = await readOriginalLevel(root, rules);
  const nethersea = compileNethersea(level, geometry);
  const exported = devices.filter(d => d.key === BRAND_DEVICE && d.hidden === false).length;
  if (exported !== (nethersea?.controllers.length ?? 0)) throw Error('Nethersea Brand controllers differ from the level');
  const path = 'data/arkpedia-nethersea-source.json';
  return { nethersea, sources: [source, { path, sha256: createHash('sha256').update(await readFile(join(root, path))).digest('hex') }] };
}
