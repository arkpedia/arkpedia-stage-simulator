// SPDX-License-Identifier: GPL-3.0-or-later
// What the board draws beyond the bodies: shots, barriers, skill marks and the shapes of devices.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { deviceCharge, needsTrace, protection, shotStyle, skillMarks, skillStrike, statusIcons } from '../shared/arkpedia/battle-visuals.js';
import { SHAPED_DEVICES, deviceKey, deviceShape } from '../shared/arkpedia/device-shapes.js';
import { stageDeviceHasBody } from '../shared/arkpedia/stage-device-markers.js';
import { createStageLibraryLoader } from '../shared/arkpedia/stage-library.js';

const root = new URL('../', import.meta.url);
const read = async path => JSON.parse(await readFile(new URL(path, root)));
const unit = (side, more = {}) => ({ id: side, side, alive: true, x: 0, y: 0, buffs: [], s: { maxHp: 100, flags: {} }, ...more });

test("Faust's stronger bolt does not look like his ordinary one", () => {
  const faust = clip => unit('enemy', { profile: { dmgType: 'phys', attackVisual: clip } }), target = unit('ally');
  const normal = shotStyle({ source: faust('Attack'), target, visual: 'enemy', data: { arkpediaTrackedVisual: true } });
  const strong = shotStyle({ source: faust('Skill_1'), target, visual: 'enemy', data: { arkpediaTrackedVisual: true } });
  assert.equal(normal.strong, false); assert.equal(strong.strong, true);
  assert.equal(skillStrike(unit('ally', { skill: { active: true } })), true);
  assert.equal(skillStrike(unit('ally', { skill: { active: false } })), false);
});

test('a shot shows its damage and its side; one drawn elsewhere is left alone', () => {
  const ally = type => unit('ally', { profile: { dmgType: type } }), enemy = unit('enemy', { profile: { dmgType: 'arts' } });
  const colors = [shotStyle({ source: ally('phys'), target: enemy, visual: 'arrow' }), shotStyle({ source: ally('arts'), target: enemy, visual: 'bolt' }),
    shotStyle({ source: ally('heal'), target: ally('phys'), visual: 'orb' }), shotStyle({ source: enemy, target: ally('phys'), visual: 'enemy' })];
  assert.deepEqual(colors.map(style => style.type), ['phys', 'arts', 'heal', 'arts']);
  assert.equal(new Set(colors.map(style => style.color)).size, 4);
  assert.equal(shotStyle({ source: ally('phys'), visual: 'bomb' }).lob, true);
  assert.equal(shotStyle({ source: ally('phys'), visual: 'none' }), null);
  assert.equal(shotStyle({ source: ally('phys'), visual: 'arrow', data: { arkpediaInvisible: true } }), null);
});

test('a barrier is measured against the maximum HP, and Haruka\'s bubble is told apart from it', () => {
  assert.equal(protection(unit('ally')).kind, null);
  assert.deepEqual(protection(unit('ally', { s: { maxHp: 200, shield: 50, flags: {} } })), { kind: 'shield', amount: .25, hits: 0, burst: null, owner: null });
  assert.equal(protection(unit('ally', { buffs: [{ shieldHits: 2 }, { shieldHits: 1 }] })).hits, 3);
  const guarded = unit('ally'), haruka = unit('ally', { mem: { harukaOwner: { bubbles: new Map([[guarded, { burstAt: 7 }]]) } } });
  guarded.buffs = [{ status: 'sanctuary', source: haruka }];
  assert.deepEqual(protection(guarded), { kind: 'bubble', amount: 0, hits: 0, burst: 7, owner: haruka });
  assert.equal(protection(unit('ally', { buffs: [{ status: 'sanctuary', source: null }] })).kind, 'sanctuary');
  // Faust's invulnerability is a cloak, and ends with it.
  assert.equal(protection(unit('enemy', { s: { flags: { invulnerable: true } } })).kind, 'invulnerable');
  assert.equal(protection(unit('enemy', { buffs: [{ key: 'faust_t_invi' }], s: { flags: { invulnerable: true } } })).kind, 'cloak');
  assert.equal(protection(unit('enemy', { buffs: [], s: { flags: {} } })).kind, null);
});

test('conditions are listed once, the most disabling first', () => {
  const e = unit('enemy', { s: { maxHp: 1, flags: { stun: true, freeze: true, cold: true } }, buffs: [{ status: 'sluggish' }, { status: 'slow' }, { status: 'physFragile' }] });
  assert.deepEqual(statusIcons(e), ['freeze', 'cold', 'fragile', 'slow']);
  assert.deepEqual(statusIcons(unit('enemy', { kind: 'device', s: { flags: { invulnerable: true } } })), []);
});

