// SPDX-License-Identifier: GPL-3.0-or-later
// Plays the client's own effects of strikes, skills and conditions (public/arkpedia/client-shots.js draws them): a flash
// as a unit strikes, a hit on whom it struck, a glow for as long as a skill or a condition lasts. Every method says
// whether it played something, so the caller can draw its own effect where the client's is not here.
import { dirVec } from '/shared/direction.js';
import { SHOT_HEIGHT } from '/js/render/fx.js';
import { loops, spans } from '/shared/arkpedia/client-effect.js';
import { actOf, chosenSkill, knownTo, projectileOf, skillActOf, strikingSkill, wornEffects } from '/shared/arkpedia/shot-art.js';
import { skillStrike } from '/shared/arkpedia/battle-visuals.js';
import { AREAS, ARRIVES, BEGINS, TILES, carriedEffects, conditionEffect, effectsOf } from '/shared/arkpedia/later-cn-effects.js';
import { BANGS, droneEffects, droneRow, dronesOf } from '/shared/arkpedia/drones.js';
import { boneOffset, bonePlace, bodyFrame, feetOf, hoverPoint, mountBones, onBone } from '/shared/arkpedia/body-mounts.js';
import { buffShow, castOf, deathOf, kitEffects, kitOf, kitShot, prefabOf, risesOf, shownBuffs, shownEffects, strikesOf } from '/shared/arkpedia/enemy-kits.js';
import { resolveEnemyAttackMode, scaleAttackClock } from '/shared/arkpedia/enemy-attack-profile.js';
import { LATER_CN_OPERATORS } from '/shared/arkpedia/later-cn-operators.js';

/** The client's effect of each condition that shared/arkpedia/battle-visuals.js names. */
export const CONDITIONS = { stun: 'buff_stun', freeze: 'buff_frozen', sleep: 'buff_sleep', cold: 'buff_cold', silence: 'buff_silence', bind: 'common_root_01', levitate: 'common_levitate_01', fear: 'common_buff_fear', fragile: 'buff_ fragile_01', slow: 'buff_sluggish', stealth: 'common_invisible' };
/** The client's effect of a protection, of what a skill puts on the board, and of a bubble that bursts (for the skill it was made with). */
export const PROTECTIONS = { bubble: 'haruka_talent_01_buff', shield: 'common_shield_01', invulnerable: 'common_invincible_01' };
const MARKS = { lock: { s2: 'lemuen_skill_02_crosshair_02', s3: 'lemuen_skill_03_crosshair_02' }, impact: 'lemuen_skill_03_crosshair_range', lanes: 'ines_range_01', label: 'ines_label_01' };
const BURSTS = { s2: 'haruka_skill_02_hit_range', s3: 'haruka_skill_03_hit' };
const COMMON = { deploy: 'common_char_birth_01', fall: 'common_char_die_01', defeat: 'common_enemy_die_01', heal: 'common_heal_hit_01' };
/** Effects that a condition or a protection shows already. */
const SHARED = new Set([...Object.values(CONDITIONS), ...Object.values(PROTECTIONS)]);
/** What a strike of Ascalon's shows on Theresis' shield, in turn. */
const SHIELD_STRUCK = ['enemy_mpascl_hit_01', 'enemy_mpascl_hit_02', 'enemy_mpascl_hit_04', 'enemy_mpascl_hit_03'];
const FACES = ['UP', 'RIGHT', 'DOWN', 'LEFT'], HEAL_GAP = .4, STRIKE_AFTER = 1.5;

/**
 * The swirl of a stun lies almost flat, and seen from low rows it would be a mere line. It is tipped towards the viewer so
 * that it always has the shape it has in the client's middle rows, a little less than half as high as it is wide.
 */
