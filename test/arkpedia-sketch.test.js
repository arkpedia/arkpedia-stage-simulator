// SPDX-License-Identifier: GPL-3.0-or-later
import test from 'node:test';
import assert from 'node:assert/strict';

class Graphics {
  constructor() { this.calls = []; }
  clear() { this.calls.push(['clear']); return this; }
  updateTransform() {}
}
for (const name of ['lineStyle', 'beginFill', 'endFill', 'drawRect', 'drawPolygon', 'drawCircle', 'drawEllipse', 'moveTo', 'lineTo']) Graphics.prototype[name] = function (...a) { this.calls.push([name, ...a]); return this; };
globalThis.PIXI = { Graphics };
const { Sketch } = await import('../public/arkpedia/sketch.js');

test('a sketch is drawn once for as long as its description stays the same', () => {
  const s = new Sketch(), bar = width => s.clear().beginFill(0xff0000, .5).drawRect(1, 2, width, 4).endFill().drawPolygon([0, 0, 1, 1, 2, 0]);
  bar(10); s.updateTransform();
  assert.deepEqual(s.calls, [['clear'], ['beginFill', 0xff0000, .5], ['drawRect', 1, 2, 10, 4], ['endFill'], ['drawPolygon', [0, 0, 1, 1, 2, 0]]]);
  s.calls.length = 0;
  for (let i = 0; i < 3; i++) { bar(10); s.updateTransform(); }
  s.updateTransform();
  assert.deepEqual(s.calls, []);
  bar(9); s.updateTransform(); assert.equal(s.calls.length, 5);
  s.calls.length = 0; s.clear(); s.updateTransform(); assert.deepEqual(s.calls, [['clear']], 'nothing described is nothing drawn');
});
