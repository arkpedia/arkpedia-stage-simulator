#!/usr/bin/env node
// SPDX-License-Identifier: GPL-3.0-or-later
// Pins the shot effects of one arkpedia-sd-assets revision in data/arkpedia-shot-art.json. Only their table is pinned
// here: it carries the checksum of every effect, and an effect that of every picture.
//   node tools/arkpedia/shot-art-pin.mjs <arkpedia-sd-assets checkout> [revision]
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { writeFile } from 'node:fs/promises';

const [root, revision = 'HEAD'] = process.argv.slice(2);
if (!root) throw Error('Usage: shot-art-pin.mjs <arkpedia-sd-assets checkout> [revision]');
const git = (...args) => execFileSync('git', ['-C', root, ...args], { maxBuffer: 1 << 26 });
const commit = git('rev-parse', `${revision}^{commit}`).toString().trim();
const path = git('ls-tree', '-r', '--name-only', commit, 'effects/shots/').toString().split('\n').filter(name => name.endsWith('/manifest.json')).sort().at(-1);
const bytes = git('show', `${commit}:${path}`), manifest = JSON.parse(bytes);
await writeFile(new URL('../../data/arkpedia-shot-art.json', import.meta.url), JSON.stringify({
  note: "The client's own shot and impact effects. Written by tools/arkpedia/shot-art-pin.mjs.",
  repository: 'arkpedia/arkpedia-sd-assets', commit, path: path.slice(0, -'manifest.json'.length), version: manifest.version,
  manifest: { path: 'manifest.json', bytes: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex') },
}, null, 1) + '\n');
console.log(`${Object.keys(manifest.effects).length} shot effects at ${commit}`);
