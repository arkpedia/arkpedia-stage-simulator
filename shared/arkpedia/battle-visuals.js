// SPDX-License-Identifier: GPL-3.0-or-later
// What a battle should show beyond its bodies: how a shot looks, which protection a unit has, and the marks and areas a
// skill puts on the board. It only reads the battle; public/arkpedia/battle-effects.js draws the result. Where
// the client has an effect of its own (client-acts.js, client-shots.js) that is shown instead of the simulator's drawing.
const ARTS = 0xb36bff, HEAL = 0x3fe07a, PHYS = 0xffc45a, TRUE = 0xffffff;
const ENEMY = { phys: 0xff6a3a, arts: 0xf05ad0, true: 0xffd0d0, heal: HEAL };
const ALLY = { phys: PHYS, arts: ARTS, true: TRUE, heal: HEAL };
const LOBBED = new Set(['bomb', 'lob', 'grenade', 'mortar', 'shell', 'droneBomb']);
const SKILL_CLIP = /skill/i;
export const clipOf = visual => typeof visual === 'string' ? visual : visual?.animation ?? visual?.clip ?? visual?.loop ?? '';

/** Whether a unit's strike right now is one of its skills: its skill is on, or its attack plays a skill's clip. */
export function skillStrike(unit) {
  if (!unit) return false;
  if (unit.side === 'enemy') return SKILL_CLIP.test(String(clipOf(unit.profile?.attackVisual) ?? ''));
  return !!unit.skill?.active && unit.skill.kind !== 'passive';
}

/** What a shot is made of: phys, arts, true or heal. */
function shotType(projectile) {
  const { source, target, visual } = projectile, type = source?.profile?.dmgType ?? source?.def?.dmgType;
  if (type === 'heal' || visual === 'heal' || visual === 'orb' && source && target && source.side === target.side) return 'heal';
  if (type === 'arts' || type === 'true') return type;
  return visual === 'bolt' || visual === 'arts' || visual === 'orb' && !type ? 'arts' : 'phys';
}

/** How to draw a projectile, or null for one something else already draws. Ask once, when it is launched. */
export function shotStyle(projectile) {
  const data = projectile.data ?? {};
  if (data.arkpediaInvisible || data.enemyTileTrigger || data.stageCart != null || projectile.visual === 'none') return null;
  if (data.inesRetrieval) return { type: 'phys', look: 'shadow', color: 0x7a5cc8, strong: true, lob: false };
  const type = shotType(projectile), enemy = projectile.source?.side === 'enemy';
  const lob = LOBBED.has(projectile.visual) || data.lemuenBombardment != null;
  return { type, lob, strong: data.stageTurret != null || data.lemuenBombardment != null || data.skillShot === true || skillStrike(projectile.source),
    look: lob ? 'shell' : type === 'phys' || type === 'true' ? 'arrow' : 'orb', color: (enemy ? ENEMY : ALLY)[type],
    falls: data.lemuenBombardment != null };
}

const live = u => !!u?.alive && u.deployed !== false && !u.hidden;

/** Invulnerability that the client draws as a flickering cloak: Faust's, for the first minutes of his fight. */
const CLOAKS = new Set(['faust_t_invi']);

/** Whether nothing can hurt a unit for now, where that is worth showing: an operator is safe only during its own cuts and changes, which the client leaves unmarked. */
const seenInvulnerable = unit => !!unit.s?.flags?.invulnerable && unit.side === 'enemy' && unit.kind !== 'device';

/** A unit's barriers. `amount` is a share of its maximum HP, `hits` the number of whole hits still blocked. */
/** Bar colours of elemental injury. */
export const ELEMENT_COLOUR = Object.freeze({ neural: 0x1fc4a4, erosion: 0x4a9ce0, burn: 0xf0702c, apoptosis: 0xa98fd0, necrosis: 0xa98fd0, rampage: 0xe8405f });
/** The elemental injury to show over a unit: a burst that runs (its time left), else the fullest gauge. */
export function elementGauge(u) {
  let best = null;
  for (const [element, value] of Object.entries(u.elem ?? {})) {
    const burst = u.buffs?.find(b => b.key === `${element}Burst`);
    if (burst) return { element, burst: true, fraction: Number.isFinite(burst.duration) && burst.duration > 0 ? Math.max(0, Math.min(1, burst.timeLeft / burst.duration)) : 1 };
    const fraction = Math.min(1, value / (u.gaugeMax || 1000));
    if (value > 0 && fraction > (best?.fraction ?? 0)) best = { element, burst: false, fraction };
  }
  return best;
}
export function protection(unit) {
  const max = unit.s?.maxHp > 0 ? unit.s.maxHp : 1;
  let hits = 0, sanctuary = null, cloaked = false;
  for (const buff of unit.buffs ?? []) {
    if (buff.shieldHits > 0 && Number.isFinite(buff.shieldHits)) hits += buff.shieldHits;
    if (buff.status === 'sanctuary') sanctuary = buff;
    if (CLOAKS.has(buff.key)) cloaked = true;
  }
  const amount = Math.max(0, unit.s?.shield ?? 0) / max, invulnerable = seenInvulnerable(unit);
  // Haruka's bubble bursts a set time after its first hit; `burst` is when.
  const owner = sanctuary?.source?.mem?.harukaOwner, burst = owner?.bubbles?.get?.(unit)?.burstAt ?? null;
  const kind = owner && sanctuary ? 'bubble' : invulnerable ? cloaked ? 'cloak' : 'invulnerable' : amount > 0 ? 'shield' : hits > 0 ? 'hits' : sanctuary ? 'sanctuary' : null;
  return { kind, amount, hits, burst, owner: kind === 'bubble' ? sanctuary.source : null };
}

