// SPDX-License-Identifier: GPL-3.0-or-later
// Writes data/arkpedia-operator-text.json: English text for operators whose simulator records are Chinese, taken from
// Arkpedia's operator records (official Global text once an operator is out there, Arkpedia's translation before that).
//   node tools/arkpedia/operator-text.mjs --data <arkpedia-data checkout> --game <English gamedata/excel folder> [--check]
import { readFile, readdir } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { isChinese } from '../../shared/arkpedia/operator-text.js';
import { skillDescriptionText } from '../../shared/arkpedia/battle-ui.js';
import { createStageLibraryLoader } from '../../shared/arkpedia/stage-library.js';
import { writeJSONAtomic } from './write-json.mjs';

const read = async path => JSON.parse(await readFile(path, 'utf8'));

const numbers = text => [...text.replace(/（[^）]*）|\([^)]*\)/g, '').matchAll(/\d+(?:\.\d+)?/g)].map(match => Number(match[0])).filter(n => n > 3);
/** Whether every larger number of the original, which rounds, is in the translation: a line paired with the wrong rank or skill is not. */
export function sameNumbers(original, english) {
  const own = numbers(english);
  return numbers(skillDescriptionText(original)).every(n => own.some(other => Math.abs(other - n) < (Number.isInteger(other) ? .11 : .51) || Math.abs(other - n / 100) < .011));
}
const RANK = /[·\s]*(VI|IV|V|I{1,3})$/;

/** English for one operator, plus what stays Chinese and why. `strings` are Arkpedia's translations of single phrases. */
export function operatorText(record, site, strings = {}) {
  const missing = [], phrases = {}, skills = {};
  const english = text => !text ? null : !isChinese(text) ? text : strings[text] && !isChinese(strings[text]) ? strings[text] : null;
  const phrase = (original, text, what, blackboard = null) => {
    if (!isChinese(original)) return;
    const fits = text && sameNumbers({ description: original, blackboard }, text), value = (fits ? english(text) : null) ?? english(original);
    if (value) phrases[original] = value; else missing.push(what);
  };
  // Hidden talents have no name in the game and none here, and Arkpedia adds roguelike-only ones after the others.
  const named = record.talents.filter(talent => !talent.isHideTalent && talent.candidates.some(candidate => candidate.name));
  named.forEach((talent, index) => {
    const own = site?.talents[index], paired = own?.rows.length === talent.candidates.length;
    // Some talents are numbered by rank ("… IV"), and the site may list each rank as a talent of its own.
    const apart = !paired && named.length === 1 && site?.talents.length === talent.candidates.length ? site.talents : null;
    const plain = own?.name.replace(/\s*Replaces.*$/, '').replace(RANK, '').trim();
    talent.candidates.forEach((candidate, at) => {
      const rank = RANK.exec(candidate.name ?? '')?.[1];
      phrase(candidate.name, plain && (rank ? `${plain} ${rank}` : talent.candidates.every(c => c.name === candidate.name) ? own.name : null), `talent ${index + 1} name`);
      phrase(candidate.description, (paired ? own.rows[at] : apart?.[at].rows[0])?.description, `talent ${index + 1} rank ${at + 1}`, candidate.blackboard);
    });
  });
  // A trait that grows with promotion has a wording per promotion on the site; the general one is the last.
  const stages = { PHASE_0: 'Base', PHASE_1: 'Elite 1', PHASE_2: 'Elite 2' };
  const trait = phase => typeof site?.trait === 'string' ? site.trait : site?.trait?.[stages[phase]] ?? Object.values(site?.trait ?? {}).at(-1);
  phrase(record.description, trait(), 'trait');
  for (const c of record.trait?.candidates ?? []) phrase(c.overrideDescripton, trait(c.unlockCondition.phase), 'trait', c.blackboard);
  record.skills.forEach((skill, index) => {
    if (!skill.levels.some(level => isChinese(level.name) || isChinese(level.description))) return;
    const own = site?.skills.skillList[index], name = english(own?.name) ?? english(skill.levels[0].name);
    const levels = skill.levels.map((level, rank) => {
      const text = own?.levels.length === skill.levels.length ? own.levels[rank].description : null;
      return (text && sameNumbers(level, text) ? english(text) : null) ?? english(level.description);
    });
    if (!name || levels.some(text => !text)) missing.push(`S${index + 1}`);
    if (name) skills[skill.skillId ?? skill.id] = { name, levels };
  });
  return { text: { skills, phrases }, missing };
}

/** The site lists modules without potential bonuses; 16-13's Mantra has one. */
const MODULE_LINES = { 场上敌人触发: 'Enemies on the field that trigger Paralysis immediately take Elemental damage equal to 170% (+10%) of Mantra’s ATK, and Paralysis has an 18% (+3%) chance not to consume a stack when triggered' };
/** Enemies that exist in one stage only and are in no English table. */
const ENEMY_NAMES = { enemy_1000_gopro_x: 'Hound (Weak)', enemy_1424_lrboom_3: 'Small Caustic Originium Slug' };
/** Summon skills that are not on the Global server yet, in Arkpedia's own wording. */
const SUMMON_SKILLS = {
  sktok_toledo: Array(10).fill({ name: 'Legend of the Conquerors', description: 'On appearing, inflicts Tremble on nearby enemies for {not_combat} seconds' }),
  sktok_mcgraf_1: [{ name: 'Structural Principle', description: '' }],
  sktok_mcgraf_2: [{ name: 'Structural Principle', description: '' }],
  sktok_mcgraf_3: Array(10).fill({ name: 'Star of Engineering',
    description: 'Charges forward and stops on hitting an enemy or high ground, dealing Physical damage equal to {atk_scale:0%} of Mechanist’s ATK to all enemies in range and inflicting 50% Weaken on nearby enemies, which gradually fades' }),
};

