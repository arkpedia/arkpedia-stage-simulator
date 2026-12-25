// SPDX-License-Identifier: GPL-3.0-or-later
// Draws what moves on and before a stage: the client's fires, smoke, rain and dust (shared/arkpedia/stage-effects.js).
// The client draws much of it over the units. Here everything lies under them and under every mark, so a fight stays
// easy to read. It keeps its own pace: it stands still in a pause and is not faster at 2x.
import { fetchStageEffect, moveEffect, screenProjection, thinEffect } from '/shared/arkpedia/stage-effects.js';
import { ClientShots } from './client-shots.js';
const P = globalThis.PIXI, KEY = 'arkpedia.simulator.stage-effects';
// The matrix of what hangs before the camera: its axes are already those of the screen.
const CAMERA = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0];
/** The most particles one part of an effect has, and how long an effect has been going when a battle opens, in seconds. */
const MOST = 160, BEFORE = 6, STEP = .1;
/** Smoke and fire drift: thirty pictures a second show them as well as sixty, for half the work. */
const PACE = 1 / 32;
/** How strongly they are drawn. At full strength the smoke before the camera whitens the whole board, which the game's own previews never show. */
const STRENGTH = { map: .8, screen: .45 };
const calm = () => globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

export class StageEffects {
  /** `level` is what fetchStageEffects found, `pieces` those of the scene, `project(column, row, height)` the board's camera. */
  constructor(stage, level, { sd, pieces, project }) {
    this.layer = new P.Container(); this.layer.zIndex = -10; stage.addChild(this.layer);
    this.level = level; this.project = project; this.idle = 0; this.owed = 0; this.wanted = StageEffects.wanted; this.started = new Set();
    this.art = new ClientShots(this.layer, project, { sd, most: MOST, table: async () => level.table, effect: async (table, name) => { const found = await fetchStageEffect(table, name, sd); return { ...found, spec: thinEffect(moveEffect(found.spec, pieces), name === level.screen ? STRENGTH.screen : STRENGTH.map) }; } });
  }
  static get wanted() { try { return localStorage.getItem(KEY) !== 'off'; } catch { return true; } }
  /** Switches the effects on or off, now and for the next battles. */
  set shown(on) { this.wanted = on; try { localStorage.setItem(KEY, on ? 'on' : 'off'); } catch { /* It holds for this battle. */ } this.dirty = true; }
  get shown() { return this.wanted; }
  resize(width, height) { this.screen = screenProjection(width, height); if (this.front) this.front.frame.project = this.screen; this.dirty = true; }
  start() {
    if (!this.art.table) return;
    const { map = [], screen } = this.level;
    for (const [name, x, y, h] of map) this.begin(name, { x, y, h });
    if (screen) this.front ??= this.begin(screen, { x: 0, y: 0, h: 0, matrix: CAMERA, project: this.screen });
  }
  begin(name, frame) {
    if (this.started.has(name)) return null;
    const effect = this.art.play(name, frame);
    if (!effect) return null;
    this.started.add(name); effect.held = true; this.dirty = true;
    for (let t = 0; t < BEFORE; t += STEP) effect.update(STEP, frame);
    return effect;
  }
  /** `running` seconds of the battle passed in this frame and `real` ones on the clock. */
  update(running, real) {
    this.layer.visible = this.wanted;
    if (!this.wanted) return;
    this.start();
    // The battle advances in steps that some frames fall between.
    this.idle = running > 0 ? 0 : this.idle + real;
    const moving = this.idle < .1 && !calm();
    this.owed = moving ? this.owed + real : 0;
    if (this.owed < PACE && !this.dirty) return;
    this.art.update(Math.min(this.owed, .1)); this.owed = 0; this.dirty = false;
  }
  destroy() { this.art.destroy(); this.layer.destroy(); }
}
