// SPDX-License-Identifier: GPL-3.0-or-later
// Unified data-driven ordinary enemy attack profile and animation-clock math.
// Pure ESM shared by server/sim/ai.js, runtime factories and content tools:
// no Node APIs, no per-enemy code, and no invented defaults for missing clips.

const DMG_TYPES = new Set(['phys', 'arts', 'true']);
const APPLY_WAYS = new Set(['melee', 'ranged']);
const PRIORITIES = new Set(['lowestDef', 'lowestHp', 'named', 'tag', 'withoutBuff', 'withBuff']);
const ELEMENTS = new Set(['burn', 'neural', 'apoptosis', 'erosion', 'rampage', 'necrosis']);

const CLOCK_KEYS = new Set(['clip', 'duration', 'releases', 'hit', 'maxAnimScale', 'maxScale', 'preDelay']);
const PROJECTILE_KEYS = new Set(['speed', 'lifetime', 'visual', 'explodeKind', 'minDistance', 'hitDead', 'area', 'element']);
const MODE_KEYS = new Set([
  'clock', 'animation', 'applyWay', 'dmgType', 'damageScale', 'maxTargets',
  'noAir', 'groundOnly', 'strikeInReach', 'attackMoves', 'globalRange',
  'projectile', 'interruptOnDetach', 'markerKey',
]);
const PROFILE_KEYS = new Set([
  'combat', 'attack', 'modes', 'initialMode',
  'dmgType', 'damageScale', 'maxTargets', 'noAir', 'groundOnly',
  'strikeInReach', 'attackMoves', 'globalRange',
  'targetPriority', 'priorityTag', 'priorityBuff', 'priorityNames',
]);

function isPlainObject(v) {
  return !!v && typeof v === 'object' && !Array.isArray(v)
    && [Object.prototype, null].includes(Object.getPrototypeOf(v));
}

function checkAllowedKeys(obj, allowed, label) {
  if (!isPlainObject(obj)) throw Error(`Invalid ${label}`);
  for (const key of Object.keys(obj)) {
    if (!allowed.has(key)) throw Error(`Unknown ${label} field: ${key}`);
  }
}

/** Validate a canonical attack animation clock (single-hit or multi-hit). */
export function validateEnemyAttackClock(clock) {
  if (!isPlainObject(clock)) throw Error('Invalid enemy attack animation');
  for (const key of Object.keys(clock)) {
    if (!CLOCK_KEYS.has(key)) throw Error('Invalid enemy attack animation');
  }
  if (typeof clock.clip !== 'string' || !clock.clip) throw Error('Invalid enemy attack animation');
  if (!Number.isFinite(clock.duration) || clock.duration <= 0) throw Error('Invalid enemy attack animation');

  const maxScale = clock.maxAnimScale !== undefined ? clock.maxAnimScale : clock.maxScale;
  if (clock.maxAnimScale !== undefined && clock.maxScale !== undefined && clock.maxAnimScale !== clock.maxScale) {
    throw Error('Invalid enemy attack animation');
  }
  if (maxScale !== undefined && (!Number.isFinite(maxScale) || (maxScale !== -1 && (maxScale <= 0 || maxScale > 128)))) {
    throw Error('Invalid enemy attack animation');
  }

  if (clock.preDelay !== undefined && (!Number.isFinite(clock.preDelay) || clock.preDelay < 0 || clock.preDelay > 60)) {
    throw Error('Invalid enemy attack animation');
  }

  const releases = Array.isArray(clock.releases)
    ? clock.releases
    : (clock.hit !== undefined ? [clock.hit] : null);
  if (!Array.isArray(releases) || !releases.length || releases.length > 64) {
    throw Error('Invalid enemy attack animation');
  }
  if (releases.some((t, i) => !Number.isFinite(t) || t < 0 || t > clock.duration || (i > 0 && t <= releases[i - 1]))) {
    throw Error('Invalid enemy attack animation');
  }
  return clock;
}

