// SPDX-License-Identifier: GPL-3.0-or-later
// Where the board is seen from (shared/arkpedia/stage-view.js), stages fought on one map after the other, and what stands on a unit.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import mvp from '../data/arkpedia-mvp.json' with { type: 'json' };
import views from '../data/arkpedia-level-views.json' with { type: 'json' };
import { arenaCamera, battlePart, battleView, fitColumns, inArena, stageParts, usedRect } from '../shared/arkpedia/stage-view.js';
import { sceneLevel } from '../shared/arkpedia/stage-scenes.js';
import { releaseLibrary } from '../shared/arkpedia/release-scope.js';
import { createStageLibraryLoader } from '../shared/arkpedia/stage-library.js';
import { feetOf } from '../shared/arkpedia/body-mounts.js';
import { protection, statusIcons } from '../shared/arkpedia/battle-visuals.js';
import { defaultBuild } from '../shared/arkpedia/loadout.js';
import { Camera, clearHud } from '../public/js/render/projection.js';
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

test('in 16-16 operators go only where the camera is, and a wall that falls with the move opens nothing behind it', async () => {
  for (const id of ['16-16', 'h16-4']) {
    const stage = await load(id), ids = ['char_123_fang', 'char_124_kroos'];
    const battle = new StandardBattle({ ...mvp, stage, enemies: { ...mvp.enemies, ...stage.enemies } }, { operators: ids.map(id => defaultBuild(mvp.operators[id])) }, { seed: 1 });
    battle.setViewport('fullscreen-workspace'); battle.step(); battle.addDp('arkpedia', 99);
    const { rows, cols } = stage.geometry, parts = stageParts(stage), rule = battle.stageMainline16;
    const free = who => { const out = []; for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) if (!battle.placementError(who, r, c)) out.push(r); return out; };
    for (const who of ids) assert.ok(free(who).length && free(who).every(row => row < parts.alone), `${id} ${who}: only the first arena`);
    const standing = [...rule.walls, ...rule.facilities].filter(d => d.unit?.alive);
    assert.ok(standing.length, id);
    for (const d of standing) battle._remove(d.unit, 'withdraw', null, true);
    rule.enterSecondArena(); battle.step(); battle.step();
    assert.equal(battlePart(battle), 1);
    for (const who of ids) assert.ok(free(who).length && free(who).every(row => row > parts.alone), `${id} ${who}: only the second arena`);
  }
});

test('a shape across the border of two arenas is not torn, and nothing of the other arena is on screen', async () => {
  for (const id of ['16-16', 'h16-4']) for (const [w, h] of [[1920, 1080], [844, 390], [1024, 768]]) {
    const stage = await load(id), parts = stageParts(stage), { cols } = stage.geometry;
    for (const part of [0, 1]) {
      const plain = camera(stage, part, w, h), cam = arenaCamera(camera(stage, part, w, h), parts, part);
      for (let c = 0; c < cols; c++) for (let y = 0; y <= 18; y += .25) {
        const p = { ...cam.project(c, y, 0, {}) }, q = plain.project(c, y, 0, {});
        // Up to the border nothing moves; past it a point goes further away from the arena in view, never across it.
        if (part ? y >= parts.alone - .5 : y <= parts.alone + .5) close(p.y, q.y, 1e-6, `${id} ${part} ${y}`);
        else assert.ok(part ? p.y > q.y : p.y < q.y, `${id} ${part} ${y}`);
        // Half a tile into the other arena it is beyond the height of any body.
        if (part ? y <= parts.alone - 1 : y >= parts.alone + 1) assert.ok(part ? p.y > h + 4 * p.s : p.y < -4 * p.s, `${id} ${part} row ${y}: ${p.y}`);
        close(p.s, q.s, 1e-6, 'size');
      }
      // What belongs to a unit in view is drawn whole, though it lies further back on a body that leans.
      const row = part ? parts.alone + 1 : parts.alone - 1, { row: back, up } = cam.lean(2);
      assert.ok(cam.sees(row)); close(cam.projectSeen(3, row + back, up, {}).y, plain.project(3, row + back, up, {}).y, 1e-6);
      assert.ok(!cam.sees(part ? parts.alone - 1 : parts.alone + 1));
    }
  }
});

test('in a window squarer than 4:3 every tile an operator can stand on is on screen', async () => {
  let seen = 0;
  for (const entry of story) {
    const stage = await loader.load(entry), { rows, cols, tileGrid, tileLegend } = stage.geometry;
    for (const [w, h] of [[1920, 1080], [1024, 768], [1000, 900], [960, 930]]) for (const [part, place] of (stageParts(stage)?.parts ?? [{ r0: 0, r1: rows - 1 }]).entries()) {
      const { camera: at, keep } = battleView(stage, part, w, h), hud = { top: Math.min(40, h * .09), bottom: Math.min(158, Math.max(88, h * .215)) };
      const cam = fitColumns(clearHud(new Camera(at), hud, keep, { width: w, height: h }), keep, w, h);
      for (let r = place.r0; r <= place.r1; r++) for (let c = 0; c < cols; c++) {
        const tile = tileLegend[tileGrid[r][c]];
        if (!tile || tile.deployable === 'none') continue;
        seen++;
        const { x } = cam.project(c, r, 0, {});
        assert.ok(x >= 0 && x <= w, `${entry.id} ${w}x${h}: tile ${r},${c} at ${x}`);
      }
    }
  }
  assert.ok(seen > 10000, `${seen}`);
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
