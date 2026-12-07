#!/usr/bin/env node
// SPDX-License-Identifier: GPL-3.0-or-later
// Player modules (uniequip) for every operator in data/arkpedia-mvp.json, from the pinned game tables.
//
// Usage: node tools/arkpedia/extract-player-modules.mjs --tables <dir> --slots <arkpedia data/game-account-map.json> [--check]
//   <dir> holds cn-uniequip_table.json, cn-battle_equip_table.json, en-uniequip_table.json, en-battle_equip_table.json
//   fetched from the commits pinned below (their SHA-256 is checked).
//
// Numbers come from the CN tables (every module, the same values on every server); English names from the Global
// tables where Global has the module. `slots` is the order an Arkpedia account export numbers an operator's modules
// in (its `modules: {slot: stage}`): the site's game-account map, which numbers them as the operator record lists them
// (not by release, not strictly X/Y/Δ). Modules the map does not list yet follow in type order.
//
// Per stage the output keeps the attribute bonuses and, per part, the talent or trait candidates with their
// blackboards. Whether a part's behaviour is simulated is decided at runtime (shared/arkpedia/player-modules.js).
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';

const args = Object.fromEntries(process.argv.slice(2).reduce((acc, a, i, all) => {
  if (a.startsWith('--')) acc.push([a.slice(2), all[i + 1] && !all[i + 1].startsWith('--') ? all[i + 1] : true]);
  return acc;
}, []));
if (!args.tables || !args.slots) throw Error('--tables <dir> and --slots <game-account-map.json> are required');
const ROOT = new URL('../../', import.meta.url), OUT = new URL('data/arkpedia-player-modules.json', ROOT);

const SOURCES = {
  cn: { repository: 'Kengxxiao/ArknightsGameData', commit: 'a4a8be6de10f69f96490c0d3e7282759b8b0941c', dir: 'zh_CN',
    sha256: { uniequip_table: '337eefbd84208a7f1ec7', battle_equip_table: '9442f13c6266e31e0fdf' } },
  en: { repository: 'Kengxxiao/ArknightsGameData_YoStar', commit: '57010cb5b2afea112cae57daa756b58676ba6850', dir: 'en_US',
    sha256: { uniequip_table: 'eb28f9bd4336d01d0b5f', battle_equip_table: '589d7b280d0848fdc927' } },
};
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const tables = {}, sourceFiles = {};
for (const [server, source] of Object.entries(SOURCES)) for (const name of Object.keys(source.sha256)) {
  const bytes = readFileSync(new URL(`${server}-${name}.json`, new URL(`${args.tables.replace(/\/?$/, '/')}`, `file://${process.cwd()}/`)));
  const digest = sha(bytes);
  if (!digest.startsWith(source.sha256[name])) throw Error(`${server} ${name}: SHA-256 ${digest} is not the pinned table`);
  tables[`${server}:${name}`] = JSON.parse(bytes);
  (sourceFiles[server] ??= { repository: source.repository, commit: source.commit, files: {} }).files[name] =
    { path: `${source.dir}/gamedata/excel/${name}.json`, sha256: digest };
}
const slotBytes = readFileSync(args.slots), slotMap = JSON.parse(slotBytes).chars;
const mvp = JSON.parse(readFileSync(new URL('data/arkpedia-mvp.json', ROOT)));
const uni = tables['cn:uniequip_table'], battle = tables['cn:battle_equip_table'], enUni = tables['en:uniequip_table'];

const ATTRIBUTES = { max_hp: 'maxHp', atk: 'atk', def: 'def', attack_speed: 'attackSpeed', magic_resistance: 'magicResistance',
  cost: 'cost', respawn_time: 'respawnTime', block_cnt: 'blockCnt', base_attack_time: 'baseAttackTime' };
const TYPE_ORDER = ['X', 'Y', 'A', 'D', 'B'];
const board = rows => (rows ?? []).map(r => ({ key: r.key, value: r.value, ...(r.valueStr != null ? { valueStr: r.valueStr } : {}) }));
const unlock = c => ({ phase: c.unlockCondition?.phase ?? 'PHASE_2', level: c.unlockCondition?.level ?? 1 });