/** Normalize any valid clock (canonical or legacy single-hit) into canonical shape. */
export function normalizeEnemyAttackClock(raw) {
  if (!raw || typeof raw !== 'object') return null;
  if (Number.isFinite(raw.duration) && raw.duration > 0) {
    const releases = Array.isArray(raw.releases) && raw.releases.length
      ? raw.releases.map(Number)
      : (Number.isFinite(raw.hit) ? [Number(raw.hit)] : null);
    if (!releases || releases.some(t => !Number.isFinite(t) || t < 0 || t > raw.duration)) return null;
    const maxAnimScale = raw.maxAnimScale !== undefined ? raw.maxAnimScale : raw.maxScale;
    const preDelay = Number.isFinite(raw.preDelay) && raw.preDelay > 0 ? raw.preDelay : 0;
    return {
      clip: typeof raw.clip === 'string' && raw.clip ? raw.clip : 'Attack',
      duration: raw.duration,
      releases,
      hit: releases[0],
      ...(maxAnimScale !== undefined ? { maxAnimScale } : {}),
      ...(preDelay > 0 ? { preDelay } : {}),
    };
  }
  // Legacy Stronghold attackAnim: { clip?, dur, hit }
  const dur = Number(raw.dur);
  if (!Number.isFinite(dur) || dur <= 0) return null;
  const hit = raw.hit != null && Number.isFinite(Number(raw.hit))
    ? Math.min(dur, Math.max(0, Number(raw.hit)))
    : null;
  return {
    clip: typeof raw.clip === 'string' && raw.clip ? raw.clip : null,
    dur,
    hit,
    legacy: true,
  };
}

/**
 * Single timing math for all ordinary enemy attack clocks.
 *
 * Canonical clocks (`duration` + `releases[]`):
 *   - `maxAnimScale` / `maxScale` present: native AbstractAnimatedAbility.UpdatePlaybackSpeed
 *     scale = clamp(interval / duration, 0.1, maxAnimScale >= 0 ? maxAnimScale : Infinity)
 *   - `maxAnimScale` omitted: authored unscaled clock (scale = 1)
 *
 * Legacy Stronghold clocks (`dur` + `hit`):
 *   - compresses only when interval < dur (`speed = dur / interval`), never stretches.
 */
export function scaleAttackClock(clock, interval) {
  if (!clock) return null;
  if (Number.isFinite(clock.duration) && clock.duration > 0) {
    const releases = Array.isArray(clock.releases) && clock.releases.length
      ? clock.releases
      : [Number.isFinite(clock.hit) ? Math.min(clock.duration, Math.max(0, clock.hit)) : clock.duration / 2];
    const maxScale = clock.maxAnimScale !== undefined ? clock.maxAnimScale : clock.maxScale;
    let scale = 1;
    if (maxScale !== undefined && interval > 0 && Number.isFinite(interval)) {
      scale = Math.max(0.1, interval / clock.duration);
      if (maxScale >= 0) scale = Math.min(scale, maxScale);
    }
    const preDelay = Number.isFinite(clock.preDelay) && clock.preDelay > 0 ? clock.preDelay : 0;
    const scaledReleases = releases.map(t => preDelay + t * scale);
    const scaledDuration = preDelay + clock.duration * scale;
    return {
      clip: clock.clip ?? null,
      duration: scaledDuration,
      releases: scaledReleases,
      wind: scaledReleases[0],
      rest: Math.max(0, scaledDuration - scaledReleases[0]),
      scale,
      playbackScale: 1 / scale,
    };
  }
  if (Number.isFinite(clock.dur) && clock.dur > 0) {
    const speed = interval > 0 && Number.isFinite(interval) && interval < clock.dur ? clock.dur / interval : 1;
    const hit = Number.isFinite(clock.hit) ? Math.min(clock.dur, Math.max(0, clock.hit)) : clock.dur / 2;
    const wind = hit / speed;
    const rest = (clock.dur - hit) / speed;
    return {
      clip: clock.clip ?? null,
      duration: wind + rest,
      releases: [wind],
      wind,
      rest,
      scale: 1 / speed,
      playbackScale: speed,
    };
  }
  return null;
}