test("Lemuen's locks and shells, Ines's shadow and a turret's lane are marks on the board", () => {
  const target = unit('enemy', { x: 5, y: 2, deployed: true });
  const lemuen = unit('ally', { mem: { lemuenController: { aiming: { state: { target, startedAt: 9, expires: 11 } },
    bombardment: { childLifetime: .25, selected: { 'attack@dist_2': 1.5 }, marks: [{ attackId: 'a', target, x: 5, y: 2 }],
      emitted: [{ attackId: 'b', bornAt: 10, delay: .4, to: { x: 5, y: 2 } }, { attackId: 'landed', bornAt: 5, delay: .4, to: { x: 5, y: 2 } }] } } } });
  const turret = { id: 't', state: 'charging', sp: 5, cast: null, spec: { direction: 'LEFT', speed: 10, lifetime: 2, release: .5, spCost: 10 },
    unit: unit('enemy', { x: 10, y: 3, deployed: true, mem: { stageDeviceId: 't' } }) };
  const battle = { time: 10, units: [lemuen], allyUnits: [lemuen], stageTurrets: { entries: new Map([['t', turret]]) },
    inesState: { sentry: { x: 3, y: 3, dir: 'RIGHT', range: new Set([66, 67]) } } };
  const marks = skillMarks(battle), of = kind => marks.filter(mark => mark.kind === kind);
  assert.deepEqual(of('lock').map(mark => mark.progress), [.5, 1]);
  assert.deepEqual(of('impact').map(mark => [mark.id, mark.r]), [['shell:b', 1.5]]);
  assert.deepEqual(of('field').map(mark => [mark.dir, mark.tiles.size]), [['RIGHT', 2]]);
  assert.deepEqual(of('lane').map(mark => [mark.dir, mark.reach, mark.charge, mark.progress]), [['LEFT', 20, .5, null]]);
  turret.cast = .25;
  assert.equal(skillMarks(battle).find(mark => mark.kind === 'lane').progress, .5);
  assert.equal(deviceCharge(battle, turret.unit), 1);
});

test('damage from afar without a shot is traced to its source; a lasting wound is not', () => {
  const source = unit('ally', { id: 1 }), target = unit('enemy', { id: 2, x: 4 });
  assert.equal(needsTrace({ source, target, applyWay: 'ranged' }, new Set()), true);
  assert.equal(needsTrace({ source, target, applyWay: 'ranged' }, new Set([1])), false);
  assert.equal(needsTrace({ source, target, tags: ['ines:bleed'] }, new Set()), false);
  assert.equal(needsTrace({ source, target, applyWay: 'none' }, new Set()), false, 'an aura or a talent is no shot');
  assert.equal(needsTrace({ source, target: unit('enemy', { id: 3, x: 1 }) }, new Set()), false);
});

/** Story devices that keep the named diamond, each with the reason. */
const NAMED_ONLY = {
  trap_232_mpgroub: 'a summoned shadow of 15-2, not an object: its name tells it apart',
  trap_761_skzthx: 'a summoned shadow of 15-2, not an object: its name tells it apart',
  trap_228_mptxs: 'a character (Theresis), who needs a body and not a shape',
  trap_158_lrsteam: 'a character (Charles Lynch), who needs a body and not a shape',
  trap_329_rift: 'the Leak Marker is a mark on the ground',
};
test('an enemy without a body in the client is drawn as an object, not as a plain marker', async () => {
  const { enemies } = await read('data/arkpedia-enemy-artwork-gaps.json'), { stages } = await read('data/arkpedia-library.json');
  const loader = createStageLibraryLoader(async url => new Response(await readFile(new URL(String(url).replace(/^\//, ''), root)))), story = new Set();
  for (const entry of stages.filter(stage => stage.mode === 'main' && stage.availability === 'available'))
    for (const id of Object.keys((await loader.load(entry)).enemies ?? {})) story.add(id);
  const plain = Object.keys(enemies).filter(id => story.has(id) && !deviceShape(id));
  assert.deepEqual(plain.filter(id => !['not-yet-published', 'effects-only'].includes(enemies[id])), []);
});
test('a story device has a model, a shape on the board, or a reason to stay a named diamond', async () => {
  const library = await read('data/arkpedia-library.json'), { models } = await read('data/arkpedia-operators.json');
  const loader = createStageLibraryLoader(async url => new Response(await readFile(new URL(String(url).replace(/^\//, ''), root))));
  const missing = new Map(), used = new Set();
  for (const entry of library.stages.filter(stage => stage.mode === 'main' && stage.availability === 'available')) {
    const stage = await loader.load(entry);
    for (const device of stage.devices ?? []) {
      if (device.kind !== 'device' || !stageDeviceHasBody(device)) continue;
      const key = deviceKey(device.key);
      used.add(key);
      if (!models[`device/${key}/default/default`] && !deviceShape(key) && !NAMED_ONLY[key]) missing.set(key, `${device.name} (${entry.id})`);
    }
  }
  assert.deepEqual([...missing], [], 'add a shape to shared/arkpedia/device-shapes.js or a reason to NAMED_ONLY');
  assert.ok(used.has('trap_007_ballis') && SHAPED_DEVICES.length >= 20);
  assert.deepEqual(Object.keys(NAMED_ONLY).filter(key => deviceShape(key)), []);
  assert.ok(deviceShape('device:trap_007_ballis') && deviceShape('trap_229_mpcata#2'));
});
