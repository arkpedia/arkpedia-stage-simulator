// SPDX-License-Identifier: GPL-3.0-or-later
// Every behaviour that names a pose, a phase or an effect plays a real stage here. What it names must be what the client calls
// it, and the enemy must go through the phases listed. A new behaviour that names something needs a row (test below).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import { playStage, present, strike } from './helpers/enemyStage.js';
import { spawnCarapace } from '../server/sim/content/arkpedia-stage-carapaces.js';

/** Fells the enemies of a stage as they come, but for one. */
const alone = id => battle => { for (const e of battle.enemies) if (e.alive && !e.hidden && e.defId !== id) battle.kill(e, null); };
/** Blows of Arts damage that each break one layer of a barrier, a second apart. */
const layers = pattern => (battle, once) => {
  for (const e of battle.enemies) if (pattern.test(e.defId) && e.alive && !e.hidden) {
    e.mem.met ??= battle.time;
    for (const nth of [1, 2, 3]) if (battle.time > e.mem.met + nth) once(`${e.id}:${nth}`, () => {
      const layer = e.buffs.find(buff => buff.shieldTypes)?.shield; if (layer) battle.dealDamage(null, e, { amount: layer / (1 - Math.min(95, e.s.res) / 100), type: 'arts', isAttack: false });
    });
  }
};
const ROWS = {
  'enemies.js': [{ stage: '12-10', until: 76, phases: { enemy_1317_wdexg: ['range'] } }],
  'arkpedia-enemy-transforms.js': [{ stage: '9-10', until: 14, kills: [[1, 'enemy_1172_dugago']], phases: { enemy_1172_dugago: ['Stone', 'Fly'] } }],
  'arkpedia-enemy-prisoner.js': [{ stage: 'mb-4', until: 74, phases: { enemy_1117_liiprr: ['Default', 'R', 'L'] } }],
  'arkpedia-enemy-jesselton.js': [{ stage: 'mb-8', until: 9, kills: [[4, 'enemy_1516_jakill']], phases: { enemy_1516_jakill: ['R'] } }],
  'arkpedia-enemy-builtins.js': [{ stage: 'dh-6', until: 72, phases: { enemy_1158_divman: ['Swim', 'Default'] } }],
  'arkpedia-enemy-pulse.js': [{ stage: '7-11', until: 120, phases: { enemy_1084_sotidm_3: ['Magic'], enemy_1085_sotiwz_3: ['Rage'] } }],
  'arkpedia-enemy-ammo.js': [{ stage: 'fd-3', until: 44, phases: { enemy_1214_mtrmgc: ['FireShot', 'Default'] } }],
  'arkpedia-enemy-flamechaser.js': [{ stage: 'fc-2', until: 18, kills: [[5, 'enemy_1288_duskls']], phases: { enemy_1288_duskls: ['Prop', 'Default'] } }],
  'arkpedia-enemy-sarkaz-alarm.js': [{ stage: 'aw-8', until: 3, phases: { enemy_1074_dbskar: ['Normal'] }, each: (battle, once) => { const e = present(battle, 'enemy_1074_dbskar'); if (e && battle.time > 2) once('hurt', () => strike(battle, e, .05)); } }],
  'arkpedia-enemy-barriers.js': [{ stage: 'cb-10', until: 81, each: layers(/emouse|mousek/), phases: { enemy_1509_mousek: ['NoShield'], enemy_1060_emouse: ['SpeedUp'] } }],
  'arkpedia-enemy-basic-effects.js': [{ stage: 'bh-6', until: 90, block: 'enemy_1103_wdkght_2', each: alone('enemy_1103_wdkght_2'), phases: { enemy_1103_wdkght_2: ['Rage'] } }],
  'arkpedia-enemy-devour.js': [{ stage: '11-15', until: 30, block: 'enemy_1271_nhkodo', phases: { enemy_1271_nhkodo: ['S1'] } }],
  'arkpedia-enemy-ink.js': [{ stage: 'ta-6', until: 79, phases: { enemy_10169_tjgtsz: ['1'] } }],
  'arkpedia-enemy-programmed-projectiles.js': [{ stage: 'is-tr-1', until: 101, phases: { enemy_1278_sgbow: ['VG', 'Default'] } }],
  'arkpedia-enemy-phantom-midbosses.js': [{ stage: 'isw-df_level_obt_roguelike_ro1_level_rogue1_b-4', until: 42, block: 'enemy_2013_csbot', phases: { enemy_2013_csbot: ['Default', 'Combat'] } },
    { stage: 'isw-df_level_obt_roguelike_ro1_level_rogue1_b-2', until: 128, block: 'enemy_2004_balloon', phases: { enemy_2004_balloon: ['Fly', 'Default'] } }],
  'arkpedia-enemy-wine.js': [{ stage: 'dc-s-2', until: 60, block: 'enemy_1207_sfji', guard: 'char_107_liskam', phases: { enemy_1207_sfji: ['Default'] } }],
  'arkpedia-enemy-infantry.js': [{ stage: 'wd-4', until: 60, block: 'enemy_1143_merrpg', phases: { enemy_1143_merrpg: ['Melee'] } }],
  'arkpedia-enemy-mudrock.js': [{ stage: 'tw-8', until: 190, block: 'enemy_1511_mdrock', phases: { enemy_1511_mdrock: ['Tier 1', 'Tier 2', 'Tier 3', 'Tier 4', 'Tier 5'] } }],
  'arkpedia-enemy-directional.js': [{ stage: 'isw-no_level_obt_roguelike_ro4_level_rogue4_2-1', until: 210, seed: 17, phases: { enemy_2085_skzjxd: ['Shield_Back', 'Shield'] } }],
  'arkpedia-enemy-epoch-guard.js': [{ stage: 'isw-no_level_obt_roguelike_ro4_level_rogue4_2-2', until: 179, phases: { enemy_2064_skzwdd: ['M1', 'Default'] }, each: battle => {
    if (!present(battle, 'enemy_2064_skzwdd')) return;
    if (battle.time < 178) for (const nth of [1, 2]) battle.stageRewardDevices.activate(`trap_760_skztzs#${nth}`);
    else for (const u of battle.units) if (u.alive && u.mem.stageRewardAlias?.startsWith('trap_760')) battle.kill(u);
  } }],
  'arkpedia-enemy-herald.js': [{ stage: 'bp-ex-3', until: 6, phases: { enemy_1438_dspred_2: ['1'] }, each: (battle, once) => {
    const e = present(battle, 'enemy_1438_dspred_2'); if (e && battle.time > 2) once('grow', () => [[0, -1], [0, 1], [1, 0], [-1, 0], [0, 0]].forEach(([r, c]) => spawnCarapace(battle, Math.round(e.y) + r, Math.round(e.x) + c)));
  } }],
  'arkpedia-enemy-wealth.js': [{ stage: 'level_crisis_v2_05-01', until: 138, contracts: ['frog_hidden_1'], block: 'enemy_10058_cjfrog', phases: { enemy_10058_cjfrog: ['Default', 'Melee'] } }],
  'arkpedia-enemy-manfred.js': [{ stage: 'h10-2_adverse_environment', until: 38, kills: [[11, 'enemy_1528_manfri']], phases: { enemy_1528_manfri: ['Pose', 'Reborn'] } }],
  'arkpedia-enemy-norport-identity.js': [{ stage: '12-16', until: 5, phases: { enemy_1314_wdnjd: ['EnemyMode'] } }],
  'arkpedia-enemy-damazti.js': [{ stage: '12-20', until: 13, phases: { enemy_1542_wdslm: ['P1'] }, each: (battle, once) => { const e = present(battle, 'enemy_1542_wdslm'); if (e && battle.time > 5) once('found', () => void e.mem.norportIdentity.forceReveal()); if (e && battle.time > 8) once('hurt', () => strike(battle, e, .6)); } }],
  'arkpedia-enemy-boneguard.js': [{ stage: '13-18', until: 22, kills: [[5, 'enemy_1365_spnwiz']], phases: { enemy_1365_spnwiz: ['Default', 'Ghost'] } }],
  'arkpedia-enemy-patriot.js': [{ stage: 'h7-4', until: 40, kills: [[1, 'enemy_1506_patrt']], phases: { enemy_1506_patrt: ['Rage'] } }],
  'arkpedia-enemy-theresa.js': [{ stage: '14-21', until: 30, kills: [[1, 'enemy_1554_lrtsia'], [16, 'enemy_1554_lrtsia']], phases: { enemy_1554_lrtsia: ['Default', 'Reborn', 's1', 's2'] } }],
  'arkpedia-enemy-wintersscar.js': [{ stage: '6-16', until: 14, kills: [[1, 'enemy_1510_frstar2']], phases: { enemy_1510_frstar2: ['Reborn'] } }],
  'arkpedia-enemy-mandragora.js': [{ stage: '9-19', until: 75, kills: [[64, 'enemy_1523_mandra']], phases: { enemy_1523_mandra: ['P1', 'P2'] } }],
  'arkpedia-enemy-mephisto.js': [{ stage: 'h8-3', until: 40, kills: [[1, 'enemy_1514_smephi'], [30, 'enemy_1514_smephi']], phases: { enemy_1514_smephi: ['Shield', 'Rage'] } }],
  'arkpedia-enemy-black-snake.js': [{ stage: 'jt8-3', until: 62, kills: [[1, 'enemy_1515_bsnake'], [55, 'enemy_1515_bsnake']], phases: { enemy_1515_bsnake: ['Default', 'ScreenAttack', 'Reborn', 'FinalScreenAttack'] } }],
  'arkpedia-enemy-prts-source.js': [{ stage: '15-20', until: 80, kills: [[17, 'enemy_1565_mpprme']], phases: { enemy_1565_mpprme: ['Reborn', 'Normal_P2'], enemy_1564_mpprts: ['Dizzy'] } }],
  'arkpedia-enemy-abnormal.js': [{ stage: '16-16', until: 36, phases: { enemy_10126_rkbomb_2: ['M1'] } }],
  'arkpedia-enemy-mirbst.js': [{ stage: '16-12', until: 30, kills: [[6, 'enemy_1571_mirbst']], phases: { enemy_1571_mirbst: ['M1', 'M2'] } }],
  'arkpedia-enemy-folchr.js': [{ stage: '16-16', until: 146, kills: [[141, 'enemy_1572_folchr']], phases: { enemy_1572_folchr: ['M1', 'M2'] } }],
  'arkpedia-enemy-leak.js': [{ stage: '17-11', until: 114, phases: { enemy_10205_mufly: ['S1', 'S2'], enemy_10207_mubrut: ['S1'], enemy_10211_murad: ['Default', 'S1'] } }, { stage: '17-16', until: 140, phases: {} }],
  'arkpedia-enemy-emperors-blade.js': [{ stage: 'dc-8', until: 190, kills: [[179, 'enemy_1520_empgrd']], phases: { enemy_1520_empgrd: ['Reborn'] } }],
  'arkpedia-enemy-awaken.js': [{ stage: 'dv-8', until: 14, kills: [[1, 'enemy_1531_bbrain']], phases: { enemy_1531_bbrain: ['S2'] } }],
  'arkpedia-enemy-the-leader.js': [{ stage: 'fc-8', until: 72, kills: [[64, 'enemy_1536_ncrmcr']], phases: { enemy_1536_ncrmcr: ['Reborn'] } }],
  'arkpedia-enemy-andoain.js': [{ stage: 'fd-8', until: 12, kills: [[4, 'enemy_1527_martyr']], phases: { enemy_1527_martyr: ['M2'] } }],
  'arkpedia-enemy-ascalon.js': [{ stage: '15-2', until: 90, phases: {} }],
  'arkpedia-enemy-sorrow.js': [{ stage: '14-22', until: 40, kills: [[21, 'enemy_3007_lrssia']], phases: { enemy_3007_lrssia: ['s1', 's2'] } }],
  'arkpedia-enemy-broken-blade.js': [{ stage: '16-9', until: 45, phases: {} }],
};
test('every behaviour that names something has a stage here', async () => {
  const folder = new URL('../server/sim/content/', import.meta.url), naming = [];
  for (const file of await readdir(folder)) if (file.endsWith('.js') && !['arkpedia-enemy-presentation.js', 'arkpedia-enemy-timed-casts.js'].includes(file)
    && /enemy-presentation\.js|ability: '[A-Za-z]/.test(await readFile(new URL(file, folder), 'utf8'))) naming.push(file);
  assert.deepEqual(naming.sort(), Object.keys(ROWS).sort());
});
for (const [file, rows] of Object.entries(ROWS)) for (const row of rows) test(`${file}: ${row.stage}`, async () => {
  const { battle, phases, wrong } = await playStage(row);
  if (process.env.PHASES) console.log(file, row.stage, JSON.stringify(Object.fromEntries(phases)));
  assert.ok(phases.size, 'the stage shows the behaviour'); assert.deepEqual(wrong, []); assert.deepEqual(battle.errors, []);
  for (const [id, expected] of Object.entries(row.phases)) assert.deepEqual(expected.filter(phase => !phases.get(id)?.includes(phase)), [], `${id} went through ${phases.get(id)}`);
});
