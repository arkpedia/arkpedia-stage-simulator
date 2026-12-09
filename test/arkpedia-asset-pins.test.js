// SPDX-License-Identifier: GPL-3.0-or-later
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {ASSET_REPOSITORY,PINS_FILE,pinsDocument,scanAssetPins} from '../tools/arkpedia/asset-pins.mjs';

// The Arkpedia R2 publisher copies exactly these revisions; an art pin missing here would not be served from R2.
test('the published asset pin list names every art revision the simulator loads',async()=>{
 const committed=JSON.parse(await readFile(PINS_FILE,'utf8'));
 assert.deepEqual(committed,pinsDocument(await scanAssetPins()),'run node tools/arkpedia/asset-pins.mjs --write');
 assert.ok(committed.pins.length>0);
 for(const pin of committed.pins)assert.ok(ASSET_REPOSITORY.test(pin.repository)&&/^[a-f0-9]{40}$/.test(pin.commit),JSON.stringify(pin));
 const mvp=JSON.parse(await readFile(new URL('../data/arkpedia-mvp.json',import.meta.url)));
 const listed=new Set(committed.pins.map(pin=>`${pin.repository}@${pin.commit}`));
 assert.ok(listed.has(`${mvp.sd.repository}@${mvp.sd.commit}`));
 for(const [repository,commit] of Object.entries(mvp.sources))if(ASSET_REPOSITORY.test(repository))assert.ok(listed.has(`${repository}@${commit}`),repository);
 for(const model of Object.values(mvp.sd.models??{}))if(model.assetsCommit)assert.ok(listed.has(`arkpedia/arkpedia-sd-assets@${model.assetsCommit}`),model.id);
});