function part(p) {
  const out = { target: p.target, resKey: p.resKey, ...(p.isToken ? { isToken: true } : {}),
    ...(p.validInGameTag ? { validInGameTag: p.validInGameTag } : {}), ...(p.validInMapTag ? { validInMapTag: p.validInMapTag } : {}) };
  const talents = p.addOrOverrideTalentDataBundle?.candidates, traits = p.overrideTraitDataBundle?.candidates;
  if (talents?.length) out.talents = talents.map(c => ({ talentIndex: c.talentIndex, unlockCondition: unlock(c),
    requiredPotentialRank: c.requiredPotentialRank ?? 0, prefabKey: c.prefabKey ?? null, ...(c.isHideTalent ? { hidden: true } : {}),
    ...(c.tokenKey ? { tokenKey: c.tokenKey } : {}), ...(c.rangeId ? { rangeId: c.rangeId } : {}), blackboard: board(c.blackboard) }));
  if (traits?.length) out.traits = traits.map(c => ({ unlockCondition: unlock(c), requiredPotentialRank: c.requiredPotentialRank ?? 0,
    prefabKey: c.prefabKey ?? null, ...(c.rangeId ? { rangeId: c.rangeId } : {}), blackboard: board(c.blackboard) }));
  return out;
}

const operators = {}, problems = [];
for (const id of Object.keys(mvp.operators).sort()) {
  const owned = (uni.charEquip[id] ?? []).filter(e => !e.startsWith('uniequip_001') && battle[e]);
  if (!owned.length) continue;
  const mapped = Object.entries(slotMap[id]?.modules ?? {}).sort((a, b) => a[1] - b[1]).map(([e]) => e);
  for (const e of mapped) if (!owned.includes(e)) problems.push(`${id}: the account map's ${e} is not in the module tables`);
  const rest = owned.filter(e => !mapped.includes(e))
    .sort((a, b) => TYPE_ORDER.indexOf(uni.equipDict[a].typeName2) - TYPE_ORDER.indexOf(uni.equipDict[b].typeName2));
  const slots = [...mapped, ...rest], modules = {};
  for (const e of slots) {
    const row = uni.equipDict[e], phases = battle[e].phases;
    if (row.unlockEvolvePhase !== 'PHASE_2') problems.push(`${e}: unlocks at ${row.unlockEvolvePhase}`);
    modules[e] = {
      code: `${row.typeName1}-${row.typeName2}`, name: enUni.equipDict[e]?.uniEquipName ?? row.uniEquipName,
      ...(enUni.equipDict[e] ? {} : { global: false }), unlockLevel: row.unlockLevel, maxStage: phases.length,
      phases: phases.map(ph => {
        const attributes = {};
        for (const { key, value } of ph.attributeBlackboard ?? []) {
          if (!ATTRIBUTES[key]) { problems.push(`${e}: unknown attribute ${key}`); continue; }
          attributes[ATTRIBUTES[key]] = (attributes[ATTRIBUTES[key]] ?? 0) + value;
        }
        const tokenAttributes = Object.keys(ph.tokenAttributeBlackboard ?? {}).length ? ph.tokenAttributeBlackboard : undefined;
        return { attributes, ...(tokenAttributes ? { tokenAttributes } : {}), parts: ph.parts.filter(p => p.target !== 'DISPLAY').map(part) };
      }),
    };
  }
  operators[id] = { slots, modules };
}
if (problems.length) throw Error(`Module tables do not line up:\n${problems.join('\n')}`);

const result = {
  schemaVersion: 1,
  scope: 'Player modules of the operators in data/arkpedia-mvp.json: attribute bonuses and talent/trait part candidates per stage.',
  sources: { ...sourceFiles, slots: { path: 'arkpedia data/game-account-map.json', sha256: sha(slotBytes) } },
  operators,
};
const text = JSON.stringify(result) + '\n';
if (args.check) {
  if (readFileSync(OUT, 'utf8') !== text) throw Error('player modules differ');
  console.log('player modules match');
} else {
  writeFileSync(OUT, text);
  console.log(`${Object.keys(operators).length} operators, ${Object.values(operators).reduce((n, o) => n + o.slots.length, 0)} modules, ${(text.length / 1024).toFixed(0)} KiB`);
}
