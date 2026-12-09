// SPDX-License-Identifier: GPL-3.0-or-later
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import data from '../data/arkpedia-mvp.json' with { type: 'json' };
import proof from '../data/arkpedia-closur-enemy-compatibility.json' with { type: 'json' };
import native from '../data/arkpedia-enemy-clock-source.json' with { type: 'json' };
import { assertClosurEnemyCompatibility } from '../shared/arkpedia/closur-enemy-compatibility.js';

test('the currently admitted regular enemies have no declared enemy-ability clocks in the original prefab index', () => {
  const raw = readFileSync(new URL('../data/arkpedia-enemy-clock-source.json', import.meta.url));
  assert.equal(createHash('sha256').update(raw).digest('hex'), proof.source.nativeTimingIndex.sha256);
  assert.equal(proof.source.globalEnemyTable.commit, '57010cb5b2afea112cae57daa756b58676ba6850');
  assert.equal(proof.source.globalEnemyTable.gitBlob, 'ff07c033f8808d01d60624864cfea972402f75c5');
  assert.deepEqual(Object.keys(proof.enemies).sort(), ['enemy_1002_nsabr', 'enemy_1007_slime', 'enemy_10201_muinf_2', 'enemy_10203_mumag_2',
    'enemy_10207_mubrut_2', 'enemy_10208_mucow_2', 'enemy_10209_mubag_2', 'enemy_10211_murad']);
  for (const [id, row] of Object.entries(proof.enemies).filter(([, row]) => row.policy === 'basic-stats-and-attacks')) {
    const p = native.prefabs[row.prefab];
    assert.equal(p.rootName, id); assert.equal(p.rootPathId, row.rootPathId);
    assert.equal(p.hierarchySha256, row.hierarchySha256);
    assert.ok(p.clockComponents.every(c => !('_familyMask' in c.fields && '_trigger' in c.fields)));
    for (const c of p.clockComponents) for (const k of ['_commonAbilities', '_generalAbilities'])
      assert.ok((c.fields[k] ?? []).every(ref => ref.m_FileID === 0 && ref.m_PathID === '0'));
  }
  assert.deepEqual(proof.enabledOperators, []); assert.equal(proof.frameParity, false);
});
test('the real regular-stage snapshot passes without changing its enemies, operator coverage or source records', () => {
  const before = JSON.stringify(data); assertClosurEnemyCompatibility(data);
  assert.equal(JSON.stringify(data), before);
});
test('a practice field with no enemies needs no invented clock compatibility', () => {
  assert.doesNotThrow(() => assertClosurEnemyCompatibility({ enemies: {} }));
});
test('chapter 17 enemies with abilities pass only with the skills, abilities and native clocks that were reviewed', () => {
  const raw = readFileSync(new URL('../data/arkpedia-enemy-records.json', import.meta.url));
  assert.equal(createHash('sha256').update(raw).digest('hex'), proof.source.enemyRecords.sha256);
  const records = JSON.parse(raw).enemies;
  const reviewed = Object.entries(proof.enemies).filter(([, row]) => row.clockReview);
  assert.equal(reviewed.length, 6);
  for (const [id, row] of reviewed) {
    const p = native.prefabs[row.prefab];
    assert.equal(p.rootName, id); assert.equal(p.hierarchySha256, row.hierarchySha256);
    assert.deepEqual(row.clocks, p.clockComponents.filter(c => '_timeMode' in c.fields).map(c => ({ animKey: c.fields._animKey, timeMode: c.fields._timeMode,
      cooldown: c.fields._cooldown, cooldownKey: c.fields._cooldownKey, affectedBySlowDown: c.fields._affectedBySlowDown })));
    const level = records[id].levels[0];
    assert.doesNotThrow(() => assertClosurEnemyCompatibility({ enemies: { [id]: structuredClone(level) } }), id);
    for (const change of [r => { r.skills = [...(r.skills ?? []), { prefabKey: 'NewSkill', cooldown: 5 }]; }, r => { r.abilities = [...r.abilities, { text: 'another' }]; },
      r => { r.abilities = r.abilities.slice(1); }, r => { r.skills = { NewSkill: true }; }]) {
      const changed = structuredClone(level); change(changed);
      assert.throws(() => assertClosurEnemyCompatibility({ enemies: { [id]: changed } }), /needs native clock review for enemy abilities/, id);
    }
  }
  // Only the three-hit clip is a slowed ability clock besides ordinary attacks; the rest the simulation keeps on world time.
  const slowed = reviewed.flatMap(([id, row]) => row.clocks.filter(c => c.affectedBySlowDown === 1 && c.animKey && c.animKey !== 'Attack').map(c => `${id}:${c.animKey}`));
  assert.deepEqual(slowed, ['enemy_10207_mubrut_2:Skill']);
});
for (const id of Object.keys(proof.enemies).filter(id => proof.enemies[id].policy === 'basic-stats-and-attacks')) test(`${id}: injected skills or abilities cannot reuse the stat-only proof`, () => {
  for (const field of ['skills', 'abilities']) for (const value of [[{ prefabKey: 'NewSkill', cooldown: 5 }], { NewSkill: true }]) {
    const changed = structuredClone(data); changed.enemies[id][field] = value;
    assert.throws(() => assertClosurEnemyCompatibility(changed), /needs native clock review for enemy abilities/);
  }
});
test('a newly admitted enemy requires its own compatibility review even when its skill list is empty', () => {
  const changed = structuredClone(data); changed.enemies.enemy_future = { stats: {}, skills: [] };
  assert.throws(() => assertClosurEnemyCompatibility(changed), /needs native clock review for regular enemy: enemy_future/);
});
test('malformed enemy records cannot bypass the compatibility boundary', () => {
  for (const value of [null, [], 4, 'enemy']) {
    assert.throws(() => assertClosurEnemyCompatibility({ enemies: { enemy_1007_slime: value } }));
    assert.throws(() => assertClosurEnemyCompatibility({ enemies: value }));
  }
});
