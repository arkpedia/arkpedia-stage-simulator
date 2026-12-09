#!/usr/bin/env node
// SPDX-License-Identifier: GPL-3.0-or-later
// The part of the pinned enemy evidence (data/arkpedia-enemy-native-abilities.json, ~15 MB) that browser modules read:
// every buff template (shared/arkpedia/native-buff-programs.js compiles programs from them by key) and the prefabs whose
// components a runtime review reads (shared/arkpedia/stage-carts.js: the cart). The full file stays research evidence;
// this one is derived from it, byte for byte, and checked (`--check`, test/arkpedia-enemy-native-runtime.test.js).
import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { writeJSONAtomic } from './write-json.mjs';

const root = new URL('../../', import.meta.url);
export const RUNTIME_PREFABS = Object.freeze(['dyn/battle/prefabs/enemies/enemy_1265_durcar.prefab']);
export const SOURCE = 'data/arkpedia-enemy-native-abilities.json', OUT = 'data/arkpedia-enemy-native-runtime.json';

export function enemyNativeRuntime(raw) {
  const full = JSON.parse(raw);
  const prefabs = Object.fromEntries(RUNTIME_PREFABS.map(key => {
    if (!full.prefabs?.[key]) throw Error(`Missing runtime prefab ${key}`);
    return [key, full.prefabs[key]];
  }));
  return { schemaVersion: 1, source: { path: SOURCE, sha256: createHash('sha256').update(raw).digest('hex') }, prefabs, templates: full.templates };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const raw = await readFile(new URL(SOURCE, root)), out = enemyNativeRuntime(raw);
  if (process.argv.includes('--check')) {
    const now = JSON.parse(await readFile(new URL(OUT, root), 'utf8'));
    if (JSON.stringify(now) !== JSON.stringify(out)) { console.error(`${OUT} is stale; run node tools/arkpedia/enemy-native-runtime.mjs`); process.exit(1); }
    console.log(`${OUT} matches ${SOURCE}`);
  } else {
    await writeJSONAtomic(new URL(OUT, root), out, { space: 0 });
    console.log(`Wrote ${OUT}: ${Object.keys(out.templates).length} templates, ${Object.keys(out.prefabs).length} prefabs`);
  }
}
