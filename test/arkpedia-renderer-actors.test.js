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

const pixiCalls = [];
async function loadFallbackActor() {
  if (!globalThis.PIXI) {
    class Container { constructor() { this.scale = { x: 1 }; this.position = { set() {} }; this.anchor = { set() {} }; } addChild() {} }
    class Graphics extends Container { constructor() { super(); return new Proxy(this, { get: (t, k, self) => k in t ? t[k] : (...a) => { pixiCalls.push([k, ...a]); return self; } }); } }
    class Text extends Container { constructor(text) { super(); this.text = text; } }
    globalThis.PIXI = { Container, Graphics, Text };
  }
  pixiCalls.length = 0;
  return (await import('../public/arkpedia/fallback-actor.js')).FallbackActor;
}

test('an enemy without a body is a standing figure without a colour, named only once it is known that no body comes', async () => {
  const FallbackActor = await loadFallbackActor(), unit = { defId: 'enemy_1566_mpascl', name: 'Ascalon', side: 'enemy' };
  const figure = new FallbackActor(unit, { waiting: true });
  assert.ok(pixiCalls.some(([k]) => k === 'quadraticCurveTo'));
  for (const [k, color] of pixiCalls.filter(([k]) => k === 'beginFill')) { const [r, g, b] = [color >> 16, color >> 8 & 255, color & 255]; assert.ok(r <= g && g <= b, `${k} ${color.toString(16)}`); }
  assert.equal(figure.label.visible, false);
  figure.nameIt(); assert.equal(figure.label.visible, true);
  assert.equal(new FallbackActor(unit).label.visible, true);
});

test('FallbackActor.setMarkerState updates tone, label and ring charge for unmodelled kit states and restores cleanly', async () => {
  const FallbackActor = await loadFallbackActor();
  const debris = new FallbackActor({ defId: 'enemy_1334_ristar', name: 'Planetary Debris', side: 'enemy' });
  pixiCalls.length = 0;
  debris.setMarkerState({ label: 'Star Ring', tone: 0xffd27a, charge: 0.5 });
  assert.equal(debris.label.text, 'Star Ring');
  assert.equal(debris.label.visible, true);
  assert.equal(debris.tone, 0xffd27a);
  assert.equal(debris.charge, 0.5);
  assert.ok(pixiCalls.some(([k, opts]) => k === 'lineStyle' && opts?.color === 0xffd27a), 'body outline reflects marker tone');
  assert.ok(pixiCalls.some(([k, _w, color]) => k === 'lineStyle' && color === 0xffd27a), 'charge arc reflects marker tone');
  // Tone-only change with unchanged charge still repaints the charge ring in the new tone.
  pixiCalls.length = 0;
  debris.setMarkerState({ label: 'Star Ring', tone: 0x7fe3ff, charge: 0.5 });
  assert.equal(debris.charge, 0.5);
  assert.ok(pixiCalls.some(([k, _w, color]) => k === 'lineStyle' && color === 0x7fe3ff), 'charge arc repaints on tone-only change');
  pixiCalls.length = 0;
  debris.setMarkerState({ tone: 0x6f6658, charge: null });
  assert.equal(debris.label.text, 'Planetary Debris');
  assert.equal(debris.tone, 0x6f6658);
  assert.equal(debris.charge, null);
  assert.ok(pixiCalls.some(([k, opts]) => k === 'lineStyle' && opts?.color === 0x6f6658), 'spent ring uses dimmed tone');
  pixiCalls.length = 0;
  debris.setMarkerState(null);
  assert.equal(debris.label.text, 'Planetary Debris');
  assert.equal(debris.tone, null);
  assert.ok(pixiCalls.some(([k, opts]) => k === 'lineStyle' && opts?.color === 0xb9c8ce), 'restores neutral figure outline');

  // Waiting actor: a custom marker label shows while active, then hides again when reverted while still waiting.
  const waiting = new FallbackActor({ defId: 'enemy_1334_ristar', name: 'Planetary Debris', side: 'enemy' }, { waiting: true });
  assert.equal(waiting.label.visible, false);
  waiting.setMarkerState({ label: 'Star Ring', tone: 0xffd27a, charge: 0.25 });
  assert.equal(waiting.label.text, 'Star Ring');
  assert.equal(waiting.label.visible, true);
  waiting.setMarkerState(null);
  assert.equal(waiting.label.text, 'Planetary Debris');
  assert.equal(waiting.label.visible, false, 'reverted waiting actor stays hidden until nameIt()');
});

test('syncFallbackLabels keeps every captured Star Ring label visible while still deduplicating plain markers', async () => {
  const FallbackActor = await loadFallbackActor();
  const { syncFallbackLabels } = await import('../public/arkpedia/fallback-actor.js');
  assert.match(await text('renderer.js'), /syncFallbackLabels\(/, 'renderer delegates label visibility to syncFallbackLabels');
  const actors = [1, 2, 3].map(id => new FallbackActor({ id, defId: 'enemy_1334_ristar', name: 'Planetary Debris', side: 'enemy' }));
  // Plain uncaptured Debris: deduplicated to one visible label.
  syncFallbackLabels(actors);
  assert.deepEqual(actors.map(a => a.label.visible), [true, false, false]);
  // Kristen phase 2: all 3 Debris become Star Rings; every Star Ring keeps its own label visible.
  for (const actor of actors) actor.setMarkerState({ label: 'Star Ring', tone: 0xffd27a, charge: 0.25 });
  syncFallbackLabels(actors);
  assert.deepEqual(actors.map(a => [a.label.text, a.label.visible]), [
    ['Star Ring', true], ['Star Ring', true], ['Star Ring', true],
  ]);
  // Reverting to plain Debris restores deduplication.
  for (const actor of actors) actor.setMarkerState(null);
  syncFallbackLabels(actors);
  assert.deepEqual(actors.map(a => [a.label.text, a.label.visible]), [
    ['Planetary Debris', true], ['Planetary Debris', false], ['Planetary Debris', false],
  ]);
});
