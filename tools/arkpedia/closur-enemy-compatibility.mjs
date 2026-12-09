// SPDX-License-Identifier: GPL-3.0-or-later
// Verify the active regular-enemy boundary before Closure's public integration.
import { readFile, mkdir, writeFile, rename, rm } from 'node:fs/promises';
import { createHash, randomUUID } from 'node:crypto';
import assert from 'node:assert/strict';
import { REGULAR_ENEMIES } from '../../shared/arkpedia/enemies.js';
import { writeJSONAtomic } from './write-json.mjs';
const root = new URL('../../', import.meta.url), cache = new URL('.cache/arkpedia/enemy_database.json', root);
const commit = '57010cb5b2afea112cae57daa756b58676ba6850';
const path = 'en_US/gamedata/levels/enemydata/enemy_database.json';
const blob = 'ff07c033f8808d01d60624864cfea972402f75c5';
const verifyTable = raw => assert.equal(createHash('sha1').update(Buffer.concat([
  Buffer.from(`blob ${raw.length}\0`), raw])).digest('hex'), blob);
let raw;
try { raw = await readFile(cache); }
catch (e) {
  if (e.code !== 'ENOENT' || !process.argv.includes('--fetch')) throw e;
  const response = await fetch(`https://raw.githubusercontent.com/Kengxxiao/ArknightsGameData_YoStar/${commit}/${path}`,
    { signal: AbortSignal.timeout(45000) });
  if (!response.ok) throw Error('Frozen enemy table unavailable: ' + response.status);
  raw = Buffer.from(await response.arrayBuffer()); verifyTable(raw);
  await mkdir(new URL('./', cache), { recursive: true });
  const temp = new URL(cache.href + '.partial-' + randomUUID());
  try { await writeFile(temp, raw); await rename(temp, cache); } finally { await rm(temp, { force: true }); }
}
verifyTable(raw); assert.equal(raw.length, 10273791);
const table = JSON.parse(raw), indexRaw = await readFile(new URL('data/arkpedia-enemy-clock-source.json', root));
const index = JSON.parse(indexRaw), enemies = {};
assert.equal(index.runtimeBindingsVerified, false); assert.deepEqual(index.enabledOperators, []);
for (const id of ['enemy_1002_nsabr', 'enemy_1007_slime']) {
  assert.equal(REGULAR_ENEMIES[id], 'basic-stats-and-attacks');
  const levels = table.enemies.find(r => r.Key === id)?.Value;
  assert.ok(levels?.length && levels.every(r => r.enemyData.skills == null
    || Array.isArray(r.enemyData.skills) && r.enemyData.skills.length === 0));
  const key = `dyn/battle/prefabs/enemies/${id}.prefab`, p = index.prefabs[key]; assert.ok(p);
  const wrappers = p.clockComponents.filter(c => '_familyMask' in c.fields && '_trigger' in c.fields);
  const active = p.clockComponents.flatMap(c => ['_commonAbilities', '_generalAbilities']
    .flatMap(k => (c.fields[k] ?? []).filter(ref => ref.m_FileID !== 0 || ref.m_PathID !== '0')));
  assert.equal(wrappers.length, 0); assert.equal(active.length, 0);
  enemies[id] = { policy: REGULAR_ENEMIES[id], prefab: key, bundle: p.bundle, rootPathId: p.rootPathId,
    hierarchySha256: p.hierarchySha256, tableLevels: levels.map(r => r.level),
    declaredSkills: 0, enemyAbilityWrappers: 0, activeGeneralOrCommonAbilities: 0 };
}
// Enemies with abilities: each declared native clock is pinned with how the simulation runs it, so Closure's S3
// slow_down (server/sim/content/arkpedia-slow-down.js) reaches exactly the clocks the original lets it reach.
// The frozen EN table predates chapter 17, so these are pinned to the admitted enemy records instead.
const recordsRaw = await readFile(new URL('data/arkpedia-enemy-records.json', root)), records = JSON.parse(recordsRaw);
const LEAK_CLOCKS = {
  enemy_10201_muinf_2: 'Attack is the ordinary attack (ASPD and attack clip slowed). Its Leak Source heal is instant: no clock.',
  enemy_10203_mumag_2: 'Attack is the ordinary attack (slowed). ChargeRift (_timeMode 2, _affectedBySlowDown 0) is the Xenofungus link: timedEnemyCasts without slowDown, on world time.',
  enemy_10207_mubrut_2: 'Attack is the ordinary attack (slowed). Skill (_timeMode 0, _affectedBySlowDown 1) is the three-hit clip: leakTripleHit advances its hits and end by sourceAbilityDelta(unit, dt, true).',
  enemy_10208_mucow_2: 'Attack is the ordinary attack (slowed). Its Leak Source on death has no clock.',
  enemy_10209_mubag_2: 'It never attacks. AtkUp (_timeMode 3 on anim_duration, _affectedBySlowDown 0) and its periodic AoeDamage buff run on world time in leakDrinker; movement takes the slow_down move multiplier.',
  enemy_10211_murad: 'The Leak Source is untargetable (canTargetEnemy), so slow_down never lands on it; its world-time ray clocks are unaffected either way.',
};
const clockFields = c => ({ animKey: c.fields._animKey, timeMode: c.fields._timeMode, cooldown: c.fields._cooldown, cooldownKey: c.fields._cooldownKey, affectedBySlowDown: c.fields._affectedBySlowDown });
for (const [id, mapping] of Object.entries(LEAK_CLOCKS)) {
  assert.equal(REGULAR_ENEMIES[id], 'stats-attacks-and-features');
  const levels = Object.entries(records.enemies[id]?.levels ?? {}), record = levels.map(([, r]) => r); assert.ok(record.length);
  const skills = (record[0].skills ?? []).map(k => k.prefabKey);
  assert.ok(record.every(r => JSON.stringify((r.skills ?? []).map(k => k.prefabKey)) === JSON.stringify(skills)));
  const abilities = record[0].abilities.map(a => a.text);
  assert.ok(record.every(r => JSON.stringify(r.abilities.map(a => a.text)) === JSON.stringify(abilities)));
  const key = `dyn/battle/prefabs/enemies/${id}.prefab`, p = index.prefabs[key]; assert.ok(p);
  const clocks = p.clockComponents.filter(c => '_timeMode' in c.fields).map(clockFields);
  enemies[id] = { policy: REGULAR_ENEMIES[id], clockReview: 'chapter17-leak-kits-v1', prefab: key, bundle: p.bundle, rootPathId: p.rootPathId,
    hierarchySha256: p.hierarchySha256, recordLevels: levels.map(([level]) => Number(level)), skills, abilities, clocks, mapping };
}
const result = { schemaVersion: 1, scope: 'Regular-stage enemies whose native clocks are reviewed against slow_down: stat-only enemies with no declared skill clocks, and enemies whose ability clocks are pinned with their simulated mapping. This does not approve unadmitted enemy abilities.',
  enabledOperators: [], frameParity: false,
  policy: 'source-enemy-slow-down-clock-review-v2',
  source: { globalEnemyTable: { repository: 'Kengxxiao/ArknightsGameData_YoStar', commit, path, gitBlob: blob,
    bytes: raw.length, sha256: createHash('sha256').update(raw).digest('hex') },
    nativeTimingIndex: { path: 'data/arkpedia-enemy-clock-source.json', sha256: createHash('sha256').update(indexRaw).digest('hex') },
    enemyRecords: { path: 'data/arkpedia-enemy-records.json', sha256: createHash('sha256').update(recordsRaw).digest('hex') } }, enemies };
const output = new URL('data/arkpedia-closur-enemy-compatibility.json', root);
if (process.argv.includes('--check')) assert.deepEqual(JSON.parse(await readFile(output)), result);
else await writeJSONAtomic(output, result);
console.log('Verified current Closure S3 enemy clock boundary:', Object.keys(enemies).join(', '));
