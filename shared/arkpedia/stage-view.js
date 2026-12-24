// SPDX-License-Identifier: GPL-3.0-or-later
// Where the camera of a battle stands: the client's own place for each level (data/arkpedia-level-views.json), and the
// parts of a stage that is fought on one map after the other. Pure math, no PIXI and no three.
import views from '../../data/arkpedia-level-views.json' with { type: 'json' };
import { sceneLevel } from './stage-scenes.js';

const RAD = Math.PI / 180, PITCH = 30, HIGH = 40;
/** Tiles that are only filler. */
export const NOTHING = new Set(['tile_forbidden', 'tile_empty']);
/** Stages whose view goes from one part to the next, after their geometry's slug: the rows of each part, and how far
 * from the first view its own is, in tiles. `alone`: the row between two arenas of which only one is ever drawn. */
const PARTS = {
  // common_camera_move_half_second_plugin: the picture goes black, and opens again over the second arena.
  '16-16': { move: 'cut', seconds: 1.3, alone: 9, parts: [{ r0: 0, r1: 7 }, { r0: 11, r1: 18, col: -.5, row: 11 }] },
  'h16-4': { move: 'cut', seconds: 1.3, alone: 9, parts: [{ r0: 0, r1: 8 }, { r0: 10, r1: 18, col: -1, row: 10 }] },
  // mainline_17_camera_move_plugin: 2.5 s to a place 10 rows up (`boss_room` (0,10,0) of the Isomers).
  '17-18': { move: 'pan', seconds: 2.5, parts: [{ r0: 0, r1: 7 }, { r0: 8, r1: 16, row: 10 }] },
};
/** The parts of a stage, or null for a stage that is seen whole. */
export const stageParts = stage => PARTS[stage?.geometry?.slug] ?? null;
/** Whether a thing on `row` belongs to the arena in view. */
export const inArena = (parts, part, row) => parts?.alone === undefined || (part ? row >= parts.alone : row <= parts.alone);
/**
 * A camera for one of two arenas that are never seen together: whatever lies past the empty row between them is moved off the
 * screen, away from the arena in view and the further the deeper it lies, so that a shape across the border is not torn.
 */
export function arenaCamera(camera, parts, part) {
  if (parts?.alone === undefined) return camera;
  const { project } = camera;
  camera.projectSeen = project;
  camera.sees = row => inArena(parts, part, row);
  camera.project = function (x, y, z, out) {
    const p = project.call(this, x, y, z, out), past = part ? parts.alone - .5 - y : y - parts.alone - .5;
    if (past > 0) p.y += (part ? 1 : -1) * past * 60 * p.s;
    return p;
  };
  return camera;
}
/** The part a battle has come to. */
export const battlePart = battle => battle?.stageMainline16?.area || battle?.stageMainline17?.area || 0;

/** The tiles of `rows` that are more than filler, as { r0, r1, c0, c1 }. The front row of most maps is filler: the cards lie over it. */
export function usedRect({ rows, cols, tileGrid, tileLegend }, { r0 = 0, r1 = rows - 1 } = {}) {
  const out = { r0: Infinity, r1: -1, c0: Infinity, c1: -1 };
  for (let r = r0; r <= r1; r++) for (let c = 0; c < cols; c++) if (!NOTHING.has(tileLegend[tileGrid[r][c]]?.key)) {
    out.r0 = Math.min(out.r0, r); out.r1 = Math.max(out.r1, r); out.c0 = Math.min(out.c0, c); out.c1 = Math.max(out.c1, c);
  }
  return out.r1 < 0 ? { r0, r1, c0: 0, c1: cols - 1 } : out;
}

/** The client's battle camera for a part of a stage in a window of `width` by `height`: `camera` as the board's Camera takes it
 * (public/js/render/projection.js), and `keep`, the rows that have to stay clear of the counters and the cards (clearHud); a quarter
 * tile of the first and the last row may lie behind them. */
export function battleView(stage, part, width, height) {
  const { rows, cols } = stage.geometry, place = stageParts(stage)?.parts[part] ?? null, own = views.levels[sceneLevel(stage)] ?? 3;
  const [x, y, z] = Array.isArray(own) ? own : [(cols - 1) / 2, (rows - 1) / 2 + views.views[own][0], views.views[own][1]];
  // A window narrower than 16:9 stands further back, as in the client.
  const narrow = Math.max(0, Math.min(1, (height / width - 9 / 16) / (3 / 4 - 9 / 16))), tilt = PITCH * RAD, up = 2.8 * narrow - z;
  const dist = up / Math.cos(tilt), focal = height / 2 / Math.tan(HIGH * RAD / 2);
  const used = usedRect(stage.geometry, place ?? {});
  return { camera: { tx: x + (place?.col ?? 0), ty: y + (place?.row ?? 0) - 1.4 * narrow + up * Math.tan(tilt), tz: 0,
    tilt: PITCH, dist, scale: focal / dist, cx: width / 2, cy: height / 2 }, keep: { near: used.r0 - .25, far: used.r1 + .3, zFar: .4, left: used.c0 - .5, right: used.c1 + .5 } };
}
/** The client is never played in a window squarer than 4:3. There the view is drawn smaller, until every column in use fits. */
export function fitColumns(camera, { near, left, right }, width, height) {
  if (height / width <= 3 / 4) return camera;
  const y = near, l = camera.project(left, y, 0, {}), r = camera.project(right, y, 0, {}), share = (width / 2 - 8) / Math.max(width / 2 - l.x, r.x - width / 2);
  if (share >= 1) return camera;
  // The front row is the widest on screen; it keeps its height above the cards.
  camera.scale *= share; camera.cx = width / 2 + share * (camera.cx - width / 2); camera.cy = l.y + share * (camera.cy - l.y);
  return camera.update();
}