export async function buildOperatorText(root, data, game = null) {
  const { operators: index, tokens } = await read(join(root, 'data/arkpedia-operators.json')), source = join(data, 'source/data');
  const site = new Map(), operators = {}, missing = {};
  for (const folder of (await readdir(source)).filter(name => /^operators-\dstar$/.test(name)))
    for (const file of await readdir(join(source, folder))) if (file.endsWith('.json')) {
      const entry = await read(join(source, folder, file)); site.set(entry.internalName, entry);
    }
  const translations = await read(join(source, 'operator-translations.json'));
  for (const [id, hash] of Object.entries(index)) {
    const record = await read(join(root, 'data/arkpedia-stage-library/objects', `${hash}.json`));
    const built = operatorText(record, site.get(id), translations[id]?.strings);
    if (Object.keys(built.text.skills).length || Object.keys(built.text.phrases).length) operators[id] = built.text;
    if (built.missing.length) missing[record.name] = [...new Set(built.missing)];
  }
  // The site has no summon skills: the English game table has them, by the same skill id and rank.
  const official = game ? await read(join(game, 'skill_table.json')) : {};
  for (const [id, hash] of Object.entries(tokens)) {
    const record = await read(join(root, 'data/arkpedia-stage-library/objects', `${hash}.json`)), skills = {}, left = [];
    for (const skill of record.skills) {
      const key = skill.skillId ?? skill.id, own = official[key]?.levels ?? SUMMON_SKILLS[key];
      if (skills[key] || !skill.levels.some(level => isChinese(level.name) || isChinese(level.description))) continue;
      if (own?.length === skill.levels.length && skill.levels.every((level, rank) => sameNumbers(level, skillDescriptionText({ ...level, description: own[rank].description }))))
        skills[key] = { name: own[0].name, levels: skill.levels.map((level, rank) => skillDescriptionText({ ...level, description: own[rank].description })) };
      else left.push(key);
    }
    if (Object.keys(skills).length) operators[id] = { skills, phrases: {} };
    if (left.length) missing[`${record.name} (${id})`] = left;
  }
  // Enemy names: Global's enemy table, by the enemy's own id or by another enemy of the same original name.
  const enemyTable = await read(join(source, 'simulator/raw/enemy_database.json')), names = {}, enemies = {};
  const officialName = id => { const name = enemyTable[id]?.[0].enemyData.name.m_value; return name && !isChinese(name) ? name : null; };
  const library = await read(join(root, 'data/arkpedia-library.json')), loader = createStageLibraryLoader(async url => new Response(await readFile(join(root, String(url)))));
  for (const entry of library.stages.filter(stage => stage.mode === 'main' && stage.availability === 'available'))
  {
    const stage = await loader.load(entry);
    for (const [id, enemy] of Object.entries(stage.enemies ?? {})) if (isChinese(enemy.name)) (names[enemy.name] ??= new Set()).add(id);
    // A stage's own operator may wear a module, whose trait and talent then replace the operator's.
    for (const { build, module } of stage.waveProgram?.predefined?.entries ?? []) if (module && isChinese(module.name)) {
      const stages = site.get(build.id)?.modules.find(own => own.moduleId === module.id)?.stages ?? [], top = stages[module.stage - 1];
      const { phrases } = operators[build.id] ??= { skills: {}, phrases: {} };
      for (const [original, text] of [[module.trait, stages[0]?.effectText], [module.talent?.name, top?.effectLabel.replace(/ improved$/, '')], [module.talent?.description, top?.effectText]]) {
        if (!isChinese(original)) continue;
        const line = [text, MODULE_LINES[original.slice(0, 6)]].find(line => line && !isChinese(line) && sameNumbers({ description: original }, line));
        if (line) phrases[original] = line; else missing[`${module.name} (${entry.id})`] = [original.slice(0, 60)];
      }
    }
  }
  for (const [name, ids] of Object.entries(names)) for (const id of ids) {
    const english = officialName(id) ?? officialName(id.replace(/_a$/, '')) ?? [...ids].map(officialName).find(Boolean) ?? ENEMY_NAMES[id];
    if (english) enemies[id] = english; else missing[`${name} (${id})`] = ['name'];
  }
  const commit = execFileSync('git', ['-C', data, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
  return { file: { schemaVersion: 1, source: { repository: 'arkpedia/arkpedia-data', commit }, operators, enemies }, missing };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const root = resolve(new URL('../..', import.meta.url).pathname), value = flag => process.argv[process.argv.indexOf(flag) + 1];
  if (!process.argv.includes('--data') || !process.argv.includes('--game')) throw Error('Pass --data <arkpedia-data checkout> and --game <English gamedata/excel folder>');
  const { file, missing } = await buildOperatorText(root, resolve(value('--data')), resolve(value('--game'))), path = join(root, 'data/arkpedia-operator-text.json');
  if (process.argv.includes('--check')) {
    const saved = await read(path);
    if (JSON.stringify([saved.operators, saved.enemies]) !== JSON.stringify([file.operators, file.enemies])) throw Error('Operator text is stale; run npm run content:operator-text');
  } else await writeJSONAtomic(path, file, { space: 0 });
  console.log(JSON.stringify({ operators: Object.keys(file.operators).length, bytes: JSON.stringify(file).length, missing }, null, 1));
}
