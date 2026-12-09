// SPDX-License-Identifier: GPL-3.0-or-later
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import { assetUrl, assetBase, pinnedAssetUrl } from '../shared/arkpedia/asset-delivery.js';
import { artBase } from '../shared/arkpedia/stage-art.js';

const C = 'a'.repeat(40), R2 = 'https://assets.arkpedia.net/{repository}/{commit}/{path}';
test('one template builds every pinned asset address; the R2 layout is the same', () => {
  assert.equal(assetUrl('arkpedia/arkpedia-image-assets', C, 'stat-icons/atk.webp'), `https://raw.githubusercontent.com/arkpedia/arkpedia-image-assets/${C}/stat-icons/atk.webp`);
  assert.equal(assetBase('arkpedia/arkpedia-sd-assets', C, R2), `https://assets.arkpedia.net/arkpedia/arkpedia-sd-assets/${C}/`);
  assert.equal(artBase({ repository: 'arkpedia/arkpedia-sd-assets', commit: C }), assetBase('arkpedia/arkpedia-sd-assets', C));
  assert.equal(pinnedAssetUrl(`https://raw.githubusercontent.com/arkpedia/arkpedia-sd-assets/${C}/models/a.png`, R2), `https://assets.arkpedia.net/arkpedia/arkpedia-sd-assets/${C}/models/a.png`);
  assert.equal(pinnedAssetUrl('https://example.com/x.png', R2), 'https://example.com/x.png');
  for (const [r, c] of [['arkpedia', C], ['arkpedia/x', 'main'], ['../x/y', C]]) assert.throws(() => assetUrl(r, c));
});
test('browser code builds no GitHub raw address of its own', async () => {
  const files = [...(await readdir(new URL('../public/arkpedia/', import.meta.url))).filter(f => f.endsWith('.js')).map(f => `public/arkpedia/${f}`),
    ...(await readdir(new URL('../shared/arkpedia/', import.meta.url))).filter(f => f.endsWith('.js') && f !== 'asset-delivery.js').map(f => `shared/arkpedia/${f}`)];
  const offenders = [];
  for (const f of files) if ((await readFile(new URL(`../${f}`, import.meta.url), 'utf8')).includes('raw.githubusercontent.com/${')) offenders.push(f);
  assert.deepEqual(offenders, []);
});
