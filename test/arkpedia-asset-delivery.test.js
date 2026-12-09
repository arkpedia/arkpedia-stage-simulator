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

const B = 'b'.repeat(40), D = 'd'.repeat(40), E = 'e'.repeat(40);
const SD = 'arkpedia/arkpedia-sd-assets', IMG = 'arkpedia/arkpedia-image-assets';
const model = `models/operator/char_x/default/front/${'f'.repeat(40)}/char_x.skel`;
test('R2 serves a pinned file from the revision that stores its folder; anything unknown stays on GitHub', async () => {
  const { r2Url, deliveredUrl } = await import('../shared/arkpedia/asset-delivery.js');
  const map = { template: R2, groups: { [SD]: { [model.slice(0, model.lastIndexOf('/'))]: D } }, revisions: {
    [`${IMG}@${C}`]: { full: true, base: B, overrides: { 'stat-icons': C } },
    [`${SD}@${C}`]: {}, [`${SD}@${E}`]: { groups: { 'models': E } } } };
  assert.equal(r2Url(IMG, C, 'stat-icons/atk.webp', map), `https://assets.arkpedia.net/${IMG}/${C}/stat-icons/atk.webp`);
  assert.equal(r2Url(IMG, C, 'skill-icons/a%20b.webp', map), `https://assets.arkpedia.net/${IMG}/${B}/skill-icons/a%20b.webp`);
  assert.equal(r2Url(SD, C, model, map), `https://assets.arkpedia.net/${SD}/${D}/${model}`);
  assert.equal(r2Url(SD, E, 'models/x.json', map), `https://assets.arkpedia.net/${SD}/${E}/models/x.json`);
  assert.equal(r2Url(SD, C, 'stage-art/a.bin', map), null, 'a folder the data does not name');
  assert.equal(r2Url(SD, B, model, map), null, 'a revision R2 does not hold');
  assert.equal(r2Url(IMG, C, 'stat-icons/fx.ab', map), null, 'a file type R2 does not copy');
  assert.equal(r2Url(IMG, C, 'stat-icons/fx.bytes', map), null);
  assert.equal(r2Url(IMG, C, 'stat-icons/xpng', map), null, 'an extension needs its dot');
  assert.equal(r2Url(IMG, C, 'stat-icons/a.png?v=1', map), `https://assets.arkpedia.net/${IMG}/${C}/stat-icons/a.png?v=1`);
  const github = `https://raw.githubusercontent.com/${SD}/${C}/${model}`;
  assert.equal(deliveredUrl(github, map), `https://assets.arkpedia.net/${SD}/${D}/${model}`);
  assert.equal(deliveredUrl(`https://raw.githubusercontent.com/${SD}/${B}/${model}`, map), `https://raw.githubusercontent.com/${SD}/${B}/${model}`);
  assert.equal(deliveredUrl('/arkpedia-assets/x/y.png', map), '/arkpedia-assets/x/y.png');
});
test('the R2 map keeps small maps whole and names large-map folders once where revisions agree', async () => {
  const { createHash } = await import('node:crypto');
  const { buildMediaDelivery, validReceipt } = await import('../tools/arkpedia/media-delivery.mjs');
  const shard = path => createHash('sha256').update(path.slice(0, path.lastIndexOf('/'))).digest('hex');
  const other = `models/operator/char_y/default/front/${'a'.repeat(12)}/char_y.skel`;
  const overrides = Object.fromEntries(Array.from({ length: 301 }, (_, i) => [`filler/${i}`, B]));
  const big = (commit, extra) => ({ version: 1, repository: 'arkpedia-sd-assets', revision: commit,
    shards: { [shard(model)]: '0'.repeat(64), [shard(other)]: '0'.repeat(64) }, native: { version: 1, baseRevision: B, overrides: { ...overrides, ...extra } } });
  const doc = buildMediaDelivery([
    { repository: IMG, commit: C, receipt: { version: 1, repository: 'arkpedia-image-assets', revision: C, shards: {} } },
    { repository: SD, commit: D, receipt: big(D, { [other.slice(0, other.lastIndexOf('/'))]: D }) },
    { repository: SD, commit: E, receipt: big(E, { [other.slice(0, other.lastIndexOf('/'))]: E }) },
  ], [model, other, 'unrelated/x.png']);
  assert.deepEqual(doc.revisions[`${IMG}@${C}`], { full: true, base: C, overrides: {} });
  assert.deepEqual(doc.groups, { [SD]: { [model.slice(0, model.lastIndexOf('/'))]: B } });
  assert.deepEqual(doc.revisions[`${SD}@${D}`], { groups: { [other.slice(0, other.lastIndexOf('/'))]: D } });
  assert.deepEqual(doc.revisions[`${SD}@${E}`], { groups: { [other.slice(0, other.lastIndexOf('/'))]: E } });
  assert.throws(() => validReceipt({ version: 1, repository: 'arkpedia-sd-assets', revision: D, shards: {} }, 'arkpedia-sd-assets', E));
  assert.throws(() => validReceipt({ version: 1, repository: 'arkpedia-sd-assets', revision: D, shards: {}, native: { version: 1, baseRevision: 'main', overrides: {} } }, 'arkpedia-sd-assets', D));
});
test('the committed R2 map only names pinned revisions', async () => {
  const media = JSON.parse(await readFile(new URL('../data/arkpedia-media-delivery.json', import.meta.url)));
  const pins = JSON.parse(await readFile(new URL('../data/arkpedia-asset-pins.json', import.meta.url)));
  const pinned = new Set(pins.pins.map(p => `${p.repository}@${p.commit}`));
  assert.equal(media.template, R2);
  for (const key of Object.keys(media.revisions)) assert.ok(pinned.has(key), key);
});
