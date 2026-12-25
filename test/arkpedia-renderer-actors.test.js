// SPDX-License-Identifier: GPL-3.0-or-later
// Every stand-in actor the battle view can draw (a marker for a unit without art, a device drawn by effects only, the
// Heart Candle) answers every call the renderer makes on a unit's actor. A missing one stopped the whole view when a
// marker-drawn soldier attacked (chapter 16's Army Infiltrator).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const text = path => readFile(new URL(`../public/arkpedia/${path}`, import.meta.url), 'utf8');

test('the stand-in actors define every method the renderer calls without a guard', async () => {
  const renderer = await text('renderer.js');
  const calls = [...new Set([...renderer.matchAll(/actor\.([A-Za-z]+)\(/g)].map(m => m[1]))].sort();
  assert.ok(calls.includes('update') && calls.includes('destroy'), calls.join());
  // The attack call is guarded as well, for actors added later.
  assert.match(renderer, /actor\.attack\?\.\(/);
  for (const file of ['fallback-actor.js', 'effect-only-actor.js', 'heart-candle.js']) {
    const source = await text(file);
    const missing = calls.filter(name => !new RegExp(`^\\s+${name}\\(`, 'm').test(source));
    assert.deepEqual(missing, [], `${file} lacks ${missing.join(', ')}`);
  }
  assert.match(await text('fallback-actor.js'), /^\s+attack\(\) \{\}/m);
});

test('an enemy without a body is a standing figure without a colour, named only once it is known that no body comes', async () => {
  const calls = [];
  class Container { constructor() { this.scale = { x: 1 }; this.position = { set() {} }; this.anchor = { set() {} }; } addChild() {} }
  class Graphics extends Container { constructor() { super(); return new Proxy(this, { get: (t, k, self) => k in t ? t[k] : (...a) => { calls.push([k, ...a]); return self; } }); } }
  class Text extends Container { constructor(text) { super(); this.text = text; } }
  globalThis.PIXI = { Container, Graphics, Text };
  const { FallbackActor } = await import('../public/arkpedia/fallback-actor.js'), unit = { defId: 'enemy_1566_mpascl', name: 'Ascalon', side: 'enemy' };
  const figure = new FallbackActor(unit, { waiting: true });
  assert.ok(calls.some(([k]) => k === 'quadraticCurveTo'));
  for (const [k, color] of calls.filter(([k]) => k === 'beginFill')) { const [r, g, b] = [color >> 16, color >> 8 & 255, color & 255]; assert.ok(r <= g && g <= b, `${k} ${color.toString(16)}`); }
  assert.equal(figure.label.visible, false);
  figure.nameIt(); assert.equal(figure.label.visible, true);
  assert.equal(new FallbackActor(unit).label.visible, true);
});
