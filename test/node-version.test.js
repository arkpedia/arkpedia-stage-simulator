// SPDX-License-Identifier: GPL-3.0-or-later
// Verify the repository standardizes on Node.js 26 LTS across manifests, CI, Docker,
// Windows portable packaging, setup/doctor helpers, documentation, and platform launchers.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { MIN_NODE, checkNode } from '../tools/setup.mjs';
import { NODE_PIN } from '../scripts/make-windows-bundle.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const readText = (rel) => readFile(path.join(ROOT, rel), 'utf8');

test('package manifests and setup enforce Node >= 26 and treat 26 LTS as the only tested major', async () => {
  const pkg = JSON.parse(await readText('package.json'));
  const lock = JSON.parse(await readText('package-lock.json'));
  assert.equal(pkg.engines?.node, '>=26');
  assert.equal(lock.packages?.['']?.engines?.node, '>=26');
  assert.equal(MIN_NODE, 26);

  assert.equal(checkNode('22.23.3').ok, false);
  assert.equal(checkNode('24.24.0').ok, false);
  assert.equal(checkNode('25.9.0').ok, false);
  assert.deepEqual(checkNode('v26.15.1'), { ok: true, version: '26.15.1', major: 26, recommended: true });
  assert.deepEqual(checkNode('27.0.0'), { ok: true, version: '27.0.0', major: 27, recommended: false });
});

test('CI workflow targets Node 26 only and drops older majors', async () => {
  const ci = await readText('.github/workflows/ci.yml');
  const body = ci.replace(/^\s*#.*$/gm, '');
  const matrices = [...body.matchAll(/^\s*node:\s*\[([^\]]+)\]/gm)]
    .map((m) => m[1].split(',').map((v) => v.trim()));
  assert.equal(matrices.length, 2, 'test and enemy-clocks jobs each declare a node matrix');
  for (const versions of matrices) {
    assert.deepEqual(versions, ['26']);
  }
});

test('Dockerfile defaults to node:26-alpine', async () => {
  const dockerfile = await readText('Dockerfile');
  assert.match(dockerfile, /^ARG NODE_IMAGE=node:26-alpine$/m);
  assert.doesNotMatch(dockerfile, /node:(20|22|24)\b/);
});

test('Windows portable bundle pins an exact Node 26 LTS release synced with notices and rejects older overrides', async () => {
  assert.match(NODE_PIN.version, /^v26\.\d+\.\d+$/);
  assert.equal(NODE_PIN.file, `node-${NODE_PIN.version}-win-x64.zip`);
  assert.match(NODE_PIN.sha256, /^[0-9a-f]{64}$/);

  const notices = await readText('THIRD-PARTY-NOTICES.md');
  assert.match(
    notices,
    new RegExp(`\\|\\s*\\[Node\\.js\\]\\(https://nodejs\\.org/\\)\\s*\\|\\s*${NODE_PIN.version.replaceAll('.', '\\.')} \\(pinned in \`scripts/make-windows-bundle\\.mjs\`\\)`),
  );

  // Explicit --node-version overrides older than Node 26 must fail without touching the network.
  for (const older of ['v22.23.3', 'v24.24.0', 'v25.0.0']) {
    const rejected = spawnSync(
      process.execPath,
      [path.join(ROOT, 'scripts/make-windows-bundle.mjs'), '--node-version', older, '--sha256', '0'.repeat(64)],
      { cwd: ROOT, encoding: 'utf8' },
    );
    assert.equal(rejected.status, 1, `expected ${older} to be rejected`);
    assert.match(rejected.stderr, /Node 26/, `expected Node 26 requirement in stderr for ${older}`);
  }
});

test('platform launchers and Windows service installer enforce Node >= 26', async () => {
  const launch = await readText('scripts/launch.mjs');
  assert.match(launch, /< 26\)/);
  assert.doesNotMatch(launch, /< (22|24)\)|(22|24) 或更高|22 \/ 24/);

  const startSh = await readText('scripts/start.sh');
  assert.match(startSh, />=26\?0:1/);
  assert.match(startSh, /brew install node@26/);
  assert.doesNotMatch(startSh, />=(22|24)|node@(22|24)|(22|24) 或更高|22 \/ 24/);

  const startBat = await readText('scripts/start-windows.bat');
  assert.match(startBat, />=26\?0:1/);
  assert.doesNotMatch(startBat, />=(22|24)|(22|24) 或更高|22 \/ 24/);

  const startPs1 = await readText('scripts/start-windows.ps1');
  assert.match(startPs1, /\$node\.Major -lt 26/);
  assert.doesNotMatch(startPs1, /-lt (22|24)|(22|24) 或更高|22 \/ 24/);

  const servicePs1 = await readText('scripts/install-service-windows.ps1');
  assert.match(servicePs1, /\$major -lt 26/);
  assert.doesNotMatch(servicePs1, /-lt (22|24)|需要 (22|24)\+/);
});
