// SPDX-License-Identifier: GPL-3.0-or-later
// Keeps a battle light: no more pictures than the eye needs, and a smaller picture where the graphics card cannot keep up.

/** Screens faster than this get every second picture; a 90 Hz one still gets all of its own. */
const SHORTEST = 10;
/** A battle that stands still is drawn this often (milliseconds), and at full rate for a while after a hand is on it. */
const STILL = 250, AWAKE = 2000;
/** Whether to draw now. `drawn` is when it last was, `touched` when the player or the battle last did something. */
export const isDue = (now, drawn, { still = false, touched = -Infinity } = {}) => now - drawn >= (still && now - touched > AWAKE ? STILL : SHORTEST);

/** Pixels per point to try, from the sharpest: beyond two nobody sees a difference, below three quarters names blur. */
export const densities = ratio => [...new Set([Math.min(ratio, 2), ...[1.5, 1, .75].filter(v => v < ratio)])];

/**
 * Tells how much of a picture's time the page itself needs, and asks for `light` drawing where that is too much: then
 * every body is animated on every second picture only. It takes a clear drop to go back, so it does not flicker between.
 */
export class WorkCare {
  constructor(apply) { this.apply = apply; this.usual = 0; this.light = false; }
  work(milliseconds) {
    this.usual += (Math.min(milliseconds, 40) - this.usual) * .03;
    if (this.light ? this.usual < 2.5 : this.usual > 7) { this.light = !this.light; this.apply(this.light); }
  }
}

const WINDOW = 2, SLOW = 1 / 30, WORTH = .88;
/**
 * Watches how long pictures take while a battle runs. When they stay slow it asks for the next smaller size, and keeps it
 * only if that helped: where the processor is the slow part, a blurred picture would be for nothing.
 */
export class FrameCare {
  constructor(sizes, apply, at = 0) { this.sizes = sizes; this.apply = apply; this.at = at; this.times = []; this.sum = 0; this.before = null; this.settled = at >= sizes.length - 1; this.skip = 1; }
  frame(seconds) {
    // The first moments of a battle and of a new size still load and build things.
    if (this.settled) return;
    if (this.skip > 0) { this.skip -= seconds; return; }
    this.times.push(seconds); this.sum += seconds;
    if (this.sum < WINDOW) return;
    const usual = this.times.sort((a, b) => a - b)[Math.floor(this.times.length / 2)]; this.times = []; this.sum = 0;
    if (this.before !== null && usual > this.before * WORTH) { this.at--; this.settled = true; this.apply(this.sizes[this.at]); return; }
    if (usual <= SLOW) { this.before = null; return; }
    if (this.at >= this.sizes.length - 1) { this.settled = true; return; }
    this.before = usual; this.at++; this.skip = .5; this.apply(this.sizes[this.at]);
  }
}