/** Validate ranged projectile transport parameters. */
export function validateEnemyProjectile(proj) {
  checkAllowedKeys(proj, PROJECTILE_KEYS, 'enemy projectile');
  if (!Number.isFinite(proj.speed) || proj.speed <= 0 || proj.speed > 256) {
    throw Error('Invalid enemy projectile speed');
  }
  if (proj.lifetime !== undefined && (!Number.isFinite(proj.lifetime) || proj.lifetime <= 0 || proj.lifetime > 120)) {
    throw Error('Invalid enemy projectile lifetime');
  }
  if (proj.visual !== undefined && (typeof proj.visual !== 'string' || !proj.visual)) {
    throw Error('Invalid enemy projectile visual');
  }
  if (proj.explodeKind !== undefined && (typeof proj.explodeKind !== 'string' || !proj.explodeKind)) {
    throw Error('Invalid enemy projectile explodeKind');
  }
  if (proj.minDistance !== undefined && (!Number.isFinite(proj.minDistance) || proj.minDistance < 0 || proj.minDistance > 32)) {
    throw Error('Invalid enemy projectile minDistance');
  }
  if (proj.hitDead !== undefined && typeof proj.hitDead !== 'boolean') {
    throw Error('Invalid enemy projectile hitDead');
  }
  if (proj.area !== undefined && proj.area !== null) {
    if (!isPlainObject(proj.area)) throw Error('Invalid enemy projectile area');
    const { kind } = proj.area;
    if (kind === 'circle') {
      if (Object.keys(proj.area).some(k => !['kind', 'radius'].includes(k))
        || !Number.isFinite(proj.area.radius) || proj.area.radius <= 0 || proj.area.radius > 32) {
        throw Error('Invalid enemy projectile area');
      }
    } else if (kind === 'box') {
      if (Object.keys(proj.area).some(k => !['kind', 'width', 'height'].includes(k))
        || !Number.isFinite(proj.area.width) || proj.area.width <= 0 || proj.area.width > 64
        || !Number.isFinite(proj.area.height) || proj.area.height <= 0 || proj.area.height > 64) {
        throw Error('Invalid enemy projectile area');
      }
    } else if (kind === 'tiles') {
      const offsets = proj.area.offsets;
      if (Object.keys(proj.area).some(k => !['kind', 'offsets'].includes(k))
        || !Array.isArray(offsets) || !offsets.length || offsets.length > 64
        || offsets.some(t => !isPlainObject(t) || Object.keys(t).sort().join() !== 'col,row'
          || !Number.isSafeInteger(t.row) || !Number.isSafeInteger(t.col)
          || Math.abs(t.row) > 16 || Math.abs(t.col) > 16)
        || new Set(offsets.map(t => `${t.row},${t.col}`)).size !== offsets.length) {
        throw Error('Invalid enemy projectile area');
      }
    } else {
      throw Error('Invalid enemy projectile area');
    }
  }
  if (proj.element !== undefined && proj.element !== null) {
    if (!isPlainObject(proj.element) || Object.keys(proj.element).sort().join() !== 'ratio,type'
      || !ELEMENTS.has(proj.element.type) || !Number.isFinite(proj.element.ratio) || proj.element.ratio <= 0) {
      throw Error('Invalid enemy projectile element');
    }
  }
  return proj;
}

/** Validate one ordinary enemy attack mode (melee or ranged). */
export function validateEnemyAttackMode(mode) {
  checkAllowedKeys(mode, MODE_KEYS, 'enemy attack mode');
  const clock = mode.clock ?? mode.animation;
  if (mode.clock !== undefined && mode.animation !== undefined) {
    throw Error('Enemy attack mode cannot specify both clock and animation');
  }
  if (clock !== undefined) validateEnemyAttackClock(clock);
  if (mode.applyWay !== undefined && !APPLY_WAYS.has(mode.applyWay)) {
    throw Error(`Invalid enemy attack mode applyWay: ${mode.applyWay}`);
  }
  if (mode.dmgType !== undefined && !DMG_TYPES.has(mode.dmgType)) {
    throw Error(`Invalid enemy attack mode dmgType: ${mode.dmgType}`);
  }
  if (mode.damageScale !== undefined && (!Number.isFinite(mode.damageScale) || mode.damageScale < 0)) {
    throw Error('Invalid enemy attack mode damageScale');
  }
  if (mode.maxTargets !== undefined && (!Number.isSafeInteger(mode.maxTargets) || mode.maxTargets < 1 || mode.maxTargets > 64)) {
    throw Error('Invalid enemy attack mode maxTargets');
  }
  for (const flag of ['noAir', 'groundOnly', 'strikeInReach', 'attackMoves', 'globalRange', 'interruptOnDetach']) {
    if (mode[flag] !== undefined && typeof mode[flag] !== 'boolean') {
      throw Error(`Invalid enemy attack mode flag: ${flag}`);
    }
  }
  if (mode.markerKey !== undefined && (typeof mode.markerKey !== 'string' || !mode.markerKey || mode.markerKey.length > 256)) {
    throw Error('Invalid enemy attack mode markerKey');
  }
  if (mode.projectile !== undefined && mode.projectile !== null) {
    validateEnemyProjectile(mode.projectile);
  }
  return mode;
}

