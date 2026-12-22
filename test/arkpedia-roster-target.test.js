// SPDX-License-Identifier: GPL-3.0-or-later
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { LATER_CN_OPERATORS } from '../shared/arkpedia/later-cn-operators.js';
import target from '../data/arkpedia-roster-target.json' with { type: 'json' };
import coverage from '../data/arkpedia-coverage.json' with { type: 'json' };
import data from '../data/arkpedia-mvp.json' with { type: 'json' };
import { earlierRoster, rosterTargetFor } from '../tools/arkpedia/roster-target.mjs';
test('full target includes both Amiya alternate forms and all playable records while Global scope stays explicit', () => {
  assert.equal(target.summary.operatorForms, target.operators.length);
  assert.equal(target.summary.operators + target.summary.additionalAmiyaForms, target.summary.operatorForms);
  assert.deepEqual(target.operators.filter(o => o.alternateFormOf).map(o => o.id), ['char_1001_amiya2', 'char_1037_amiya3']);
  const ids = new Set(target.operators.map(o => o.id)); assert.equal(ids.size, target.operators.length);
  for (const id of Object.keys(data.operators)) assert.ok(ids.has(id), id);
  assert.equal(coverage.fullRosterTarget.playableOperatorForms + coverage.fullRosterTarget.remainingOperatorForms, target.summary.operatorForms);
  const reviewedCN = Object.values(data.operatorSourceChannels ?? {}).filter(channel => channel === 'cn').length;
  assert.equal(coverage.fullRosterTarget.remainingOutsideGlobalSnapshot, 67 - reviewedCN);
  assert.deepEqual(coverage.globalAlternateForms.forms,
    [{ id: 'char_1001_amiya2', playable: true }, { id: 'char_1037_amiya3', playable: true }]);
  assert.ok(coverage.scope.includes('Global')); assert.match(target.source.commit, /^[a-f0-9]{40}$/);
  for (const table of target.source.tables) assert.match(table.sha256, /^[a-f0-9]{64}$/);
});
test('roster target excludes inaccessible characters and tokens and refuses unknown alternate-form owners', () => {
  const op = { name: 'Example', isNotObtainable: false, profession: 'CASTER', rarity: 'TIER_5', skills: [{ skillId: 'skill' }] };
  const report = rosterTargetFor({ characters: { char_example: op, char_npc: { ...op, isNotObtainable: true }, token_example: op,
    char_trap: { ...op, profession: 'TRAP' } }, patchCharacters: { char_1001_amiya2: op }, source: {} });
  assert.equal(report.summary.operators, 1); assert.equal(report.summary.operatorForms, 2);
  assert.throws(() => rosterTargetFor({ characters: {}, patchCharacters: { char_unknown: op }, source: {} }), /alternate-form/);
});
test('the later CN client only added operators: without them the roster is byte for byte the one of the first CN candidate', () => {
  const before = earlierRoster(target);
  assert.equal(createHash('sha256').update(JSON.stringify(before, null, 2) + '\n').digest('hex'),
    '8beb93ebee7f0085d779096958cb7c9f1fc455d97d713db57915becfd02988d2');
  assert.notEqual(target.source.commit, before.source.commit);
  assert.equal(before.operators.length + target.earlier.added.length, target.operators.length);
  for (const id of Object.keys(LATER_CN_OPERATORS)) assert.ok(target.earlier.added.includes(id), id);
  for (const earlier of [undefined, {}, { ...target.earlier, added: ['char_unknown'] }, { ...target.earlier, added: [...target.earlier.added, target.earlier.added[0]] }])
    assert.throws(() => earlierRoster({ ...target, earlier }), /earlier revision/);
});