function swirl(frame, projection) {
  const { y } = projection.projectSeen(frame.x, frame.y, frame.h, {}), tip = .297 - Math.atan((projection.cy - y) / projection._k), c = Math.cos(tip), s = Math.sin(tip);
  return { ...frame, matrix: [1, 0, 0, frame.x, 0, c, -s, frame.y, 0, -s, -c, frame.h] };
}
export class ClientActs {
  constructor(effects, art) {
    this.board = { char_4193_lemuen: [MARKS.lock.s2, MARKS.lock.s3, MARKS.impact], char_4087_ines: [MARKS.lanes, MARKS.label], char_4202_haruka: [PROTECTIONS.bubble, 'haruka_talent_01_buff_hit', ...Object.values(BURSTS)] };
    this.effects = effects; this.art = art; this.lasting = new Map(); this.due = []; this.last = new Map(); this.struck = new Map(); this.away = new Map(); this.turns = new Map(); this.held = new Map(); this.shields = new Map();
    this.art.ask([...Object.values(COMMON), ...Object.values(CONDITIONS), PROTECTIONS.shield, PROTECTIONS.invulnerable]);
  }
  /** Asks for what an operator's skills put on the board. */
  prepare(id) {
    if (this.board[id]) { this.art.ask(this.board[id]); delete this.board[id]; }
    this.art.whenReady(table => { this.art.ask(wornEffects(table, id)); if (table.drones?.[id]) this.art.ask([...new Set([...effectsOf(table, id), ...droneEffects(table, id)])]); });
    if (LATER_CN_OPERATORS[id]) this.art.whenReady(table => this.art.ask(effectsOf(table, id)));
  }
  /** Asks for all that an enemy of the stage may show. */
  prepareEnemy(record, id) { this.art.whenReady(table => this.art.ask([...kitEffects(table, record?.prefabKey ?? id), .../_mpascl(_\d)?$/.test(id) ? SHIELD_STRUCK : []])); }
  /** The skill a strike that is over by now belonged to: one that only changes the next attack has ended with it. */
  slot(battle, unit) { return strikingSkill(unit, skillStrike(unit) || this.struck.get(unit.id) === battle.time); }
  /** Notes an attack as it is made. */
  note(battle, unit, isSkill) { if (isSkill) this.struck.set(unit.id, battle.time); }
  act(unit, skill) {
    const { table } = this.art; if (!table) return null;
    const usual = unit?.side === 'enemy' ? strikesOf(kitOf(table, prefabOf(unit)), unit) : null, act = actOf(table, unit?.defId, skill);
    return usual ? { ...usual, ...act } : act;
  }
  own(unit) { return this.art.table && skillActOf(this.art.table, unit?.skill?.def?.id); }
  /** The effect an entry names for the way a unit faces. */
  named(entry, unit) { const n = entry.n ?? entry; return Array.isArray(n) ? n[Math.max(0, FACES.indexOf(unit.dir ?? 'RIGHT'))] : n; }
  /** The bone of a unit's body that carries what sits at a mount point, or null. */
  bone(view, at) {
    const names = onBone(at) && this.art.table ? mountBones(this.art.table, view.unit.defId, at, view.back) : [];
    return names.length ? bonePlace(this.effects.stage.views.get(view.id)?.actor.spine?.skeleton, names, !this.art.table.mounts[view.unit.defId].still?.includes(at)) : null;
  }
  /** Where an effect sits on a unit and the way it points: `toward` is whom the unit strikes, `from` who struck it. `held`: it stays with the unit. `hover`: the point where a drone keeps, if the effect names none. */
  frame(name, view, toward, from, held = false, hover = 0) {
    const { spec } = this.art.specs.get(name) ?? {}, { unit } = view, at = spec?.at || hover, { effects } = this, bone = this.bone(view, at);
    if (bone && spec && spec.turns !== 2 && (held || at >= 8)) {
      const body = effects.stage.views.get(view.id).actor.spine;
      return bodyFrame({ x: view.x, y: view.y, h: view.z, facing: view.facing, bone, size: this.art.table.mounts[unit.defId].size, feet: feetOf(body) });
    }
    const place = this.boardFrame(spec, at, view, toward, from);
    return bone ? { ...place, ...this.boneSpot(view, bone) } : place;
  }
  /** Where a bone of a body is over the board. */
  boneSpot(view, bone) {
    const beside = boneOffset(bone, view.facing), { row, up } = this.effects.stage.projection.lean(beside.up);
    return { x: view.x + beside.x, y: view.y + row, row: view.y, h: view.z + (view.hover ?? 0) + up };
  }
  boardFrame(spec, at, view, toward, from) {
    const { unit } = view, { effects } = this;
    const share = at === 2 ? SHOT_HEIGHT.aim : at === 4 ? 1 : onBone(at) ? SHOT_HEIGHT.launch : 0;
    const spot = share ? effects.bodyPlace(view, share) : { x: view.x, y: view.y, h: view.z + (view.hover ?? 0) + .02 };
    // The client mirrors one kind of effect left and right, turns another all the way, and leaves the rest as they are.
    const place = { ...spot, angle: 0, mirror: spec?.turns === 1 && (from ? from.x > view.x + .01 : view.facing < 0) };
    if (spec?.turns !== 2) return place;
    const [a, b] = from ? [from, view] : [view, toward], [dr, dc] = a && b ? [b.y - a.y, b.x - a.x] : unit.side !== 'enemy' && unit.dir ? dirVec(unit.dir) : [0, view.facing < 0 ? -1 : 1];
    return { ...place, angle: Math.atan2(dr, dc) };
  }
  play(name, view, toward, from, hover = 0) {
    // A mesh alone that no clip moves would only stand there.
    const spec = name && this.art.spec(name);
    if (!spec || !spec.span && !spec.nodes.some(node => node.particles)) return false;
    const place = () => this.frame(name, view, toward, from, !!hover, hover), effect = this.art.play(name, place());
    effect.track = () => view.unit.alive ? place() : effect.frame;
    return true;
  }
  /** A unit begins a strike at another. Flashes of the blow itself wait for the end of its wind-up. */
  strike(battle, source, target, windup = 0) {
    const act = this.act(source.unit, windup > 0 ? strikingSkill(source.unit, skillStrike(source.unit)) : this.slot(battle, source.unit)), key = `${source.id}:cast`;
    // One strike at several targets is still one flash.
    if (!act || this.last.get(key) === battle.time) return;
    this.last.set(key, battle.time);
    const close = near(source, target), later = (seconds, entry, view, toward, from) => this.due.push({
      at: battle.time + seconds, name: this.named(entry, view.unit), source: view, target: toward, from,
      deployment: view.unit.deploySeq, actor: source.unit, actorDeployment: source.unit.deploySeq, epoch: source.unit.attackControlEpoch,
    });
    for (const entry of (close ? act.nearCast ?? act.cast : act.cast ?? act.nearCast) ?? []) {
      if (entry.end) later(windup + afterStrike(source.unit), entry, source, target);
      else if (entry.late && windup > 0) later(windup, entry, source, target);
      else this.play(this.named(entry, source.unit), source, target);
    }
    // What shows on whom it aims at; the blows of this attack are counted from here.
    for (const entry of (close ? act.nearTarget ?? act.target : act.target ?? act.nearTarget) ?? []) if (entry.late && windup > 0) later(windup, entry, target, null, source); else this.play(this.named(entry, target.unit), target, null, source);
    if (act.groups || act.nearGroups) for (const key of this.turns.keys()) if (key.startsWith(`${source.id}>`)) this.turns.delete(key);
  }
  /** Whether the client has effects for the strikes of a unit. One it has none for gets our line. */
  knows(unit) { const { table } = this.art; return !!table && (knownTo(table, unit.defId) || unit.side === 'enemy' && !!strikesOf(kitOf(table, prefabOf(unit)), unit)); }
  /** What a shot without a flight shows on whom it strikes: the kits deal such damage without sending a shot. */
  impact(unit, slot) { const shot = this.art.table && projectileOf(this.art.table, unit.defId, slot); return shot && !shot.fly && shot.hit || []; }
  /** What an enemy's cast shows on whom it struck at `time`: at the strike, or for as long as a channel lasts. Its damage often is no attack. */
  castHit(source, target, time) {
    const { table } = this.art, cast = source.isEnemy && table ? castOf(kitOf(table, prefabOf(source.unit)), source.unit, time) : null, since = cast && time - cast.at - cast.hit;
    if (!cast || since < -1e-6 || cast.row.clip && since > .1) return false;
    return [...cast.row.hit ?? [], ...cast.target === target.id ? cast.row.main ?? [] : []].map(name => this.play(name, target, null, source)).some(Boolean);
  }
  /** A blow lands that no shot carried. */
  hit(battle, source, target) {
    const act = this.act(source.unit, this.slot(battle, source.unit));
    const instant = battle.time - (source.skillAt ?? -9) < STRIKE_AFTER && this.own(source.unit)?.strike;
    const close = near(source, target), pick = (one, other) => close ? act?.[one] ?? act?.[other] : act?.[other] ?? act?.[one], blows = pick('nearGroups', 'groups'), turn = `${source.id}>${target.id}`, nth = this.turns.get(turn) ?? 0;
    // Each blow of one attack may have its own.
    if (blows) this.turns.set(turn, nth + 1);
    const usual = pick('nearHit', 'hit'), names = instant || (blows || usual) && [...usual ?? [], ...blows?.[Math.min(nth, blows.length - 1)] ?? []] || this.impact(source.unit, this.slot(battle, source.unit));
    return names.map(name => this.play(name, target, null, source)).some(Boolean);
  }
  /** A skill starts. Whether the client shows something for it. */
  skill(battle, view) {
    view.skillAt = battle.time;
    const act = this.own(view.unit);
    const played = (act?.start ?? []).map(entry => this.play(this.named(entry, view.unit), view)).some(Boolean);
    return played || !!act?.buff?.some(name => this.art.spec(this.named(name, view.unit)));
  }
  deploy(view) { return this.play(ARRIVES[view.unit.defId] ?? COMMON.deploy, view) || this.play(COMMON.deploy, view); }
  die(view) {
    const death = view.isEnemy ? deathOf(kitOf(this.art.table, prefabOf(view.unit)), view.unit) : null;
    // Some leave without an effect.
    if (death === 0 || death && this.play(death, view)) return true;
    return view.unit.defId?.startsWith('token_') && this.play(ARRIVES[view.unit.defId], view) || this.play(view.isEnemy ? COMMON.defeat : COMMON.fall, view);
  }
  heal(battle, view) {
    const key = `${view.id}:heal`, before = this.last.get(key) ?? -9;
    if (battle.time - before < HEAL_GAP) return true;
    if (!this.play(COMMON.heal, view)) return false;
    this.last.set(key, battle.time); return true;
  }
  /** Keeps an effect going until the next frame that does not ask for it. `place` gives its frame. Whether it is here. */
  keep(key, name, place) {
    const old = this.lasting.get(key);
    if (old && old.name === name) { old.kept = true; old.effect.frame = place(); return true; }
    if (!name || !this.art.spec(name)) return false;
    old?.effect.stop();
    const effect = this.art.play(name, place()); effect.held = true;
    this.lasting.set(key, { name, effect, kept: true });
    return true;
  }
  /** Takes a kept effect away at once: another takes its place. */
  drop(key) { const old = this.lasting.get(key); if (old) { this.art.running.delete(old.effect); this.lasting.delete(key); } }
  /** Whether an effect that is here goes on until it is stopped. */
  goesOn(name) { const spec = this.art.spec(name); return !!spec && loops(spec); }
  /** Whether an effect shows with the clip that a body plays right now: the client leaves some out during others. */
  fits(name, view) {
    const { only, never } = this.art.spec(name) ?? {}, clip = (only || never) && this.effects.stage.views.get(view.id)?.actor.current;
    return !clip || !never?.includes(clip) && (!only || only.includes(clip));
  }
  keepOn(key, name, view, hover = 0) {
    if (!name) return false;
    if (!this.fits(name, view)) { this.drop(`${view.id}:${key}`); return true; }
    return this.keep(`${view.id}:${key}`, name, () => { const frame = this.frame(name, view, null, null, true, hover); return name === CONDITIONS.stun ? swirl(frame, this.effects.stage.projection) : frame; });
  }
  /** A point of the board, for what lies on it. */
  spot(x, y, dir) { const [dr, dc] = dir ? dirVec(dir) : [0, 1]; return { x, y, h: this.effects.stage.heightAt(Math.round(y), Math.round(x)) + .02, angle: Math.atan2(dr, dc) }; }
  /** A mark of a skill (see skillMarks). `nth` counts the locks on one target: one crosshair stands for them all. */
  mark(mark, nth = 0) {
    if (mark.kind === 'impact') return this.keep(mark.id, MARKS.impact, () => this.spot(mark.x, mark.y));
    if (mark.kind === 'field') { const place = () => this.spot(mark.x, mark.y, mark.dir); this.keep(`${mark.id}:label`, MARKS.label, place); return this.keep(mark.id, MARKS.lanes, place); }
    if (mark.kind !== 'lock' || nth) return false;
    const view = mark.target && this.effects.views.get(mark.target.id), name = MARKS.lock[chosenSkill(mark.source)];
    return this.keep(mark.id, name, () => view ? { ...this.spot(view.x, view.y), ...this.effects.bodyPlace(view, SHOT_HEIGHT.aim) } : { ...this.spot(mark.x, mark.y), h: this.spot(mark.x, mark.y).h + .4 });
  }
  /** What lies on the ground for a time. */
  area(zone) { return !!zone.effect && this.keep(`zone:${zone.effect}:${zone.x}:${zone.y}:${zone.start}`, AREAS[zone.effect], () => this.spot(zone.x, zone.y)); }
  /** What lies on every tile of an area that follows its operator. */
  tiles({ id, mem: { tileEffects: { name, keys } } }) {
    const { rows, cols } = this.effects.stage.data.stage.geometry;
    for (const key of keys) { const r = Math.floor(key / 21), c = key % 21; if (r >= 0 && r < rows && c >= 0 && c < cols) this.keep(`tile:${id}:${key}`, TILES[name], () => this.spot(c, r)); }
  }
  /** A drone strikes: the client's next effect in turn, or its last when it blows itself up. */
  droneStrike({ owner, target, slot, bang }) {
    const view = this.effects.views.get(target.id), key = `${owner.id}:${slot}:turn`, turn = this.turns.get(key) ?? 0;
    const drone = this.art.table && droneRow(this.art.table, owner.defId, chosenSkill(owner))[slot], strikes = owner.mem?.rockOverload && drone?.overHit || drone?.hit;
    if (!view || !strikes?.length) return false;
    this.turns.set(key, turn + 1);
    if (bang && BANGS[owner.defId]) return BANGS[owner.defId][turn % 4].map(name => this.play(name, view)).some(Boolean);
    return this.play(strikes[turn % strikes.length], view);
  }
  /** What a unit shows all the time, or as long as a skill or its usual attack lasts. */
  wears(unit, view, stopped) {
    if (!this.art.table || unit.hidden) return;
    const skill = this.own(unit)?.buff?.map(entry => this.named(entry, unit)) ?? [];
    const slot = unit.skill?.active ? chosenSkill(unit) : 'attack', hover = hoverPoint(this.art.table, unit.defId, slot);
    for (const name of wornEffects(this.art.table, unit.defId, slot)) {
      if (unit.skill?.active && skill.includes(name) || stopped?.has(name)) continue;
      if (BEGINS[name] && !this.lasting.has(`${view.id}:wear:${name}`)) this.play(BEGINS[name], view, null, null, hover);
      this.keepOn(`wear:${name}`, name, view, hover);
    }
  }
  /** What the client's table says of a unit's phase, cast and buffs. Buffs an enemy gives show on whoever holds them. */
  kit(battle, unit, view) {
    const { table } = this.art; if (!table) return;
    const life = `${unit.id}:${unit.deploySeq ?? 0}`, kit = unit.side === 'enemy' ? kitOf(table, prefabOf(unit)) : null, before = this.held.get(life);
    const state = before ?? { buffs: new Map(), stopped: new Set((unit.mem?.enemyStops ?? []).flatMap(name => buffShow(table, name)?.stops ?? [])), nth: 0, cast: null, ends: [] }; if (!before) this.held.set(life, state);
    // Whoever is seen for the first time in the middle of a fight (after a skip) has these behind it.
    const fresh = !!before || !this.effects.stage.standing, once = names => { if (fresh) for (const name of names ?? []) this.play(name, view); };
    if (!before && kit?.birth) once([kit.birth]);
    const now = shownBuffs(table, unit);
    for (const [key, shows] of now) if (!state.buffs.has(key)) { for (const name of shows.stops ?? []) state.stopped.add(name); once(shows.start); }
    for (const [key, shows] of state.buffs) if (!now.has(key)) once(shows.end);
    state.buffs = now;
    for (const name of shownEffects(table, unit, battle.time)) if (!SHARED.has(name) && !state.stopped.has(name)) this.keepOn(`wear:${name}`, name, view);
    if (!kit) return state;
    const cast = castOf(kit, unit, battle.time), key = cast && `${cast.name}:${cast.at}`;
    const aim = cast?.target != null ? this.effects.views.get(cast.target) : null, aimed = aim?.unit.alive ? aim : null;
    if (key !== state.cast) {
      once(state.ends); state.ends = [];
      if (key) for (const entry of cast.row.start ?? []) {
        const name = this.named(entry, unit);
        // What rises with it is kept below, for as long as the cast lasts.
        if (cast.rises && this.goesOn(name) && risesOf(kit, unit).includes(name)) continue;
        if (entry.end) state.ends.push(name);
        else if (entry.late && cast.hit > 0) this.due.push({ at: cast.at + cast.hit, name, source: view, target: null, deployment: unit.deploySeq }); else once([name]);
      }
      if (key && aimed && fresh) for (const entry of cast.row.target ?? []) {
        const name = this.named(entry, aimed.unit);
        if (this.goesOn(name)) continue;
        if (entry.late && cast.hit > 0) this.due.push({ at: cast.at + cast.hit, name, source: aimed, target: null, from: view, deployment: aimed.unit.deploySeq }); else this.play(name, aimed, null, view);
      }
    }
    state.cast = key;
    // A channel holds on to its target: with a mark on it, and with a beam between the two.
    if (aimed && battle.time < cast.at + (cast.ends ?? cast.for)) {
      for (const entry of cast.row.target ?? []) { const name = this.named(entry, aimed.unit); if (this.goesOn(name)) this.keepOn(`aim:${unit.id}:${name}`, name, aimed); }
      const beam = kitShot(table, unit, cast.name);
      if (beam?.fly && this.linked(beam.fly)) {
        this.keep(`${unit.id}:beam`, beam.fly, () => this.between(beam.fly, view, aimed));
        for (const name of beam.mark ?? []) this.keepOn(`aim:${unit.id}:${name}`, name, aimed);
      }
    }
    for (const { nth, name, id, shot, x, y, at } of unit.mem?.enemyMoments ?? []) {
      if (nth <= state.nth) continue;
      state.nth = nth;
      // What goes on until it is stopped lasts as long as the cast that raises it.
      if (name === 'Reborn') { state.rising = cast?.at === at ? at : null; const begun = state.rising === null ? [] : (cast.row.start ?? []).map(entry => this.named(entry, unit)); once(risesOf(kit, unit).filter(effect => state.rising === null || !this.goesOn(effect) && !begun.includes(effect))); }
      else if (name) once(buffShow(table, name, unit)?.start);
      else if (fresh) {
        const flown = kitShot(table, unit, shot);
        if (flown?.spent) this.drop(`${unit.id}:shot:${id}`);
        for (const effect of [...flown?.hit ?? [], ...flown?.spent ?? []]) if (this.art.spec(effect)) this.art.play(effect, this.aloft(x, y));
      }
    }
    if (cast && cast.at === state.rising) for (const name of risesOf(kit, unit)) if (this.goesOn(name)) this.keepOn(`wear:${name}`, name, view);
    for (const { id, shot, x, y } of unit.mem?.enemyShots ?? []) this.keep(`${unit.id}:shot:${id}`, kitShot(table, unit, shot)?.fly, () => this.aloft(x, y));
    return state;
  }
  /** Strikes on the shield of a stage's figure, which its behaviour counts. */
  shieldStruck(unit, view) {
    const count = unit.mem?.shieldStruck ?? 0, before = this.shields.get(unit.id) ?? (this.effects.stage.standing ? count : 0);
    this.shields.set(unit.id, count);
    for (let i = before; i < count; i++) this.play(SHIELD_STRUCK[i % SHIELD_STRUCK.length], view);
  }
  /** Whether what makes a unit invulnerable has an effect of its own, which stands for the usual one. */
  showsInvulnerable(unit) { return !!unit.buffs?.some(({ key, flags, source }) => { const name = flags?.invulnerable && buffShow(this.art.table, key, source, unit)?.show; return name && !SHARED.has(name) && !!this.art.spec(name); }); }
  /** Whether an effect that is here goes from one unit to another. */
  linked(name) { const spec = this.art.spec(name); return !!spec && spans(spec); }
  /** The frame of a beam from one body to another: like any shot it leaves the muzzle. */
  between(name, view, target) {
    const from = this.frame(name, view, target), to = this.effects.bodyPlace(target, SHOT_HEIGHT.aim), muzzle = this.bone(view, 3), start = muzzle ? this.boneSpot(view, muzzle) : this.effects.bodyPlace(view, SHOT_HEIGHT.launch);
    return { ...from, ends: [[start.x, start.y, start.h], [to.x, to.y, to.h]] };
  }
  /** A point over the board where shots fly. */
  aloft(x, y) { const spot = this.spot(x, y); return { ...spot, h: spot.h + SHOT_HEIGHT.aim * .8 }; }
  /** The drones of a unit: beside it, or roaming. One at a target shows in its strikes. */
  drones(battle, unit, view) {
    const { table } = this.art;
    if (!table?.drones?.[unit.defId]) return;
    const { slot, drones } = dronesOf(unit, battle), row = droneRow(table, unit.defId, slot), hover = hoverPoint(table, unit.defId, slot);
    for (const [i, drone] of drones.entries()) {
      const effects = row[i], key = `${unit.id}:${unit.deploySeq}:${slot}:${i}`, before = this.away.get(key);
      if (!effects) continue;
      if (drone.at === 'way') this.keep(`drone:${key}`, effects.roam, () => ({ x: drone.x, y: drone.y, h: this.effects.stage.heightAt(Math.round(drone.y), Math.round(drone.x)), angle: drone.angle }));
      if (drone.at === 'home') this.keepOn(`drone:${i}`, drone.over && effects.over || unit.dir === 'UP' && effects.back || effects.idle, view, hover);
      if (before && before !== drone.at) { if (before === 'home') this.play(effects.hide, view, null, null, hover); else if (drone.at === 'home') this.play(effects.show, view, null, null, hover); }
      this.away.set(key, drone.at);
    }
  }
  condition(unit, status) { return conditionEffect(unit, status, CONDITIONS[status]); }
  /** A bubble of Haruka's that bursts. */
  burst(unit, owner) {
    const name = owner?.skill?.active && BURSTS[chosenSkill(owner)] || 'haruka_talent_01_buff_hit';
    return !!this.art.spec(name) && !!this.art.play(name, this.spot(unit.x, unit.y));
  }
  /** Every frame, before the marks ask for theirs: blows that are due and the glow of running skills. */
  update(battle) {
    this.due = this.due.filter(({ at, name, source, target, from, deployment, actor, actorDeployment, epoch }) => {
      if (actor && (!actor.alive || actor.hidden || actor.deploySeq !== actorDeployment || actor.attackControlEpoch !== epoch
        || actor.s?.flags?.stun || actor.s?.flags?.fear || actor.s?.flags?.disarm)) return false;
      if (!source.unit.alive || source.unit.deploySeq !== deployment) return false;
      if (battle.time < at) return true;
      this.play(name, source, target, from);
      return false;
    });
    for (const unit of battle.units) {
      const view = this.effects.views.get(unit.id), { skill } = unit;
      if (unit.alive && view) for (const name of carriedEffects(unit)) {
        if (BEGINS[name] && !this.lasting.has(`${view.id}:${name}`)) this.play(BEGINS[name], view);
        this.keepOn(name, name, view);
      }
      if (unit.alive && view) { const state = this.kit(battle, unit, view); this.wears(unit, view, state?.stopped); this.drones(battle, unit, view); if (unit.mem?.shieldStruck) this.shieldStruck(unit, view); }
      if (unit.alive && unit.mem?.tileEffects) this.tiles(unit);
      if (!unit.alive || !view || !skill?.active || skill.kind === 'passive') continue;
      for (const [i, name] of (this.own(unit)?.buff ?? []).entries()) this.keepOn(`skill${i}`, this.named(name, unit), view);
    }
  }
  /** Every frame, last: what nothing asked for fades out. */
  sweep() {
    for (const [key, entry] of this.lasting) { if (!entry.kept) { entry.effect.stop(); entry.effect.held = false; this.lasting.delete(key); } entry.kept = false; }
  }
  clear() { this.lasting.clear(); this.due.length = 0; this.last.clear(); this.struck.clear(); this.away.clear(); this.turns.clear(); this.held.clear(); this.shields.clear(); }
}
/** How long the clip of an enemy's usual attack goes on once it has struck. */
const afterStrike = unit => {
  const scaled = scaleAttackClock(resolveEnemyAttackMode(unit)?.clock, unit.s.interval);
  if (!(scaled?.duration > 0)) return .4;
  return scaled.rest / Math.max(0.001, unit.s.slowDownRate ?? 1);
};
const near = (a, b) => Math.hypot(a.x - b.x, a.y - b.y) <= 1.1;