const STATUS_ORDER = ['freeze', 'stun', 'sleep', 'levitate', 'fear', 'bind', 'cold', 'silence', 'disarm', 'fragile', 'slow', 'weaken', 'invulnerable', 'stealth'];
const STATUS_OF = { sluggish: 'slow', artsFragile: 'fragile', physFragile: 'fragile', elemFragile: 'fragile', defDown: 'weaken', resDown: 'weaken', tremble: 'fear' };

/** The conditions worth an icon over a unit, most disabling first. */
export function statusIcons(unit, limit = 4) {
  if (unit.kind === 'device') return [];
  const flags = unit.s?.flags ?? {}, found = new Set();
  if (flags.freeze) found.add('freeze'); else if (flags.sleep) found.add('sleep');
  else if (flags.levitate) found.add('levitate'); else if (flags.stun) found.add('stun');
  for (const key of ['cold', 'bind', 'silence', 'fear']) if (flags[key]) found.add(key);
  if (seenInvulnerable(unit)) found.add('invulnerable');
  if (flags.stealth || flags.camou) found.add('stealth');
  for (const buff of unit.buffs ?? []) {
    const key = STATUS_OF[buff.status] ?? buff.status;
    if (STATUS_ORDER.includes(key) && !['stun', 'freeze', 'sleep', 'levitate'].includes(key)) found.add(key);
  }
  return STATUS_ORDER.filter(key => found.has(key)).slice(0, limit);
}

/**
 * Marks and areas of skills that act away from the operator. Kinds:
 *  - lock: a target chosen for a later strike (`progress` 0 to 1 while an aim closes);
 *  - impact: a strike on its way to a point (`progress` to its landing, `r` the area it hits);
 *  - lane: the line a turret shoots along;
 *  - field: tiles an effect covers, with the direction it faces.
 */
export function skillMarks(battle) {
  const marks = [];
  if (!battle) return marks;
  for (const unit of battle.allyUnits ?? battle.units) {
    const lemuen = unit.mem?.lemuenController;
    if (!lemuen) continue;
    const aim = lemuen.aiming?.state;
    if (aim && live(aim.target)) marks.push({ id: `aim:${unit.id}`, kind: 'lock', x: aim.target.x, y: aim.target.y, target: aim.target, source: unit,
      progress: Math.max(0, Math.min(1, (battle.time - aim.startedAt) / Math.max(.01, aim.expires - aim.startedAt))) });
    const volley = lemuen.bombardment;
    for (const mark of volley?.marks ?? []) marks.push({ id: `mark:${mark.attackId}`, kind: 'lock', x: mark.x, y: mark.y, target: live(mark.target) ? mark.target : null, source: unit, progress: 1 });
    for (const shell of volley?.emitted ?? []) {
      const lands = shell.bornAt + shell.delay + volley.childLifetime;
      if (battle.time >= lands || shell.expired) continue;
      marks.push({ id: `shell:${shell.attackId}`, kind: 'impact', x: shell.to.x, y: shell.to.y, r: volley.selected['attack@dist_2'], source: unit,
        progress: (battle.time - shell.bornAt) / Math.max(.01, lands - shell.bornAt) });
    }
  }
  // A turret shoots along its lane whoever stands there, so the lane is what to look at: `progress` is its aim.
  for (const turret of battle.stageTurrets?.entries.values() ?? []) {
    if (!live(turret.unit) || turret.state === 'spent') continue;
    const { direction, release } = turret.spec;
    marks.push({ id: `lane:${turret.id}`, kind: 'lane', x: turret.unit.x, y: turret.unit.y, dir: direction, reach: turret.spec.speed * turret.spec.lifetime,
      charge: deviceCharge(battle, turret.unit), progress: turret.cast == null ? null : Math.min(1, turret.cast / Math.max(.01, release)) });
  }
  const sentry = battle.inesState?.sentry;
  if (sentry) marks.push({ id: 'ines', kind: 'field', x: sentry.x, y: sentry.y, dir: sentry.dir, tiles: sentry.range, body: 'char_4087_ines', color: 0x7a5cc8 });
  return marks;
}

/** How charged a device is, 0 to 1; null when it does not charge. A turret stays full while it aims and is empty once it has fired. */
export function deviceCharge(battle, unit) {
  const turret = battle?.stageTurrets?.entries.get(unit.mem?.stageDeviceId);
  if (turret) return turret.cast != null ? 1 : Math.max(0, Math.min(1, turret.sp / Math.max(1, turret.spec.spCost)));
  const skill = unit.skill;
  return skill?.spCost > 0 && !skill.noSkill ? skill.active ? 1 : Math.max(0, Math.min(1, skill.sp / skill.spCost)) : null;
}

/**
 * Whether damage needs a line back to whoever dealt it: an attack from afar, and no shot of theirs `arrived` with it.
 * Auras, talents and areas (`applyWay` none) are no attacks.
 */
export function needsTrace({ source, target, tags = [], applyWay }, arrived) {
  if (!source || !target || source === target || source.side === target.side || source.kind === 'device') return false;
  if (tags.some(tag => /(^|:)(dot|bleed|burn|poison)/i.test(tag)) || applyWay === 'melee' || applyWay === 'none' || arrived.has(source.id)) return false;
  return Math.hypot(source.x - target.x, source.y - target.y) > 1.6;
}
