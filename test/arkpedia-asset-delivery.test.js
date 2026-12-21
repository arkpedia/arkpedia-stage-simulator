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
test('a version 2 map places single pictures: kept ones where they are, new ones at the pin, deleted ones nowhere', async () => {
  const { createHash } = await import('node:crypto');
  const { r2Url } = await import('../shared/arkpedia/asset-delivery.js');
  const { buildMediaDelivery, validReceipt } = await import('../tools/arkpedia/media-delivery.mjs');
  const SKIN = 'arkpedia/arkpedia-skin-assets', folder = 'originals/six-star-skins';
  const added = "Ray - Summer Flowers' #1 (EN), 100%.png", deleted = 'Gone.png', kept = 'Old outfit.png';
  const native = { version: 2, baseRevision: B, overrides: { [folder]: D }, files: { [C]: { [folder]: [added, deleted] } } };
  const receipt = { version: 1, repository: 'arkpedia-skin-assets', revision: C, shards: {}, native };
  assert.equal(validReceipt(receipt, 'arkpedia-skin-assets', C), receipt);
  const url = (map, name) => r2Url(SKIN, C, `${folder}/${encodeURIComponent(name)}`, map);
  const at = (rev, name) => `https://assets.arkpedia.net/${SKIN}/${rev}/${folder}/${encodeURIComponent(name)}`;
  const full = buildMediaDelivery([{ repository: SKIN, commit: C, receipt }], []);
  assert.equal(url(full, kept), at(D, kept), 'an unchanged picture stays at its folder');
  assert.equal(url(full, added), at(C, added), 'a new picture with spaces and escapes is found at the pin');
  assert.equal(url(full, deleted), at(C, deleted), 'a deleted picture never resolves to its old copy at the folder');
  assert.equal(r2Url(SKIN, C, `${folder}/Ray%20-%20Summer%20Flowers'%20%231%20(EN),%20100%25.png`, full), `https://assets.arkpedia.net/${SKIN}/${C}/${folder}/Ray%20-%20Summer%20Flowers'%20%231%20(EN),%20100%25.png`, 'however the name is escaped');
  assert.equal(r2Url(SKIN, C, 'six-star-skins/Old.webp', full), `https://assets.arkpedia.net/${SKIN}/${B}/six-star-skins/Old.webp`);
  // A large map keeps only the folders and files the data names.
  const shard = path => createHash('sha256').update(path.slice(0, path.lastIndexOf('/'))).digest('hex');
  const many = Object.fromEntries(Array.from({ length: 301 }, (_, i) => [`filler/${i}`, B]));
  const big = { ...receipt, shards: { [shard(`${folder}/x.png`)]: '0'.repeat(64) }, native: { ...native, overrides: { ...many, [folder]: D } } };
  const partial = buildMediaDelivery([{ repository: SKIN, commit: C, receipt: big }], [`${folder}/${added}`, `${folder}/${kept}`]);
  assert.deepEqual(partial.revisions[`${SKIN}@${C}`].files, { [C]: { [folder]: [added] } });
  assert.equal(url(partial, kept), at(D, kept));
  assert.equal(url(partial, added), at(C, added));
  // Version 1 maps are read as before; malformed version 2 maps are refused.
  assert.deepEqual(buildMediaDelivery([{ repository: SKIN, commit: C, receipt: { ...receipt, native: { version: 1, baseRevision: B, overrides: {} } } }], []).revisions[`${SKIN}@${C}`], { full: true, base: B, overrides: {} });
  for (const bad of [
    { ...native, files: undefined },
    { ...native, version: 1 },
    { ...native, files: { [C]: { [folder]: ['../x.png'] } } },
    { ...native, files: { [C]: { [folder]: [] } } },
    { ...native, files: { main: { [folder]: ['x.png'] } } },
    { ...native, files: { [C]: { [folder]: ['x.png'] }, [D]: { [folder]: ['x.png'] } } },
  ]) assert.throws(() => validReceipt({ ...receipt, native: bad }, 'arkpedia-skin-assets', C), /Invalid media map/);
  assert.throws(() => validReceipt({ ...receipt, repository: 'arkpedia-sd-assets', native }, 'arkpedia-sd-assets', C), /Invalid media map/, 'model bundles stay whole');
});