/** Validate a complete per-enemy ordinary attack profile. */
export function validateEnemyAttackProfile(profile) {
  checkAllowedKeys(profile, PROFILE_KEYS, 'enemy attack profile');
  if (profile.combat !== undefined) validateEnemyAttackMode(profile.combat);
  if (profile.attack !== undefined) validateEnemyAttackMode(profile.attack);
  if (profile.modes !== undefined) {
    if (!Array.isArray(profile.modes) || !profile.modes.length || profile.modes.length > 64) {
      throw Error('Invalid enemy attack profile modes');
    }
    for (const mode of profile.modes) validateEnemyAttackMode(mode);
    if (profile.initialMode !== undefined && (!Number.isSafeInteger(profile.initialMode) || !profile.modes[profile.initialMode])) {
      throw Error('Invalid enemy attack profile initialMode');
    }
  } else if (profile.initialMode !== undefined) {
    throw Error('Enemy attack profile initialMode requires modes');
  }
  if (profile.dmgType !== undefined && !DMG_TYPES.has(profile.dmgType)) {
    throw Error(`Invalid enemy attack profile dmgType: ${profile.dmgType}`);
  }
  if (profile.damageScale !== undefined && (!Number.isFinite(profile.damageScale) || profile.damageScale < 0)) {
    throw Error('Invalid enemy attack profile damageScale');
  }
  if (profile.maxTargets !== undefined && (!Number.isSafeInteger(profile.maxTargets) || profile.maxTargets < 1 || profile.maxTargets > 64)) {
    throw Error('Invalid enemy attack profile maxTargets');
  }
  for (const flag of ['noAir', 'groundOnly', 'strikeInReach', 'attackMoves', 'globalRange']) {
    if (profile[flag] !== undefined && typeof profile[flag] !== 'boolean') {
      throw Error(`Invalid enemy attack profile flag: ${flag}`);
    }
  }
  if (profile.targetPriority !== undefined && !PRIORITIES.has(profile.targetPriority)) {
    throw Error(`Invalid enemy attack profile targetPriority: ${profile.targetPriority}`);
  }
  if (profile.priorityTag !== undefined && (typeof profile.priorityTag !== 'string' || !profile.priorityTag)) {
    throw Error('Invalid enemy attack profile priorityTag');
  }
  if (profile.priorityBuff !== undefined && (typeof profile.priorityBuff !== 'string' || !profile.priorityBuff)) {
    throw Error('Invalid enemy attack profile priorityBuff');
  }
  if (profile.priorityNames !== undefined && (!Array.isArray(profile.priorityNames) || profile.priorityNames.some(n => typeof n !== 'string' || !n))) {
    throw Error('Invalid enemy attack profile priorityNames');
  }
  return profile;
}

