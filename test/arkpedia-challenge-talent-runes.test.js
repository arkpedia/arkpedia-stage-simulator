// SPDX-License-Identifier: GPL-3.0-or-later
// Challenge-mode runes that scale or add to an enemy talent value (enemy_talent_blackb_mul / _add): the value
// reaches the stage record that the runtime reads, and only for the enemies that carry the key.
import test from 'node:test';
import assert from 'node:assert/strict';
import { loadContentContext, planStage } from '../tools/arkpedia/content-inventory.mjs';

const CASES = [
  ['kr-4_challenge_mode', 'enemy_1160_hvyslr_2', 'Drown.damage', 0],
  ['kr-7_challenge_mode', 'enemy_1224_dsuply_2', 'aura.ep_damage_ratio', 0.2],
  ['sv-5_challenge_mode', 'enemy_1076_bsthmr', 'aoe.attack@bsthmr_range.atk_scale', 1],
  ['se-8_challenge_mode', 'enemy_1363_spnshd', 'Summon.cnt', 4],
];

test('challenge talent runes reach the stage enemy records', async () => {
  const context = await loadContentContext();
  for (const [id, enemy, key, value] of CASES) {
    const row = await planStage(context, id, { waves: true });
    assert.deepEqual(row.blockers, [], id);
    const record = row.stage.enemies[enemy];
    assert.ok(record, `${id}: ${enemy}`);
    assert.ok(Math.abs(record.talents.bb[key] - value) < 1e-9, `${id}: ${enemy}.${key} = ${record.talents.bb[key]}`);
  }
  // KR-7's global rune names the Necrosis aura key of the plain Assimilator; the _2 variant's own key is untouched.
  const kr7 = (await planStage(context, 'kr-7_challenge_mode', { waves: true })).stage.enemies.enemy_1224_dsuply_2;
  assert.equal(kr7.talents.bb['aura.enemy_dsuply_2_t[attr_buff].atk'], 0.1);
});

test('DC-3 Challenge silences deep water damage; TB-8 Challenge scales the Whisperer charge; DV-S-1 enemy rune masks', async () => {
  const context = await loadContentContext();
  const dc3 = await planStage(context, 'dc-3_challenge_mode', { waves: true }), base = await planStage(context, 'dc-3', { waves: true });
  assert.deepEqual(dc3.blockers, []);
  assert.equal(dc3.stage.water.damage, 0);
  assert.ok(base.stage.water.damage > 0);
  assert.equal(dc3.stage.water.aspd, base.stage.water.aspd);
  assert.equal(dc3.stage.water.moveMul, base.stage.water.moveMul);
  const tb8 = await planStage(context, 'tb-8_challenge_mode', { waves: true });
  assert.deepEqual(tb8.blockers, []);
  assert.equal(tb8.stage.enemies.enemy_1088_ltsmer.skills.find(s => s.prefabKey === 'charge').bb.sp, -3);
  const dv = await planStage(context, 'dv-s-1', { waves: true });
  assert.deepEqual(dv.blockers, []);
});
