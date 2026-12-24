// SPDX-License-Identifier: GPL-3.0-or-later
// What the pictures of enemies still lack, and how one published effect set differs from the last. Used by the update
// command (update-enemy-art.mjs) and by test/arkpedia-enemy-kits.test.js.
import { readFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import { createStageLibraryLoader } from '../../shared/arkpedia/stage-library.js';
import { enemyModelKey } from '../../shared/arkpedia/facing.js';
import { prefabOf } from '../../shared/arkpedia/enemy-kits.js';

/** The phases of a kit in which an enemy shows other effects than in its first one: its behaviour has to say when it enters them. */
export function otherPhases(kit) {
  const first = kit.first ?? 'Default', parts = ['poses', 'wears', 'strikes', 'deaths', 'rebornIn'];
  // A phase without an attack of its own needs none.
  const look = phase => JSON.stringify([kit.wears?.[phase] ?? [], kit.strikes?.[phase] ?? kit.strikes?.['*'] ?? kit.strikes?.[first] ?? null, kit.deaths?.[phase] ?? kit.death ?? null, kit.rebornIn?.[phase] ?? kit.reborn ?? null]);
  return [...new Set(parts.flatMap(part => Object.keys(kit[part] ?? {})))].filter(phase => phase !== '*' && look(phase) !== look(first));
}
/** The buffs of a kit that show something which no phase and no cast shows as well: it is seen only if a behaviour names them. */
export function tellingBuffs(kit, buffs = {}, effects = null) {
  const worn = new Set([...Object.values(kit.wears ?? {}).flat(), ...Object.values(kit.casts ?? {}).flatMap(cast => cast.wears ?? [])]);
  return (kit.buffs ?? []).filter(name => kit.shows?.[name] !== 0 && ['show', 'start', 'trigger', 'end'].flatMap(part => buffs[name]?.[part] ?? []).some(effect => !worn.has(effect) && (!effects || effect in effects)));
}
/** The names of a kit that a behaviour may use, without what they show: small enough to keep in this repository. */
export function kitNames(kit, projectiles = {}, buffs = {}, effects = null) {
  const shots = Object.entries(kit.shots ?? {}).filter(([, key]) => projectiles[key]).map(([ability]) => ability);
  const clips = [...Object.values(kit.poses ?? {}).flatMap(pose => Object.values(pose)), ...Object.values(kit.casts ?? {}).flatMap(cast => ['clip', 'begin', 'loop', 'end'].map(slot => cast[slot]))].filter(Boolean);
  const row = { phases: [...new Set([...['poses', 'wears', 'strikes', 'deaths', 'rebornIn'].flatMap(part => Object.keys(kit[part] ?? {})), ...Object.values(kit.casts ?? {}).map(cast => cast.mode)])].filter(name => name && name !== '*'), other: otherPhases(kit), casts: Object.keys(kit.casts ?? {}), shots, buffs: kit.buffs ?? [], telling: tellingBuffs(kit, buffs, effects), clips: [...new Set(clips)] };
  return { ...(kit.bare ? { bare: 1 } : {}), ...(kit.reborn || kit.rebornIn ? { reborn: 1 } : {}), ...Object.fromEntries(Object.entries(row).filter(([, names]) => names.length)) };
}
/** The enemies of available stages, by id: the prefab they behave as, their record, and the first stage that has them. */
export async function stageEnemies(root) {
  const library = JSON.parse(await readFile(path.join(root, 'data/arkpedia-library.json'), 'utf8')), found = new Map();
  const loader = createStageLibraryLoader(async url => new Response(await readFile(path.join(root, String(url).replace(/^\//, '')))));
  for (const entry of library.stages.filter(stage => stage.availability === 'available'))
    for (const [id, record] of Object.entries((await loader.load(entry)).enemies ?? {})) if (!found.has(id)) found.set(id, { prefab: prefabOf({ defId: id, def: { raw: record } }), record, stage: entry.id });
  return found;
}
/** What data/arkpedia-enemy-kits.json holds of a published effect set: the names in the kits of the enemies of available stages. */
export async function kitIndex(root, manifest) {
  const units = {};
  for (const { prefab } of (await stageEnemies(root)).values()) {
    const id = manifest.kits?.units[prefab] ? prefab : prefab.replace(/_\d$/, ''), kit = manifest.kits?.units[id];
    if (kit) units[id] = kitNames(kit, manifest.projectiles, manifest.kits.buffs, manifest.effects);
  }
  return { note: 'What the client calls the phases, casts and buffs of the enemies of available stages. Written by tools/arkpedia/shot-art-pin.mjs.', version: manifest.version, units: Object.fromEntries(Object.entries(units).sort(([a], [b]) => a < b ? -1 : 1)) };
}
/** What is wrong with a battle's names for an enemy: a phase, cast, projectile or moment that its kit does not know. */
export function unknownNames(names, id, unit) {
  const known = names[id] ?? names[id.replace(/_\d$/, '')], mem = unit.mem ?? {}, wrong = [];
  const check = (kind, name) => { if (name && !known?.[kind]?.includes(name)) wrong.push(`${id}: ${kind.slice(0, -1)} "${name}"`); };
  // The first phase of an enemy without modes has no name in its kit and needs none.
  if (mem.enemyPhase !== 'Default') check('phases', mem.enemyPhase);
  check('casts', mem.enemyCast?.name);
  for (const { shot } of mem.enemyShots ?? []) check('shots', shot);
  for (const { name, shot } of mem.enemyMoments ?? []) if (name === 'Reborn') { if (!known?.reborn) wrong.push(`${id}: moment "Reborn"`); } else check(shot ? 'shots' : 'buffs', shot ?? name);
  return wrong;
}
/** The sources of the behaviours, by file. */
async function behaviours(root) {
  const files = (await Promise.all(['server/sim', 'server/sim/content'].map(async folder => (await readdir(path.join(root, folder))).filter(name => name.endsWith('.js') && name !== 'arkpedia-enemy-runtime-index.js').map(name => path.join(root, folder, name))))).flat();
  return Promise.all(files.map(file => readFile(file, 'utf8')));
}
/** The phases of an enemy that no behaviour of its features names, though it looks different in them. A shared part may name
 * them for it, in a file that says which enemy (`prefab`) they are of. */
export function unnamedPhases(names, record, sources, prefab = null) {
  const own = sources.filter(text => prefab && text.includes(prefab) || (record.runtimeFeatures?.entries ?? []).some(({ ability }) => ability?.kind && new RegExp(`\\b${ability.kind}\\b`).test(text)));
  // An ability or a moment may be called like a phase; that does not enter it.
  const phases = own.map(text => text.replace(/\b(moment|beginCast)\([^)]*\)/g, ''));
  return (names?.other ?? []).filter(phase => !phases.some(text => text.includes(`'${phase}'`)));
}
/** The buffs of an enemy that show something and that neither a behaviour nor its record names. A person has to see when it holds them. */
export function silentBuffs(names, record, sources) {
  const told = JSON.stringify(record.runtimeFeatures ?? {});
  return (names?.telling ?? []).filter(name => !told.includes(JSON.stringify(name)) && !sources.some(text => text.includes(name)));
}
/** What is left to do. `silent`: by enemy, the effects of buffs that are never shown. `unpublished`: enemies whose model the client has; `problems` need a person; `notes` do not.
 * `added`: models that are ready in the asset repository, but not pinned here yet. */
export async function artWork(root, added = []) {
  const json = async file => JSON.parse(await readFile(path.join(root, 'data', file), 'utf8'));
  const [enemies, { sd }, gaps, kits] = [await stageEnemies(root), await json('arkpedia-mvp.json'), await json('arkpedia-enemy-artwork-gaps.json'), await json('arkpedia-enemy-kits.json')];
  const [{ enemies: open }, sources] = [await json('arkpedia-enemy-phase-gaps.json'), await behaviours(root)];
  const problems = [], notes = [], unpublished = [], silent = {};
  for (const [id, { prefab, record, stage }] of enemies) {
    const model = sd.models[enemyModelKey(id, record)], reason = gaps.enemies[id];
    if (!model && !added.includes(id) && (!reason || reason === 'not-yet-published')) { unpublished.push(id); problems.push(`${id} (${stage}) has no model yet`); }
    const names = kits.units[prefab] ?? kits.units[prefab.replace(/_\d$/, '')], told = open[prefab] ?? open[prefab.replace(/_\d$/, '')] ?? {};
    for (const phase of unnamedPhases(names, record, sources, prefab.replace(/_\d$/, ''))) if (!told[phase]) problems.push(`${id} (${stage}) looks different as "${phase}", and its behaviour does not say when it is (arkpedia-enemy-presentation.js: inPhase)`);
    const quiet = silentBuffs(names, record, sources); if (quiet.length) silent[prefab.replace(/_\d$/, '')] ??= { stage, buffs: quiet };
    // Older model records do not list their clips.
    const clips = model?.animations && names?.clips?.filter(clip => !(clip in model.animations));
    if (clips?.length) notes.push(`${id}: the client names a clip its skeleton does not have: ${clips.join(', ')}`);
  }
  return { problems, notes, unpublished, silent };
}
/** How the next effect set differs from the last, as sentences. */
export function setChanges(before, next) {
  if (!before) return ['The first effect set'];
  const lines = [], names = value => Object.keys(value ?? {});
  const compare = (what, a = {}, b = {}) => {
    const added = names(b).filter(key => !(key in a)), gone = names(a).filter(key => !(key in b)), changed = names(b).filter(key => key in a && JSON.stringify(a[key]) !== JSON.stringify(b[key]));
    if (added.length || gone.length || changed.length) lines.push(`${what}: ${added.length} new, ${changed.length} changed, ${gone.length} gone${gone.length ? ` (${gone.slice(0, 8).join(', ')})` : ''}`);
  };
  compare('Effects', before.effects, next.effects); compare('Projectiles', before.projectiles, next.projectiles); compare('Strikes and skills', before.acts, next.acts);
  compare('Enemies', before.kits?.units, next.kits?.units); compare('Buffs', before.kits?.buffs, next.kits?.buffs);
  return [`From ${before.version} to ${next.version}`, ...lines, ...(lines.length ? [] : ['Nothing changed'])];
}
