// SPDX-License-Identifier: GPL-3.0-or-later
import test from 'node:test';
import assert from 'node:assert/strict';
import { access, mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, posix, win32 } from 'node:path';
import { buildStatic, normalizeSourceMap, rootedAddresses } from '../tools/arkpedia/build-static.mjs';

test('the browser bundle builds without warnings or Node-only code, and every data file it imports exists', async () => {
  const out = await mkdtemp(join(tmpdir(), 'arkpedia-static-'));
  try {
    const { result, imported } = await buildStatic({ out, codeOnly: true, minify: false });
    const inputs = Object.keys(result.metafile.inputs);
    assert.ok(inputs.some(f => f.endsWith('server/sim/arkpedia.js')) && inputs.some(f => f.endsWith('shared/arkpedia/stage-rules.js')));
    assert.ok(!inputs.some(f => !f.includes(':') && /(^|\/)server\/(sim\/nodeData|data|index)\.js$/.test(f)), 'no Node-only module in the bundle');
    assert.ok(inputs.includes('arkpedia-node-only:nodeData.js') && inputs.includes('arkpedia-shim:data.js'), 'the Node loader and server/data.js are replaced');
    assert.ok(!imported.has('arkpedia-enemy-native-abilities.json'), 'the 15 MB evidence stays out of the browser');
    assert.ok(!imported.has('arkpedia-gravity-source.json'), 'the gravity evidence stays out of all emitted browser chunks');
    assert.ok(!inputs.some(f => f.endsWith('shared/arkpedia/stage-gravity.js')), 'stage-rules does not pull stage-gravity evidence into the browser');
    for (const file of imported) await access(new URL(`../data/${file}`, import.meta.url));
  } finally { await rm(out, { recursive: true, force: true }); }
});

test('under a path, the code asks for its data and pages there', async () => {
  const out = await mkdtemp(join(tmpdir(), 'arkpedia-static-base-'));
  try {
    const { result, imported } = await buildStatic({ out, base: '/stage-simulator', codeOnly: true, minify: false });
    assert.ok(imported.has('arkpedia-episodes.json') && [...imported].every(file => !file.startsWith('/')));
    const outputs = Object.entries(result.metafile.outputs);
    assert.ok(outputs.every(([file]) => file.includes('/stage-simulator/arkpedia/')));
    assert.ok(outputs.flatMap(([, o]) => o.imports).filter(i => i.external).every(i => i.path.startsWith('/stage-simulator/data/')));
    const entry = await readFile(outputs.find(([, o]) => o.entryPoint?.endsWith('public/arkpedia/app.js'))[0], 'utf8');
    assert.doesNotMatch(entry, /typeof ARKPEDIA_SITE_BASE/);
  } finally { await rm(out, { recursive: true, force: true }); }
  await assert.rejects(buildStatic({ base: 'stage-simulator/' }), /--base must be a path/);
});

test('the build finds an address that would miss a site under a path', () => {
  assert.deepEqual(rootedAddresses([
    "import x from '/vendor/three.module.js';", "await import('/sim/arkpedia.js');", "// '/data/a.json'",
    'fetch(`${SITE_BASE}/data/a.json`);', "fetch('/data/a.json');", '`<a href="/arkpedia/?stage=1">`', "script('/vendor/pixi.min.js')",
  ].join('\n')), [5, 6, 7]);
});

test('source-map normalization handles Windows cross-drive paths, file URIs, and virtual namespaces while rejecting host leaks', () => {
  const winRoot = 'D:\\a\\arkpedia-stage-simulator\\arkpedia-stage-simulator\\';
  const winMap = 'C:/Users/RUNNER~1/AppData/Local/Temp/arkpedia-static-test/arkpedia/chunks/arkpedia-HASH.js.map';
  const normalized = JSON.parse(normalizeSourceMap({
    version: 3,
    sources: [
      'D:/a/arkpedia-stage-simulator/arkpedia-stage-simulator/public/arkpedia/app.js',
      'd:\\a\\arkpedia-stage-simulator\\arkpedia-stage-simulator\\server\\sim\\ai.js',
      'file:///D:/a/arkpedia-stage-simulator/arkpedia-stage-simulator/shared/arkpedia/stages.js',
      'arkpedia-shim:data.js',
      'arkpedia-node-only:nodeData.js',
    ],
  }, winMap, { root: winRoot, pathApi: win32 }));
  assert.deepEqual(normalized.sources, [
    'public/arkpedia/app.js',
    'server/sim/ai.js',
    'shared/arkpedia/stages.js',
    'arkpedia-shim:data.js',
    'arkpedia-node-only:nodeData.js',
  ]);

  // Paths outside the checkout (on the same drive or another drive) must still be rejected.
  assert.throws(() => normalizeSourceMap({
    version: 3,
    sources: ['C:/Users/RUNNER~1/outside.js'],
  }, winMap, { root: winRoot, pathApi: win32 }), /names a folder of this computer/);
  assert.throws(() => normalizeSourceMap({
    version: 3,
    sources: ['D:/a/other-repo/outside.js'],
  }, winMap, { root: winRoot, pathApi: win32 }), /names a folder of this computer/);

  // POSIX relative paths from a temp directory outside the checkout still normalize cleanly.
  const posixNorm = JSON.parse(normalizeSourceMap({
    version: 3,
    sources: ['../../../../workspace/repo/public/arkpedia/app.js', 'arkpedia-shim:data.js'],
  }, '/tmp/arkpedia-static/arkpedia/chunks/app.js.map', { root: '/workspace/repo/', pathApi: posix }));
  assert.deepEqual(posixNorm.sources, ['public/arkpedia/app.js', 'arkpedia-shim:data.js']);
});
