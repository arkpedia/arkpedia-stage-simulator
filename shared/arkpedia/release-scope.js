// SPDX-License-Identifier: GPL-3.0-or-later
// A published build can offer part of the stage library. `story` is the main story: every episode with its harder
// modes, side operations and training stages. The build (tools/arkpedia/build-static.mjs --release) writes the smaller
// catalogue; the page only reads `index.release` to say what the build is.
import { validateStageLibrary } from './stage-library.js';

// TR-14 cannot be won yet: its Metal Crabs walk across the holes that Shaw should push them into (docs/STORY-ALPHA.md).
const HELD_BACK = new Set(['tr-14']);
const inStory = stage => ['main', 'sub'].includes(stage.mode) && stage.availability === 'available' && !HELD_BACK.has(stage.id);
export const RELEASES = {
  'story-alpha': {
    includes: inStory,
    label: 'Story alpha',
    notice: 'Early version with main story and training stages. Results can differ from the game.',
    missing: 'This stage is not in the story alpha',
    feedback: { text: 'Report a problem', url: 'https://github.com/arkpedia/arkpedia-stage-simulator/issues' },
  },
};

const HASH = /\b[0-9a-f]{64}\b/g;

/** The stage library cut down to a release's stages. */
export function releaseLibrary(index, name) {
  const release = RELEASES[name];
  if (!release) throw Error(`Unknown release: ${name}`);
  return validateStageLibrary({ ...index, release: name, capabilities: [], stages: index.stages.filter(release.includes) });
}

/** What the page says about the build it runs in; null in development and in a full build. */
export const releaseInfo = index => index?.release ? RELEASES[index.release] ?? null : null;

/**
 * Every library object a release loads: its stages, the Strategic Simulation sets, and the objects `texts` name (the
 * operator catalogue keeps its records in the same store). `read(hash)` returns an object's text.
 * Objects name each other by SHA-256; a hash that is not in the library (a source checksum) is left alone.
 */
export function libraryObjects(stages, texts, has, read) {
  const found = new Set(), queue = stages.flatMap(s => [s.bundle, ...Object.values(s.strategic?.sets ?? {}).map(set => set.bundle)]).filter(Boolean);
  for (const root of queue) if (!has(root)) throw Error(`Missing stage library object: ${root}`);
  for (const text of texts) for (const [ref] of text.matchAll(HASH)) queue.push(ref);
  while (queue.length) {
    const hash = queue.pop();
    if (found.has(hash) || !has(hash)) continue;
    found.add(hash);
    for (const [ref] of read(hash).matchAll(HASH)) if (!found.has(ref)) queue.push(ref);
  }
  return found;
}
