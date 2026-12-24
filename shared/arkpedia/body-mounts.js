// SPDX-License-Identifier: GPL-3.0-or-later
// Where the client's effects sit on a body. An effect names a mount point by number (`at`), and the client's prefabs say
// which bone that point follows (`mounts` in the effect manifest).

/** How a body stands on the board: a skeleton unit is 1/400 of a tile (public/arkpedia/renderer.js). */
const DRAWN = 1 / 400, USUAL = .0027, ROWS_SEEN = .87;
/** Whether a mount point follows a bone: the muzzle (3) and the special points (8 and up), but not the ground (17). */
export const onBone = at => at === 3 || at >= 8 && at !== 17;
/** The bone names of a mount point, that of the shown side first; [] when the client's table has none. */
export function mountBones(table, unitId, at, back = false) {
  const bones = table?.mounts?.[unitId]?.[at];
  if (!bones) return [];
  return Array.isArray(bones) ? (back ? [...bones].reverse() : bones).filter(Boolean) : [bones];
}
/** The mount point where a unit's drone hovers when its effect names none: one for its usual attack, others for its skills. */
export const hoverPoint = (table, unitId, slot) => table?.mounts?.[unitId]?.hover?.[slot] ?? 0;
/** Where a bone is above the feet, in skeleton units with y upwards, and how it is turned (`turns` is false for a point that stays upright). null when the skeleton has none of the names. */
export function bonePlace(skeleton, names, turns = true) {
  for (const name of names) {
    const m = skeleton?.findBone?.(name)?.matrix;
    if (m && [m.a, m.b, m.tx, m.ty].every(Number.isFinite)) return { x: m.tx, y: -m.ty, turn: turns ? Math.atan2(-m.b, m.a) : 0 };
  }
  return null;
}
/**
 * The frame of an effect that a bone carries: it lies in the plane of the body, turns with the bone and is mirrored with
 * the body. `feet` gives the body's place on the screen { x, y, s }, s being a tile's size there. The effect keeps its size
 * against the body, which the client draws a little larger than this board does.
 */
export function bodyFrame({ x, y, h, facing = 1, bone, size = USUAL, feet }) {
  const f = facing < 0 ? -1 : 1, c = Math.cos(bone.turn), s = Math.sin(bone.turn), k = DRAWN / size, left = x / k, low = y * ROWS_SEEN / k;
  return { x, y, h, matrix: [f * c, -f * s, 0, left + f * bone.x * size, s, c, 0, low + bone.y * size, 0, 0, 1, 0],
    project: (across, up) => { const at = feet(), tile = at.s * k; return { x: at.x + (across - left) * tile, y: at.y - (up - low) * tile, s: tile }; } };
}
/** How far beside its feet a bone is, in tiles, and how high above them on the screen, in tiles too. */
export const boneOffset = (bone, facing = 1) => ({ x: (facing < 0 ? -1 : 1) * bone.x * DRAWN, up: bone.y * DRAWN });
/** Where a body stands on the screen. A glow may outlast the body that carries it: it fades where that stood last. */
export function feetOf(body) {
  const at = { x: 0, y: 0, s: 1 }, look = () => { if (body.transform) { at.x = body.position.x; at.y = body.position.y; at.s = body.scale.y * 400; } return at; };
  look(); return look;
}
