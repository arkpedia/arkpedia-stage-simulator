// SPDX-License-Identifier: GPL-3.0-or-later
// Where the board is seen from (shared/arkpedia/stage-view.js), stages fought on one map after the other, and what stands on a unit.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import mvp from '../data/arkpedia-mvp.json' with { type: 'json' };
import views from '../data/arkpedia-stage-views.json' with { type: 'json' };
import { arenaCamera, battlePart, battleView, inArena, stageParts, usedRect } from '../shared/arkpedia/stage-view.js';
import { sceneLevel } from '../shared/arkpedia/stage-scenes.js';
import { releaseLibrary } from '../shared/arkpedia/release-scope.js';
import { createStageLibraryLoader } from '../shared/arkpedia/stage-library.js';
import { feetOf } from '../shared/arkpedia/body-mounts.js';
import { protection, statusIcons } from '../shared/arkpedia/battle-visuals.js';
import { defaultBuild } from '../shared/arkpedia/loadout.js';
import { Camera } from '../public/js/render/projection.js';
import { StandardBattle } from '../server/sim/arkpedia.js';

const DATA = new URL('../data/', import.meta.url), json = file => JSON.parse(readFileSync(new URL(file, DATA)));
const loader = createStageLibraryLoader(async url => new Response(readFileSync(new URL('arkpedia-stage-library/objects/' + url.split('/').at(-1), DATA))));
const story = releaseLibrary(json('arkpedia-library.json'), 'story-alpha').stages, load = id => loader.load(story.find(s => s.id === id));
const camera = (stage, part, w, h) => { const c = new Camera(); Object.assign(c, battleView(stage, part, w, h).camera); c.update?.(); return c; };
const close = (a, b, within, text) => assert.ok(Math.abs(a - b) <= within, `${text ?? ''} ${a} is not ${b}`);

test('every story stage is seen from the place the client gives its level', async () => {
  for (const entry of story) {
    const stage = await loader.load(entry), own = views.levels[sceneLevel(stage)];
    assert.ok(Array.isArray(own) ? own.length === 3 && own.every(Number.isFinite) : own >= 0 && own <= 3, `${entry.id}: ${own}`);
    for (const part of (stageParts(stage)?.parts ?? [null]).keys()) {
      const { camera: at, keep } = battleView(stage, part, 1920, 1080);
      assert.ok(Object.values(at).every(Number.isFinite), entry.id); close(at.tilt, 30, 0, entry.id);
      assert.ok(keep.far > keep.near, entry.id);
    }
  }
});

test('a stage of two arenas shows one at a time, and 17-18 moves on to its upper half', async () => {
  for (const [id, alone] of [['16-16', true], ['h16-4', true], ['17-18', false]]) {
    const stage = await load(id), parts = stageParts(stage), { geometry } = stage;
    assert.equal(parts.parts.length, 2, id);
    const [low, high] = parts.parts.map(place => usedRect(geometry, place));
    assert.ok(high.r0 > low.r1, `${id}: the second part lies above the first`);
    const [first, second] = [0, 1].map(part => arenaCamera(camera(stage, part, 1920, 1080), parts, part));
    const seen = (cam, row) => { const p = cam.project((low.c0 + low.c1) / 2, row, 0, {}); return p.y > 0 && p.y < 1080; };
    assert.ok(seen(first, low.r0 + 2) && !seen(first, high.r1 - 1), `${id}: first the lower part`);
    assert.ok(seen(second, high.r1 - 2) && !seen(second, low.r0), `${id}: then the upper part`);
    assert.equal(inArena(parts, 0, high.r1), !alone, id);
  }
  assert.equal(stageParts(await load('1-7')), null);
});

test('in 16-16 operators go only where the camera is, and the view follows the boss to the second arena', async () => {
  const stage = await load('16-16'), ids = ['char_123_fang', 'char_208_melan'];
  const battle = new StandardBattle({ ...mvp, stage, enemies: { ...mvp.enemies, ...stage.enemies } }, { operators: ids.map(id => defaultBuild(mvp.operators[id])) }, { seed: 1 });
  battle.setViewport('fullscreen-workspace'); battle.step(); battle.addDp('arkpedia', 99);
  const { rows, cols } = stage.geometry, parts = stageParts(stage);
  const free = () => { const out = []; for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) if (!battle.placementError(ids[0], r, c)) out.push(r); return out; };
  assert.equal(battlePart(battle), 0);
  assert.ok(free().length && free().every(row => row < parts.alone), 'only the first arena');
  battle.stageMainline16.enterSecondArena();
  assert.equal(battlePart(battle), 1);
  assert.ok(free().length && free().every(row => row > parts.alone), 'only the second arena');
});

test('a point on a body is right above its feet on the screen, as large as they are', async () => {
  const cam = camera(await load('1-7'), 0, 1366, 768);
  for (const [x, y] of [[0, 1], [5, 3], [11, 6]]) {
    const feet = { ...cam.project(x, y, .4, {}) }, { row, up } = cam.lean(1.2), head = cam.project(x, y + row, .4 + up, {});
    close(head.x, feet.x, 1e-6, 'across'); close(head.s, feet.s, 1e-6, 'size'); close(feet.y - head.y, 1.2 * feet.s, 1e-6, 'above');
  }
});

test('an operator safe during its own skill is not marked; an enemy nothing can hurt is', () => {
  const unit = side => ({ side, kind: side === 'enemy' ? 'enemy' : 'operator', buffs: [], s: { maxHp: 100, flags: { invulnerable: true } } });
  assert.equal(protection(unit('enemy')).kind, 'invulnerable'); assert.ok(statusIcons(unit('enemy')).includes('invulnerable'));
  assert.equal(protection(unit('ally')).kind, null); assert.deepEqual(statusIcons(unit('ally')), []);
});

test('a glow that outlasts its body fades where that stood last', () => {
  const body = { transform: {}, get position() { return this.transform.position; }, scale: { y: .25 } }; body.transform.position = { x: 40, y: 60 };
  const feet = feetOf(body); body.transform.position = { x: 44, y: 60 };
  assert.deepEqual({ ...feet() }, { x: 44, y: 60, s: 100 });
  body.transform = null; // PIXI: a destroyed body
  assert.deepEqual({ ...feet() }, { x: 44, y: 60, s: 100 });
});