function normalizeMode(raw, defaults = {}) {
  if (!raw) return null;
  const clockRaw = raw.clock ?? raw.animation ?? null;
  const clock = clockRaw ? normalizeEnemyAttackClock(clockRaw) : null;
  return {
    ...(clock ? { clock } : {}),
    ...(raw.applyWay ?? defaults.applyWay ? { applyWay: raw.applyWay ?? defaults.applyWay } : {}),
    ...(raw.dmgType ?? defaults.dmgType ? { dmgType: raw.dmgType ?? defaults.dmgType } : {}),
    damageScale: raw.damageScale ?? defaults.damageScale ?? 1,
    ...(raw.maxTargets ?? defaults.maxTargets ? { maxTargets: raw.maxTargets ?? defaults.maxTargets } : {}),
    noAir: !!(raw.noAir ?? defaults.noAir),
    groundOnly: !!(raw.groundOnly ?? defaults.groundOnly),
    ...(raw.strikeInReach !== undefined ? { strikeInReach: !!raw.strikeInReach } : (defaults.strikeInReach !== undefined ? { strikeInReach: !!defaults.strikeInReach } : {})),
    ...(raw.attackMoves !== undefined ? { attackMoves: !!raw.attackMoves } : (defaults.attackMoves !== undefined ? { attackMoves: !!defaults.attackMoves } : {})),
    ...(raw.globalRange !== undefined ? { globalRange: raw.globalRange } : (defaults.globalRange !== undefined ? { globalRange: defaults.globalRange } : {})),
    ...(raw.projectile ? { projectile: { ...raw.projectile, ...(raw.projectile.area ? { area: structuredClone(raw.projectile.area) } : {}), ...(raw.projectile.element ? { element: { ...raw.projectile.element } } : {}) } } : {}),
    ...(raw.interruptOnDetach !== undefined ? { interruptOnDetach: raw.interruptOnDetach } : {}),
    ...(raw.markerKey !== undefined ? { markerKey: raw.markerKey } : {}),
    managed: true,
  };
}

/** Normalize a validated profile into an immutable runtime structure. */
export function normalizeEnemyAttackProfile(profile) {
  if (!profile) return null;
  validateEnemyAttackProfile(profile);
  const defaults = {
    dmgType: profile.dmgType,
    damageScale: profile.damageScale,
    maxTargets: profile.maxTargets,
    noAir: profile.noAir,
    groundOnly: profile.groundOnly,
    strikeInReach: profile.strikeInReach,
    attackMoves: profile.attackMoves,
    globalRange: profile.globalRange,
  };
  return {
    ...(profile.combat ? { combat: normalizeMode(profile.combat, { ...defaults, applyWay: 'melee' }) } : {}),
    ...(profile.attack ? { attack: normalizeMode(profile.attack, { ...defaults, applyWay: 'ranged' }) } : {}),
    ...(profile.modes ? { modes: profile.modes.map(m => normalizeMode(m, defaults)), initialMode: profile.initialMode ?? 0 } : {}),
    defaults,
    ...(profile.targetPriority ? { targetPriority: profile.targetPriority } : {}),
    ...(profile.priorityTag ? { priorityTag: profile.priorityTag } : {}),
    ...(profile.priorityBuff ? { priorityBuff: profile.priorityBuff } : {}),
    ...(profile.priorityNames ? { priorityNames: [...profile.priorityNames] } : {}),
  };
}

/**
 * Resolve the active ordinary attack mode for enemy `e` without mutating `e.def`.
 * Precedence:
 *   1. Explicit unified `attackProfile` (on `e.mem.attackProfile` or `e.def.attackProfile`)
 *   2. Explicit legacy `e.def.attackAnim` (Stronghold records & legacy custom adapters)
 *   3. Default extracted prefab clocks (`e.mem.nativeAttackClocks`, native combat)
 */
