// SPDX-License-Identifier: GPL-3.0-or-later
import test from 'node:test';
import assert from 'node:assert/strict';
import { densities, FrameCare, isDue, WorkCare } from '../public/arkpedia/frame-care.js';

test('a battle draws no more often than the eye needs, and rests while it stands still', () => {
  const drawn = (rate, options) => { let last = 0, count = 0; for (let i = 1; i <= rate; i++) { const now = i * 1000 / rate; if (isDue(now, last, options)) { last = now; count++; } } return count; };
  assert.equal(drawn(60), 60); assert.equal(drawn(90), 90); assert.equal(drawn(120), 60); assert.ok(drawn(240) <= 90);
  assert.equal(drawn(60, { still: true, touched: -5000 }), 4);
  assert.equal(drawn(60, { still: true, touched: 0 }), 60, 'a hand on a paused battle brings the full rate back');
});
test('a sharper picture than two pixels a point is never drawn, and the sizes only go down', () => {
  assert.deepEqual(densities(3), [2, 1.5, 1, .75]); assert.deepEqual(densities(1), [1, .75]); assert.deepEqual(densities(1.25), [1.25, 1, .75]);
});
/** Plays pictures whose length follows from the size, for `seconds`. */
const play = (cost, seconds = 30, sizes = [2, 1.5, 1, .75]) => { const asked = []; let size = sizes[0]; const care = new FrameCare(sizes, s => { asked.push(s); size = s; });
  for (let t = 0; t < seconds;) { const d = cost(size); care.frame(d); t += d; } return { asked, size }; };
test('a graphics card that cannot keep up gets a smaller picture until it does', () => {
  assert.deepEqual(play(() => 1 / 60).asked, []);
  assert.deepEqual(play(size => .012 * size * size).asked, [1.5], 'the first size that is quick enough stays');
  assert.equal(play(size => .1 * size * size).size, .75);
});
test('a smaller picture that did not help is taken back, for good', () => {
  const { asked, size } = play(() => .05, 60);
  assert.deepEqual(asked, [1.5, 2]); assert.equal(size, 2);
});
test('one long picture, as when something loads, changes nothing', () => {
  let i = 0; assert.deepEqual(play(() => ++i % 40 ? 1 / 60 : .3).asked, []);
});
test('light drawing starts where the page needs much of a picture and does not flicker', () => {
  const asked = [], care = new WorkCare(light => asked.push(light)), run = (ms, n = 400) => { for (let i = 0; i < n; i++) care.work(ms); };
  run(3); assert.deepEqual(asked, []);
  run(14); assert.deepEqual(asked, [true]);
  run(5); assert.deepEqual(asked, [true], 'half of the old load is what light drawing itself saves');
  run(1.5); assert.deepEqual(asked, [true, false]);
});
