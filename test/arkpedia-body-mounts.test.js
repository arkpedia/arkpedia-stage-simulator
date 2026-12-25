// SPDX-License-Identifier: GPL-3.0-or-later
import test from 'node:test';
import assert from 'node:assert/strict';
import { boneOffset, bonePlace, bodyFrame, hoverPoint, mountBones, onBone } from '../shared/arkpedia/body-mounts.js';
import { ClientEffect } from '../shared/arkpedia/client-effect.js';

const table = { mounts: { char_1: { 3: ['F_Muzzle', 'B_Muzzle'], 8: ['F_Wing', 'B_Wing'], 9: [null, 'B_Only'], hover: { attack: 8, s2: 3 } }, enemy_1: { 8: 'Head', size: .003 } } };
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-6, `${a} is not ${b}`);
test('a mount point names its bone, that of the shown side first', () => {
  assert.deepEqual([0, 1, 2, 3, 4, 8, 15, 17].map(onBone), [false, false, false, true, false, true, true, false], 'the last is the ground');
  assert.deepEqual(mountBones(table, 'char_1', 8), ['F_Wing', 'B_Wing']); assert.deepEqual(mountBones(table, 'char_1', 8, true), ['B_Wing', 'F_Wing']);
  assert.deepEqual(mountBones(table, 'char_1', 9), ['B_Only']); assert.deepEqual(mountBones(table, 'enemy_1', 8), ['Head']);
  assert.deepEqual(['attack', 's2', 's1'].map(slot => hoverPoint(table, 'char_1', slot)), [8, 3, 0]); assert.equal(hoverPoint(table, 'enemy_1', 'attack'), 0);
  assert.deepEqual(mountBones(table, 'enemy_1', 9), []); assert.deepEqual(mountBones(null, 'char_1', 8), []);
});
test('a bone gives its place with y upwards, and a skeleton without it gives none', () => {
  const skeleton = { findBone: name => name === 'B_Wing' ? { matrix: { a: 0, b: -1, tx: 40, ty: -200 } } : null };
  const bone = bonePlace(skeleton, ['F_Wing', 'B_Wing']);
  assert.equal(bone.x, 40); assert.equal(bone.y, 200); near(bone.turn, Math.PI / 2); assert.equal(bonePlace(skeleton, ['B_Wing'], false).turn, 0);
  assert.equal(bonePlace(skeleton, ['Other']), null); assert.equal(bonePlace(undefined, ['F_Wing']), null);
  assert.deepEqual(boneOffset({ x: 40, y: 200 }, -1), { x: -.1, up: .5 });
});
test('an effect on a bone lands on that bone of the drawn body, turned and mirrored with it', () => {
  const at = (facing, x, y) => {
    const frame = bodyFrame({ x: 3, y: 2, h: 0, facing, bone: { x: 40, y: 200, turn: Math.PI / 2 }, feet: () => ({ x: 500, y: 300, s: 80 }) }), m = frame.matrix;
    return frame.project(m[0] * x + m[1] * y + m[3], m[4] * x + m[5] * y + m[7]);
  };
  // 40 and 200 skeleton units are .1 and .5 tile here.
  let p = at(1, 0, 0); near(p.x, 508); near(p.y, 260);
  p = at(-1, 0, 0); near(p.x, 492); near(p.y, 260);
  // Along the bone, which points up; across it, which mirrors with the body.
  p = at(1, 1, 0); near(p.x, 508); assert.ok(p.y < 200); p = at(1, 0, 1); assert.ok(p.x < 450); near(p.y, 260);
  p = at(-1, 0, 1); assert.ok(p.x > 550);
  near(p.s, 80 / 400 / .0027);
});
test('a client effect plays in a frame with a matrix of its own', () => {
  const frame = bodyFrame({ x: 3, y: 2, h: 0, bone: { x: 0, y: 400, turn: 0 }, feet: () => ({ x: 0, y: 0, s: 100 }) });
  const effect = new ClientEffect({ schemaVersion: 1, life: 1, nodes: [{ matrix: [1, 0, 0, .5, 0, 1, 0, 0, 0, 0, 1, 0], solid: {} }] });
  effect.update(.1, frame);
  const m = effect.nodes[0].matrix, p = frame.project(m[3], m[7]);
  near(p.y, -100); near(p.x, .5 * 100 / 400 / .0027);
});