export function resolveEnemyAttackMode(e) {
  const profile = e.mem?.attackProfile ?? e.def?.attackProfile ?? null;
  if (profile) {
    let mode = null;
    if (Array.isArray(profile.modes) && profile.modes.length) {
      const idx = Number.isInteger(e.mem?.attackModeIndex) ? e.mem.attackModeIndex : (profile.initialMode ?? 0);
      mode = profile.modes[idx] ?? profile.modes[0];
    } else {
      mode = e.blockedBy ? (profile.combat ?? profile.attack ?? null) : (profile.attack ?? profile.combat ?? null);
    }
    if (mode) {
      // If the profile sets combat parameters (e.g. projectile or damageScale) without its own clip,
      // inherit the verified default prefab clock when available rather than losing timing.
      if (!mode.clock && e.mem?.nativeAttackClocks) {
        const defClock = e.blockedBy
          ? (e.mem.nativeAttackClocks.combat ?? e.mem.nativeAttackClocks.attack)
          : (e.mem.nativeAttackClocks.attack ?? e.mem.nativeAttackClocks.combat);
        if (defClock) return { ...mode, clock: defClock };
      }
      return mode;
    }
    // Profile with only enemy-level defaults (no combat/attack/modes sub-objects):
    const defClock = e.mem?.nativeAttackClocks && (e.blockedBy
      ? (e.mem.nativeAttackClocks.combat ?? e.mem.nativeAttackClocks.attack)
      : (e.mem.nativeAttackClocks.attack ?? e.mem.nativeAttackClocks.combat));
    return {
      ...profile.defaults,
      ...(defClock ? { clock: defClock } : {}),
      managed: true,
    };
  }
  const a = e.def?.attackAnim;
  if (a && a.dur > 0) {
    return { clock: a, legacy: true };
  }
  const clocks = e.mem?.nativeAttackClocks;
  if (clocks) {
    const c = e.blockedBy ? (clocks.combat ?? clocks.attack) : (clocks.attack ?? clocks.combat);
    if (c && c.duration > 0) return { clock: c, fromDefaultTable: true };
  }
  return null;
}

/**
 * Attach a normalized ordinary attack profile to a spawned enemy without mutating `e.def`.
 * Sets up shared targeting filters (`noAir`/`groundOnly`, `maxTargets`, `targetPriority`, `globalRange`).
 */
export function applyEnemyAttackProfile(e, rawProfile) {
  const profile = rawProfile?.defaults && (rawProfile.combat || rawProfile.attack || rawProfile.modes || rawProfile.defaults)
    ? rawProfile
    : normalizeEnemyAttackProfile(rawProfile);
  if (!profile) return null;
  e.mem.attackProfile = profile;
  if (profile.modes) e.mem.attackModeIndex = profile.initialMode ?? 0;

  const active = () => resolveEnemyAttackMode(e);
  if (profile.targetPriority) e.profile.targetPriority = profile.targetPriority;
  if (profile.priorityTag) e.profile.priorityTag = profile.priorityTag;
  if (profile.priorityBuff) e.profile.priorityBuff = profile.priorityBuff;
  if (profile.priorityNames) e.profile.priorityNames = profile.priorityNames;
  const initial = active();
  if (initial?.globalRange !== undefined) e.profile.globalRange = initial.globalRange;
  else if (profile.defaults?.globalRange !== undefined) e.profile.globalRange = profile.defaults.globalRange;

  const hasDualCombat = !!(profile.combat && profile.attack && profile.combat.applyWay === 'melee');
  const needsFilter = hasDualCombat || !!(profile.defaults?.noAir || profile.defaults?.groundOnly
    || profile.combat?.noAir || profile.combat?.groundOnly
    || profile.attack?.noAir || profile.attack?.groundOnly
    || profile.modes?.some(m => m.noAir || m.groundOnly));
  if (needsFilter) {
    const prior = e.profile.canTarget;
    e.profile.canTarget = unit => {
      const m = active();
      if (m?.groundOnly && unit !== e.blockedBy && unit.isFlying) return false;
      if (m?.noAir && unit !== e.blockedBy && unit.isFlying) return false;
      if (e.blockedBy && hasDualCombat && m === profile.combat && unit !== e.blockedBy) return false;
      return !prior || prior(unit);
    };
  }
  return profile;
}

/** Switch an enemy's active mode index cleanly without cloning `e.def`. */
export function setEnemyAttackMode(e, index) {
  const profile = e.mem?.attackProfile ?? e.def?.attackProfile;
  if (!profile?.modes || !profile.modes[index]) throw Error(`Invalid enemy attack mode index: ${index}`);
  const prev = profile.modes[e.mem.attackModeIndex ?? profile.initialMode ?? 0];
  e.mem.attackModeIndex = index;
  const next = profile.modes[index];
  if (next.globalRange !== undefined) e.profile.globalRange = next.globalRange;
  else if (prev?.globalRange !== undefined || profile.defaults?.globalRange !== undefined) {
    e.profile.globalRange = profile.defaults?.globalRange ?? false;
  }
  if (prev?.interruptOnDetach && e.mem._pendingAttack) {
    e.mem._pendingAttack = null;
    e.atkStandUntil = -Infinity;
  }
  return next;
}
