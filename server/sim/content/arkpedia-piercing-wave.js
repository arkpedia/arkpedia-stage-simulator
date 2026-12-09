// SPDX-License-Identifier: GPL-3.0-or-later
import { segmentCircleEntry } from '../projectile-collision.js';
import { ALLY_COLLIDER_RADIUS } from '../constants.js';

/** Shared straight, finite, wall-independent swept collider. Content owns
 * target eligibility and payload; each deployment is hit at most once. `targetRadius` is the candidates' body
 * (allies' by default; enemies are points). */
export function addPiercingWave(b, { source, dx, dy, speed, lifetime, radius, candidates, hit, data = {}, targetRadius = ALLY_COLLIDER_RADIUS, visual = 'arrow' }) {
  const length = Math.hypot(dx, dy);
  if (!(length > 0) || ![length, speed, lifetime, radius].every(Number.isFinite)
    || speed <= 0 || lifetime <= 0 || radius < 0 || !(targetRadius >= 0)) throw Error('Invalid piercing-wave contract');
  const seen = new Set();
  return b.addProjectile({ source, from: source, to: { x: source.x + dx / length * speed * lifetime,
    y: source.y + dy / length * speed * lifetime }, speed, maxAge: lifetime, expireInPlace: true,
    visual, data,
    onMove({ projectile, previous, x, y }) {
      const contacts = candidates().flatMap(unit => {
        const key = `${unit.id}:${unit.deploySeq}`;
        if (seen.has(key)) return [];
        const time = segmentCircleEntry(previous, { x, y }, unit, radius + targetRadius);
        return time == null ? [] : [{ unit, time, key }];
      }).sort((a, z) => a.time - z.time || a.unit.deploySeq - z.unit.deploySeq);
      for (const { unit, key } of contacts) {
        if (projectile.removed) break;
        seen.add(key); hit(unit);
      }
    } });
}
