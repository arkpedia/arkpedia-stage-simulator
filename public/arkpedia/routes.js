// SPDX-License-Identifier: GPL-3.0-or-later
// The enemies' ways over the map ("Paths"): a line for each way, a dot on every checkpoint, a ring where they wait.

/** Draws `paths` (a stage's `pathing.paths`) into the graphics `g`; `project(col, row)` gives the point on the screen. */
export function drawRoutes(g, paths, project) {
  const seen = new Set();
  for (const path of Object.values(paths ?? {})) {
    const key = JSON.stringify(path.points ?? []);
    if (key === '[]' || seen.has(key)) continue;
    seen.add(key);
    // A dark edge keeps the line in sight on a bright floor. `breaks`: where the walk goes on from another place.
    const line = path.points.map(([col, row]) => project(col, row)), gaps = new Set(path.breaks);
    for (const [width, colour, alpha] of [[5, 0x10191d, 0.55], [2, 0xecad80, 0.95]]) {
      g.lineStyle(width, colour, alpha);
      line.forEach((p, i) => { if (i && !gaps.has(i)) g.lineTo(p.x, p.y); else g.moveTo(p.x, p.y); });
    }
    // A stage that walks the level's own checkpoints has points only.
    for (const [col, row] of path.nodes ?? []) {
      const p = project(col, row);
      g.lineStyle(1, 0xecad80, 0.9).beginFill(0x10191d, 0.9).drawCircle(p.x, p.y, 3).endFill();
    }
  }
  for (const path of Object.values(paths ?? {})) for (const hold of path.holds ?? []) {
    // `at` is the place among the points; only the older kind of way repeats it as `point`.
    const at = hold.point ?? path.points?.[hold.at];
    if (!at) continue;
    const p = project(...at);
    g.lineStyle(2, 0xedb857, 1).drawCircle(p.x, p.y, 7);
  }
}
