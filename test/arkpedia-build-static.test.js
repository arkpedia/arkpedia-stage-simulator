// SPDX-License-Identifier: GPL-3.0-or-later
import test from 'node:test';
import assert from 'node:assert/strict';
import { access, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildStatic } from '../tools/arkpedia/build-static.mjs';

test('the browser bundle builds without warnings or Node-only code, and every data file it imports exists', async () => {
  const out = await mkdtemp(join(tmpdir(), 'arkpedia-static-'));
  try {
    const { result, imported } = await buildStatic({ out, codeOnly: true, minify: false });
    const inputs = Object.keys(result.metafile.inputs);
    assert.ok(inputs.some(f => f.endsWith('server/sim/arkpedia.js')) && inputs.some(f => f.endsWith('shared/arkpedia/stage-rules.js')));
    assert.ok(!inputs.some(f => !f.includes(':') && /(^|\/)server\/(sim\/nodeData|data|index)\.js$/.test(f)), 'no Node-only module in the bundle');
    assert.ok(inputs.includes('arkpedia-node-only:nodeData.js') && inputs.includes('arkpedia-shim:data.js'), 'the Node loader and server/data.js are replaced');
    assert.ok(!imported.has('arkpedia-enemy-native-abilities.json'), 'the 15 MB evidence stays out of the browser');
    for (const file of imported) await access(new URL(`../data/${file}`, import.meta.url));
  } finally { await rm(out, { recursive: true, force: true }); }
});
