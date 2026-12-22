// SPDX-License-Identifier: GPL-3.0-or-later
// English text shown for operators whose simulator records are Chinese.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createOperatorText, isChinese, loadOperatorText } from '../shared/arkpedia/operator-text.js';
import { createStageLibraryLoader } from '../shared/arkpedia/stage-library.js';
import { operatorText, sameNumbers } from '../tools/arkpedia/operator-text.mjs';

const read = async path => JSON.parse(await readFile(new URL(`../data/${path}`, import.meta.url)));
const file = await read('arkpedia-operator-text.json'), index = await read('arkpedia-operators.json'), text = createOperatorText(file);

test('no operator or summon shows Chinese skill, trait or talent text', async () => {
  const chinese = [];
  let seen = 0;
  for (const [kind, hashes] of [['operator', index.operators], ['summon', index.tokens]]) for (const [id, hash] of Object.entries(hashes)) {
    const record = await read(`arkpedia-stage-library/objects/${hash}.json`);
    const shown = record.skills.flatMap(skill => skill.levels.map((level, rank) => text.skillLevel(id, skill.skillId ?? skill.id, rank + 1, level)));
    if (kind === 'operator') shown.push(text.passage(id, record), ...record.talents.filter(talent => !talent.isHideTalent).flatMap(talent => talent.candidates.map(c => text.passage(id, c))),
      ...(record.trait?.candidates ?? []).map(c => text.passage(id, { description: c.overrideDescripton })));
    seen += shown.length;
    if (shown.some(entry => isChinese(entry.name) || isChinese(entry.description))) chinese.push(`${record.name} (${id})`);
  }
  assert.deepEqual(chinese, [], 'run npm run content:operator-text');
  assert.ok(seen > 10000);
});

test('no story enemy and no operator a stage brings along keeps a Chinese name or text', async () => {
  const { stages } = await read('arkpedia-library.json'), chinese = new Set();
  const loader = createStageLibraryLoader(async url => new Response(await readFile(new URL(`../${String(url).replace(/^\//, '')}`, import.meta.url))));
  for (const entry of stages.filter(stage => stage.mode === 'main' && stage.availability === 'available')) {
    const stage = await loader.load(entry);
    for (const [id, enemy] of Object.entries(stage.enemies ?? {})) if (isChinese(text.enemyName(id, enemy.name))) chinese.add(id);
    for (const { build, module } of stage.waveProgram?.predefined?.entries ?? []) if (module)
      for (const shown of [text.passage(build.id, { description: module.trait }), text.passage(build.id, module.talent ?? {})])
        if (isChinese(shown.name) || isChinese(shown.description)) chinese.add(`${build.id} in ${entry.id}`);
  }
  assert.deepEqual([...chinese], [], 'run npm run content:operator-text');
});

test("Haruka's skills are named in English in the picker and at every rank", async () => {
  const id = 'char_4202_haruka', record = await read(`arkpedia-stage-library/objects/${index.operators[id]}.json`);
  assert.deepEqual(index.roster[id].skills.map(skill => text.skillName(id, skill.id, skill.levels[0].name)),
    ['Feathers in the Night', 'Glade of the Fireflies', 'The Fins of Summer']);
  const skill = record.skills[0], [first, last] = [1, 10].map(rank => text.skillLevel(id, skill.id, rank, skill.levels[rank - 1]));
  assert.match(first.description, /ASPD \+15/); assert.match(last.description, /ASPD \+60/);
  assert.equal(last.spData, skill.levels[9].spData); // Only the wording is replaced.
});

test('a line whose numbers differ from the original is left out', () => {
  const level = { name: '技能', description: '攻击力+{atk:0%}，持续{duration}秒', blackboard: [{ key: 'atk', value: .6 }, { key: 'duration', value: 25 }] };
  assert.equal(sameNumbers(level, 'ATK +60% for 25 seconds'), true);
  assert.equal(sameNumbers(level, 'ATK +50% for 25 seconds'), false);
  const record = { talents: [], description: 'Plain', skills: [{ id: 's', levels: [level] }] };
  const site = description => ({ talents: [], skills: { skillList: [{ name: 'Skill', levels: [{ description }] }] } });
  assert.deepEqual(operatorText(record, site('ATK +60% for 25 seconds')).missing, []);
  assert.deepEqual(operatorText(record, site('ATK +50% for 25 seconds')).missing, ['S1']);
});

test('without the file the original wording is shown', async () => {
  const none = await loadOperatorText(async () => { throw Error('offline'); }), level = { name: '技能', description: '攻击' };
  assert.equal(none.skillName('x', 's', '技能'), '技能');
  assert.equal(none.skillLevel('x', 's', 1, level), level);
  assert.deepEqual(none.passage('x', level), level);
});
