// SPDX-License-Identifier: GPL-3.0-or-later
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { compileStageRules } from '../shared/arkpedia/stage-rules.js';
import { parseStrategicParam, strategicParam, strategicSets, strategicSetKey, strategicRunes } from '../shared/arkpedia/strategic-simulation.js';
import { loadStageRuleReceipt } from '../tools/arkpedia/stage-rule-storage.mjs';
import { readOriginalLevel } from '../tools/arkpedia/original-level.mjs';
import { validateStageLibrary } from '../shared/arkpedia/stage-library.js';

const root = fileURLToPath(new URL('..', import.meta.url));
const library = JSON.parse(await readFile(new URL('../data/arkpedia-library.json', import.meta.url), 'utf8'));
const text = JSON.parse(await readFile(new URL('../data/arkpedia-strategic-simulation.json', import.meta.url), 'utf8'));
const six = { slug: 'x_six_star', id: 'main_x#s', variant: { kind: 'six_star', of_stage_id: 'main_x', shares_parent_level_file: true } };
const rune = (key, mask, bb) => ({ difficultyMask: mask, key, professionMask: 1023, buildableMask: 'ALL',
  blackboard: Object.entries(bb).map(([k, v]) => typeof v === 'string' ? { key: k, value: 0, valueStr: v } : { key: k, value: v, valueStr: null }) });

test('one condition per level: 8 sets, the URL form, and refusals', () => {
  assert.equal(strategicSets().length, 8);
  assert.deepEqual(parseStrategicParam('2b,1a'), ['rune_level1_1', 'rune_level2_2']);
  assert.equal(strategicParam(['rune_level2_2', 'rune_level1_1']), '1a,2b');
  assert.deepEqual(parseStrategicParam(''), []);
  for (const bad of ['1a,1b', '3a', '1a,1a', 'x']) assert.throws(() => parseStrategicParam(bad));
  assert.equal(strategicSetKey(['rune_level2_1', 'rune_level1_2']), 'rune_level1_2+rune_level2_1');
});

test('add_other_rune_blackb (decoded): adds to every active rune of that alias, only keys it has, selectors ignored', () => {
  const base = [rune('enemy_attribute_mul', 'SIX_STAR', { atk: 1.1, def: 1.1, max_hp: 1.2, rune_alias: 'sixstar_basic_attribute' }),
    rune('char_attribute_mul', 'SIX_STAR', { max_hp: 0.8, rune_alias: 'sixstar_basic_attribute' })];
  const add = k => rune('add_other_rune_blackb', 'SIX_STAR', { atk: 0.1, def: 0.1, max_hp: 0.2, rune_alias: 'sixstar_basic_attribute', enemy: 'enemy_nobody', six_star_rune_alias: k });
  const compiled = compileStageRules(six, { schemaVersion: 1, stageId: six.id, parentStageId: 'main_x',
    source: { commit: 'a'.repeat(40), sha256: 'b'.repeat(64), path: 'zh_CN/gamedata/levels/obt/main/level_main_x.json', stageTable: { stageId: 'main_x', levelId: 'Obt/Main/level_main_x' } },
    runes: [...base, add('rune_level1_1'), add('rune_level2_1')] });
  // Two conditions: enemies x1.3 ATK/DEF, x1.6 HP; the operators' x0.8 HP shares the alias and becomes x1.2.
  assert.deepEqual(compiled.enemies, { atk: 1.3, def: 1.3, maxHp: 1.6 });
  assert.deepEqual(compiled.characterAttributes.map(a => a.multipliers), [{ maxHp: 1.2 }]);
  const json = JSON.stringify(compiled);
  assert.ok(!json.includes('six_star_rune_alias'));
});

test('15-10: condition 1a bans Guards and raises the basic multipliers; the library carries its compiled sets', async () => {
  const { receipt } = await loadStageRuleReceipt(root, '15-10_six_star'), { level } = await readOriginalLevel(root, receipt);
  const src = { slug: '15-10_six_star', id: receipt.stageId, variant: { kind: 'six_star', of_stage_id: receipt.parentStageId, shares_parent_level_file: true } };
  const plain = compileStageRules(src, receipt), one = compileStageRules(src, { ...receipt, runes: [...receipt.runes, ...strategicRunes(level, ['rune_level1_1'])] });
  assert.equal(plain.battle.excluded_profession_mask, undefined);
  assert.equal(one.battle.excluded_profession_mask, 1, 'Guards (WARRIOR) excluded');
  assert.deepEqual([plain.enemies.atk, plain.enemies.maxHp, one.enemies.atk, one.enemies.maxHp], [1.1, 1.2, 1.2, 1.4]);
  assert.ok(Math.abs(one.enemies.def - 1.2 * 1.3) < 1e-9, 'the stage own x1.3 DEF still multiplies');
  const entry = library.stages.find(s => s.id === '15-10_six_star');
  validateStageLibrary(library);
  assert.equal(entry.strategic.condition.text, text.stages['15-10_six_star'].condition.text);
  assert.ok(entry.strategic.sets.rune_level1_1.bundle && entry.strategic.sets.rune_level1_2.bundle);
});

test('the enemy-side Strategic Simulation buffs: reviewed, compiled with their lists', async () => {
  const { nativeStageRuleReviewed } = await import('../shared/arkpedia/stage-native-rules.js');
  for (const key of ['enemy_attr_up_no_enemy_in_range', 'enemy_period_hp_recover', 'enemy_damage_scale_filter_hp_ratio[out]']) assert.ok(nativeStageRuleReviewed(key), key);
  const compiled = async (slug, key) => {
    const { receipt } = await loadStageRuleReceipt(root, slug), { level } = await readOriginalLevel(root, receipt);
    const src = { slug, id: receipt.stageId, variant: { kind: 'six_star', of_stage_id: receipt.parentStageId, shares_parent_level_file: true } };
    return compileStageRules(src, { ...receipt, runes: [...receipt.runes, ...strategicRunes(level, [key])] });
  };
  assert.deepEqual((await compiled('15-10_six_star', 'rune_level2_1')).enemyVerifyBuffs,
    [{ kind: 'isolationAtk', enemies: ['enemy_10079_mpmage'], atk: 0.5, radius: 1.5, interval: 0.3 }]);
  const iso = (await compiled('15-14_six_star', 'rune_level2_2')).enemyVerifyBuffs[0];
  assert.deepEqual([iso.exclude, iso.chars.length], [['enemy_10072_mpprhd', 'enemy_1564_mpprts'], 6]);
  assert.deepEqual((await compiled('15-12_six_star', 'rune_level2_2')).enemyVerifyBuffs,
    [{ kind: 'periodicHeal', enemies: ['enemy_10076_mpgrou', 'enemy_10076_mpgrou_2'], chars: ['trap_231_mpgrou', 'trap_232_mpgroub'], ratio: 0.1, interval: 5 }]);
  assert.deepEqual((await compiled('15-7_six_star', 'rune_level2_1')).enemyVerifyBuffs, [{ kind: 'lowHpDamage', ratio: 0.5, scale: 1.3 }]);
  assert.deepEqual((await compiled('15-12_six_star', 'rune_level1_2')).prtsStaticRange, { trap_231_mpgrou: 3, trap_232_mpgroub: 3 });
  assert.equal((await compiled('15-12_six_star', 'rune_level1_1')).enemyVerifyBuffs, undefined);
});

test('every Strategic Simulation condition and pair builds', () => {
  const unbuilt = library.stages.flatMap(s => Object.entries(s.strategic?.sets ?? {}).filter(([, v]) => !v.bundle).map(([k, v]) => `${s.id} ${k}: ${v.reason}`));
  assert.deepEqual(unbuilt, []);
});
