// SPDX-License-Identifier: GPL-3.0-or-later
// Draws what shared/arkpedia/battle-visuals.js reads from a battle: shots in flight, hits, barriers, conditions and the
// marks of skills. Shots follow the engine's own projectiles, so an arrow lands when its damage does. Everything runs on
// battle time: it stands still in a pause and keeps pace at 2x. Bursts, rings and numbers come from /js/render/fx.js.
import { FxSystem, SHOT_HEIGHT } from '/js/render/fx.js';
import { statusTexture } from '/js/render/textures.js';
import { regionEdges } from '/shared/arkpedia/placement.js';
import { dirVec } from '/shared/direction.js';
import { needsTrace, protection, shotStyle, skillMarks, skillStrike, statusIcons } from '/shared/arkpedia/battle-visuals.js';
import { chosenSkill, skillSlot, strikingSkill } from '/shared/arkpedia/shot-art.js';
import { BattleActor } from './battle-actor.js';
import { ClientShots } from './client-shots.js';
import { spans } from '/shared/arkpedia/client-effect.js';
import { OWN_SHOT } from '/shared/arkpedia/enemy-kits.js';
import { ClientActs, PROTECTIONS } from './client-acts.js';
import { droneRow } from '/shared/arkpedia/drones.js';
import { AREAS, BESIDE, SHOTS, healEffect, hitEffect } from '/shared/arkpedia/later-cn-effects.js';
const P = globalThis.PIXI;
const BUBBLES = { bubble: 0xff9ad5, shield: 0xcfe6ff, hits: 0xffd97a, invulnerable: 0xffc600, sanctuary: 0xa8e6ff, cloak: 0xc4c9d1 };
const BLAST = { default: 0xf08a3c, heal: 0x52b47e, cold: 0x7fd0ff, blizzard: 0x7fd0ff, arts: 0xb08cf0, apoptosis: 0xb08cf0, stun: 0xf2d24e };
const LOCK = 0xff4a3d;
/** Reported areas the renderer already draws at their exact size. */
const GROUND = 0xd8455a;
/** The tiles of a set that the board has. */
const onBoard = (keys, { rows, cols }) => [...keys].filter(key => { const r = Math.floor(key / 21), c = key % 21; return r >= 0 && r < rows && c >= 0 && c < cols; });
const DRAWN = new Set(['zone']);

let bubbleTexture = null;
/** A soap bubble: a thin bright rim, a faint fill and two highlights. White, so a tint gives its kind. */
function bubble() {
  if (bubbleTexture) return bubbleTexture;
  const canvas = document.createElement('canvas'), c = canvas.getContext('2d'), n = canvas.width = canvas.height = 256, m = n / 2;
  const fill = c.createRadialGradient(m, m, m * .35, m, m, m * .96);
  for (const [at, alpha] of [[0, .04], [.62, .1], [.88, .42], [.965, .95], [1, 0]]) fill.addColorStop(at, `rgba(255,255,255,${alpha})`);
  c.fillStyle = fill; c.beginPath(); c.arc(m, m, m * .96, 0, Math.PI * 2); c.fill();
  c.strokeStyle = 'rgba(255,255,255,.9)'; c.lineCap = 'round'; c.lineWidth = n * .035;
  c.beginPath(); c.arc(m, m, m * .72, Math.PI * 1.08, Math.PI * 1.38); c.stroke();
  c.lineWidth = n * .025; c.beginPath(); c.arc(m, m, m * .72, Math.PI * .18, Math.PI * .3); c.stroke();
  return bubbleTexture = P.Texture.from(canvas);
}

let blockTextures = null;
/** Four patterns of overlapping see-through rectangles, as on the client's sheet for Faust's cloak. White, so a tint colours them. */
function blockPatterns() {
  return blockTextures ??= [
    [[0, 0, .64, .62, .3], [.5, .22, .48, .36, .6], [.7, 0, .14, 1, .5], [.14, .6, .36, .28, .5]],
    [[.04, .02, .3, .84, .75], [.44, .12, .16, .11, 1], [.66, .04, .26, .26, .25], [.52, .46, .45, .45, .5]],
    [[.1, .1, .28, .32, .65], [.22, .3, .16, .12, .5], [.65, .1, .16, .32, .65], [.1, .64, .7, .16, .8], [.04, .64, .6, .36, .25]],
    [[.2, 0, .1, 1, .4], [.62, .02, .28, .36, .8], [.33, .3, .54, .54, .5], [0, .44, 1, .1, .3], [.04, .68, .36, .22, .65]],
  ].map(blocks => {
    const canvas = document.createElement('canvas'), c = canvas.getContext('2d'), n = canvas.width = canvas.height = 64;
    for (const [x, y, w, h, alpha] of blocks) { c.fillStyle = `rgba(255,255,255,${alpha})`; c.fillRect(x * n, y * n, w * n, h * n); }
    return P.Texture.from(canvas, { scaleMode: P.SCALE_MODES.NEAREST });
  });
}
const noise = (...n) => { const v = Math.sin(n[0] * 127.1 + n[1] * 311.7 + n[2] * 74.7) * 43758.5453; return v - Math.floor(v); };
/** A value along `[time, value]` points, both from 0 to 1. */
const along = (points, t) => {
  const i = points.findIndex(([at]) => at >= t);
  if (i <= 0) return points[i < 0 ? points.length - 1 : 0][1];
  const [t0, v0] = points[i - 1], [t1, v1] = points[i];
  return v0 + (v1 - v0) * (t - t0) / (t1 - t0);
};
// The client's effect `faust_t_invincible`: two layers of ten particles a second over an area of half a tile by 0.86,
// centred 0.45 above the ground. A block is grey, flashes white early in its life and drops out for a moment in the middle.
const CLOAK = {
  height: .45, width: .5, tall: .86,
  shade: [[0, .26], [.24, .36], [.28, 1], [.33, .32], [.58, .28], [1, .16]],
  layers: [
    { count: 15, life: [1, 2], alpha: [[0, 0], [.16, .52], [.29, 1], [.5, 1], [.55, .56], [.61, 1], [1, 0]], wide: [[0, .8], [.39, .8], [.43, 0], [.59, 0], [.61, .8], [1, .8]], size: r => [.15 + .5 * r(4), r(5)] },
    { count: 12, life: [.8, 1.5], alpha: [[0, 0], [.29, 1], [.5, 1], [.55, 0], [.61, 1], [.65, 0], [.69, .82], [1, 0]], wide: [[0, 0], [.4, 0], [.45, .38], [.55, .29], [1, .11]], size: () => [.15, .15], spark: true },
  ],
};
function cloak() {
  const bank = new P.Container();
  for (const layer of CLOAK.layers) for (let i = 0; i < layer.count; i++) {
    const block = bank.addChild(new P.Sprite(layer.spark ? P.Texture.WHITE : blockPatterns()[0])); block.anchor.set(.5); block.layer = layer; block.slot = i;
  }
  return bank;
}

const glows = unit => !!unit.skill?.active && unit.skill.kind !== 'passive';

export class BattleEffects {
  /** `stage` is the StageRenderer: its projection, tile heights and preloaded bodies are used, never changed. */
  constructor(stage) {
    this.stage = stage;
    const layer = zIndex => { const c = new P.Container(); c.zIndex = zIndex; stage.pixi.stage.addChild(c); return c; };
    // Ground effects lie under the bodies (1000 and up), shots over them, icons over the bars (3000).
    this.layers = { groundFx: layer(500), fxNormal: layer(2600), fxAdd: layer(2700), text: layer(3600), screen: layer(4900) };
    this.feet = new P.Graphics(); this.layers.groundFx.addChild(this.feet); this.standing = '';
    this.marks = new P.Graphics(); this.layers.groundFx.addChild(this.marks);
    this.over = new P.Graphics(); this.layers.fxNormal.addChild(this.over);
    this.settings = { quality: 'high', damageNumbers: false };
    this.views = new Map(); this.shots = new Map(); this.shotPool = []; this.bubbles = new Map(); this.icons = new Map();
    this.hits = []; this.strikes = []; this.latched = []; this.heals = []; this.born = []; this.traces = []; this.time = 0;
    this.fx = new FxSystem({ P, layers: this.layers, cam: () => stage.projection, view: id => this.views.get(id) ?? null,
      heightAt: (r, c) => stage.heightAt(r, c), settings: this.settings, assets: null, timeScale: () => 1, subProfOf: () => null,
      screenSize: () => ({ width: stage.host.clientWidth, height: stage.host.clientHeight }), fieldTop: () => 80,
      fieldRect: () => stage.rect });
    this.tex = this.fx.tex;
    this.art = new ClientShots(this.layers.fxAdd, (x, y, h) => stage.projection.projectSeen(x, y, h, {}), { sd: stage.data?.sd, under: this.layers.groundFx, seen: row => stage.projection.sees(row) });
    this.acts = new ClientActs(this, this.art);
  }
  /** Listens to one battle. The handlers only take notes; the fight runs the same without them. */
  observe(battle) {
    if (this.battle === battle) return;
    this.clear();
    this.battle = battle;
    if (!battle) return;
    // The squad and the stage's enemies are known now: their shots are fetched before the first one flies.
    for (const [id, { build }] of Object.entries(battle.bench ?? {})) this.art.prepare(id, skillSlot(build?.skillId), build?.skillId), this.acts.prepare(id);
    for (const id of Object.keys(this.stage.data?.enemies ?? {})) this.art.prepare(id, 'skill'), this.acts.prepare(id), this.acts.prepareEnemy(this.stage.data.enemies[id], id);
    this.handle = battle.on('damaged', ({ source, target, amount, type, dmg }) => {
      if (amount >= .5) this.hits.push({ source, target, amount, type: dmg?.type === 'element' ? dmg.element : type, tags: dmg?.tags ?? [], applyWay: dmg?.applyWay, at: battle.time });
    }, { priority: -1e6 });
    this.notes = [battle.on('droneStrike', strike => { this.strikes.push(strike); }, { priority: -1e6 }), battle.on('lapplandS3Attach', ({ target }) => { this.latched.push(target); }, { priority: -1e6 }), battle.on('attack', ({ attacker, isSkill }) => this.acts.note(battle, attacker, isSkill), { priority: -1e6 }),
      battle.on('healed', ({ target, actual, opts }) => { const name = actual >= .5 && healEffect(opts?.tags); if (name) this.heals.push([target.id, name]); }, { priority: -1e6 })];
    // A point-blank shot can be launched and land between two frames: take it down as it is launched.
    const system = battle.projectiles, add = system.add;
    this.restore = () => { system.add = add; };
    system.add = p => { const shot = add.call(system, p); this.born.push([shot, shotStyle(shot)]); return shot; };
  }
  /** A unit the way /js/render/fx.js sees one. */
  view(unit) {
    let v = this.views.get(unit.id);
    if (!v) this.views.set(unit.id, v = { id: unit.id, info: { defId: unit.defId }, isEnemy: unit.side === 'enemy', hover: 0 });
    v.unit = unit; v.alive = unit.alive; v.x = unit.x; v.y = unit.y; v.maxHp = unit.s.maxHp; v.facing = this.stage.views.get(unit.id)?.facing ?? 1; v.back = !!this.stage.views.get(unit.id)?.key?.endsWith('/back');
    v.z = this.stage.heightAt(Math.round(unit.y), Math.round(unit.x));
    v._headTiles = Math.max(.5, Math.min(3, (this.stage.views.get(unit.id)?.actor.gaugeHeight ?? 380) / 400));
    return v;
  }
  update(battle, dt, events, realDt) {
    this.observe(battle);
    if (!battle) return;
    // After the last blow nothing advances the battle clock, but its effects still finish.
    const step = battle.finished ? realDt : dt;
    this.time += step;
    for (const unit of battle.units) if (unit.alive) { this.view(unit); this.art.prepare(unit.defId, unit.side === 'enemy' ? 'skill' : chosenSkill(unit), unit.skill?.def?.id); }
    this.updateShots(battle, step);
    this.handle && this.report(battle, events);
    this.fx.update(step);
    this.acts.update(battle);
    this.drawFeet(battle);
    this.drawMarks(battle);
    this.drawProtection(battle, step);
    this.drawIcons(battle);
    this.acts.sweep();
    this.art.update(step);
    for (const [id, v] of this.views) if (!v.unit.alive && (v.gone = (v.gone ?? 0) + step) > 2) this.views.delete(id);
  }
  // --- shots ---------------------------------------------------------------------------------------------------------
  updateShots(battle, dt) {
    this.arrived = new Set(); this.healed = new Set();
    for (const [shot, style] of this.born) if (style) this.launch(shot, style);
    this.born.length = 0;
    const flying = new Set(battle.projectiles.list);
    for (const [shot, view] of this.shots) {
      if (flying.has(shot) && !shot.removed) { this.placeShot(shot, view); continue; }
      if (view.landed === undefined) {
        view.landed = 0;
        this.arrived.add(shot.source?.id);
        if (view.line) view.flight.frame = this.shotFrame(shot, view, 1, shot.x, shot.y);
        view.flight?.stop();
        this.land(shot, view);
      }
      // One more moment on screen, so a very short flight is still seen.
      view.landed += dt;
      view.root.alpha = Math.max(0, 1 - view.landed / .1);
      if (view.flight && view.frames < 2) this.placeShot(shot, view);
      if (view.flight || view.landed >= .1) { view.root.visible = false; this.shotPool.push(view.root); this.shots.delete(shot); }
      else if (view.frames < 2) this.placeShot(shot, view);
    }
  }
  launch(shot, style) {
    let root = this.shotPool.pop();
    if (!root) {
      root = new P.Container();
      for (const [name, ax] of [['trail', 1], ['halo', .5], ['core', .5]]) {
        const sprite = new P.Sprite(this.tex.glow); sprite.anchor.set(ax, .5); sprite.blendMode = P.BLEND_MODES.ADD;
        root[name] = sprite; root.addChild(sprite);
      }
      this.layers.fxAdd.addChild(root);
    }
    root.visible = false; root.alpha = 1;
    const normal = style.look === 'shadow' ? P.BLEND_MODES.NORMAL : P.BLEND_MODES.ADD;
    for (const part of [root.trail, root.halo, root.core]) part.blendMode = normal;
    root.trail.texture = this.tex[style.look === 'orb' ? 'streak' : 'tracer']; root.trail.tint = style.color;
    root.halo.texture = this.tex.glow; root.halo.tint = style.color;
    root.core.texture = this.tex[style.look === 'arrow' ? 'dot' : 'orb']; root.core.tint = style.look === 'shadow' ? 0x20142e : 0xfffaf0;
    const source = shot.source && this.views.get(shot.source.id);
    const total = Math.max(.01, Math.hypot(shot.tx - shot.fromX, shot.ty - shot.fromY));
    this.shots.set(shot, { root, style, source, total, frames: 0, z0: source ? source.z + source.hover : this.stage.heightAt(Math.round(shot.fromY), Math.round(shot.fromX)) + .5, body0: source ? source._headTiles * SHOT_HEIGHT.launch : 0 });
    const view = this.shots.get(shot);
    view.flight = this.takeOff(shot, view);
    // The client's own effect has its own light at the muzzle.
    if (view.flight || view.unseen) return;
    if (source && style.strong) {
      const p = this.fx._bodyPt(source, SHOT_HEIGHT.launch);
      this.fx.particle('flare', p.x, p.y, { tint: style.color, life: .28, s0: p.s / 128 * 1.5, s1: p.s / 128 * .5, rot: Math.random() });
      this.fx.particle('glow', p.x, p.y, { tint: style.color, life: .3, s0: p.s / 128 * .8, s1: p.s / 128 * 1.9, a0: .9 });
    }
  }
  /** The client's own effect of a shot's flight, set off at its muzzle; null until it is here. */
  takeOff(shot, view) {
    const drone = shot.visual === 'drone' && this.art.table?.drones?.[shot.source?.defId] && droneRow(this.art.table, shot.source.defId, strikingSkill(shot.source, view.style.strong))[shot.data?.slot ?? 0];
    const names = drone ? { fly: drone.roam, hit: drone.hit, straight: 1 } : SHOTS[shot.data?.art] ?? this.art.shot(shot.source?.defId, strikingSkill(shot.source, view.style.strong));
    // A drone that leaps at its target shows nothing on the way.
    view.unseen = !!drone && !drone.roam;
    view.hit = names?.hit ?? [];
    // The client says which shots fly straight; the engine draws some of those in an arc.
    if (names?.straight) view.style = { ...view.style, lob: false };
    if (names?.mark) for (const name of names.mark) this.art.play(name, this.shotFrame(shot, view, 1, shot.tx, shot.ty));
    if (!names?.fly) return null;
    const flight = this.art.play(names.fly, this.shotFrame(shot, view, 0, shot.fromX, shot.fromY));
    // A line runs from where the shot set off to where it is.
    if (flight) { flight.held = true; view.line = spans(flight.spec); }
    return flight;
  }
  /** The point `share` of the way up a unit's body. */
  bodyPlace(view, share) { const { row, up } = this.stage.projection.lean(view._headTiles * share); return { x: view.x, y: view.y + row, h: view.z + (view.hover ?? 0) + up, row: view.y }; }
  /** A shot's place on the board and the way it flies, as the client's effects need them. */
  shotFrame(shot, view, share, x, y) {
    const ahead = Math.hypot(shot.tx - x, shot.ty - y) > .05, dx = ahead ? shot.tx - x : x - shot.fromX, dy = ahead ? shot.ty - y : y - shot.fromY;
    if (dx || dy) view.angle = Math.atan2(dy, dx);
    const { h, row } = this.shotRise(shot, view, share), { falls, lob } = view.style;
    // A lobbed shot tips over with its curve; a shell from above comes straight down.
    const pitch = falls ? -Math.PI / 2 : lob ? Math.atan2(this.shotRise(shot, view, Math.min(1, share + .02)).h - this.shotRise(shot, view, Math.max(0, share - .02)).h, view.total * (Math.min(1, share + .02) - Math.max(0, share - .02))) : 0;
    const launch = this.shotRise(shot, view, 0);
    return { x, y: y + row, row: y, h, angle: view.angle ?? 0, pitch, ends: [[shot.fromX, shot.fromY + launch.row, launch.h], [x, y + row, h]] };
  }
  /** Where a shot is on screen, and where it was a moment earlier along its path. */
  shotPoint(shot, view, share, x, y) { const { h, row } = this.shotRise(shot, view, share), cam = this.stage.projection; return cam.sees(y) ? cam.projectSeen(x, y + row, h, {}) : cam.project(x, y, h, {}); }
  /** The height of a shot, and how many rows farther back it is than its place on the board: it goes from a hand to a chest, and bodies lean. */
  shotRise(shot, view, share) {
    const target = shot.target && this.views.get(shot.target.id), ground = this.stage.heightAt(Math.round(shot.ty), Math.round(shot.tx));
    if (view.style.falls) return { h: ground + 4.5 * (1 - share) ** 1.4, row: 0 };
    const z1 = target ? target.z + target.hover : ground + (view.style.lob ? 0 : .5), body1 = target ? target._headTiles * SHOT_HEIGHT.aim : 0;
    const { row, up } = this.stage.projection.lean(view.body0 + (body1 - view.body0) * share);
    return { row, h: view.z0 + (z1 - view.z0) * share + up + (view.style.lob ? 4 * share * (1 - share) * Math.min(1.8, .5 + view.total * .2) : 0) };
  }
  placeShot(shot, view) {
    const { root, style } = view;
    view.frames++;
    if (shot.startDelay != null && shot.age < shot.startDelay) { root.visible = false; return; }
    const left = Math.hypot(shot.tx - shot.x, shot.ty - shot.y), total = Math.max(view.total, left);
    const share = style.falls ? Math.min(1, shot.age / (shot.flightTime || .25)) : Math.min(1, 1 - left / total);
    const at = this.shotPoint(shot, view, share, shot.x, shot.y);
    if (view.unseen) { root.visible = false; return; }
    if (view.flight) { root.visible = false; view.flight.frame = this.shotFrame(shot, view, share, shot.x, shot.y); return; }
    const back = Math.max(0, share - (style.falls ? .5 : style.lob ? .18 : Math.min(.5, 1.2 / total))), f = share > 1e-6 ? back / share : 0;
    const from = this.shotPoint(shot, view, back, shot.fromX + (shot.x - shot.fromX) * f, shot.fromY + (shot.y - shot.fromY) * f);
    const dx = at.x - from.x, dy = at.y - from.y, length = Math.hypot(dx, dy), s = at.s, k = style.falls ? 2.6 : style.strong ? 1.9 : 1;
    root.visible = true;
    root.trail.position.set(at.x, at.y); root.trail.rotation = Math.atan2(dy, dx);
    root.trail.scale.set(Math.max(.01, Math.min(length, s * (style.falls ? 3 : style.strong ? 1.7 : 1.1))) / 128, s * .2 * k / (style.look === 'orb' ? 20 : 16));
    root.halo.position.set(at.x, at.y); root.halo.scale.set(s * .42 * k / 128); root.halo.alpha = style.look === 'shadow' ? .55 : .9;
    root.core.position.set(at.x, at.y); root.core.scale.set(s * (style.look === 'arrow' ? .15 * k / 32 : .28 * k / 64));
    if (style.strong && this.fx._room()) this.fx.particle('dot', at.x, at.y, { tint: style.color, life: .28, s0: s / 32 * .2, s1: 0, vx: (Math.random() - .5) * s * .5, vy: (Math.random() - .5) * s * .5 });
  }
  land(shot, view) {
    const frame = this.shotFrame(shot, view, 1, shot.x, shot.y);
    // Every one of them is started: `some` would stop at the first.
    if (view.hit.map(name => this.art.play(name, frame)).some(Boolean)) { if (view.style.type === 'heal' && shot.target) this.healed.add(shot.target.id); return; }
    const { style } = view, target = shot.target && this.views.get(shot.target.id);
    const at = this.shotPoint(shot, view, 1, shot.x, shot.y);
    if (style.falls) {
      const r = shot.source?.skill?.bb?.['attack@dist_2'] ?? 1.2;
      this.fx.explosion(shot.x, shot.y, this.stage.heightAt(Math.round(shot.y), Math.round(shot.x)), r, 0xffa04a, { heavy: true, smoke: 0x2e2824 });
    } else if (style.lob) this.fx.explosion(shot.x, shot.y, this.stage.heightAt(Math.round(shot.y), Math.round(shot.x)), .7, style.color, { small: true });
    else if (style.strong && (target || shot.data?.stageTurret)) {
      this.fx.particle('flare', at.x, at.y, { tint: style.color, life: .3, s0: at.s / 128 * 1.7, s1: at.s / 128 * .4, rot: Math.random() });
      this.fx.burst(at.x, at.y, at.s, 12, style.color, { speed: 3.2, life: .4, size: .6 });
    } else this.fx.burst(at.x, at.y, at.s, 4, style.color, { speed: 1.8, life: .25 });
  }
  // --- hits, skills and reported effects -------------------------------------------------------------------------------
  report(battle, events) {
    const { fx } = this, unitOf = id => this.views.get(id);
    const melee = new Map(), struck = new Set();
    for (const [id, name] of this.heals.splice(0)) { const v = unitOf(id); if (v && this.acts.play(name, v)) this.healed.add(id); }
    for (const event of events) {
      const [kind, a, b, c, d] = event;
      if (kind === 'atk') {
        const source = unitOf(a), target = unitOf(b);
        if (!source || !target) continue;
        // A drone strikes by itself: its owner does not move.
        if (c !== 'drone') this.acts.strike(battle, source, target, d?.windup);
        if (c === 'chain' || c === 'chainHeal' || c === 'beam' && !this.acts.knows(source.unit)) fx.attack(source, target, c);
        // A strong enemy strike shows whom it is aimed at while it winds up.
        if (source.isEnemy && d?.windup > 0 && skillStrike(source.unit) && Math.hypot(source.x - target.x, source.y - target.y) > 1)
          this.traces.push({ target: target.unit, source: source.unit, start: battle.time, end: battle.time + d.windup });
      } else if (kind === 'heal') { const v = unitOf(a); if (v && !this.healed.has(a) && !this.acts.heal(battle, v)) fx.heal(v, b); }
      else if (kind === 'skill') { const v = unitOf(a); if (v && b && !this.acts.skill(battle, v)) this.begin(v); }
      else if (kind === 'deploy') { const v = unitOf(a); if (v && !this.acts.deploy(v)) fx.deploy(v); }
      else if (kind === 'die') { const v = unitOf(a); if (v && !this.acts.die(v)) fx.death(v); }
      else if (kind === 'fx' && a === 'explode') fx.explosion(b, c, this.stage.heightAt(Math.round(c), Math.round(b)), d?.r ?? 1, BLAST[d?.kind] ?? BLAST.default, { smoke: 0x2e2824 });
      else if (kind === 'fx' && !DRAWN.has(a)) fx.simFx(a, b, c, d);
    }
    const bitten = new Set();
    for (const target of this.latched.splice(0)) { const view = unitOf(target.id); if (view) this.acts.play('whitw2_skill_03_token_hit_01', view); }
    for (const strike of this.strikes.splice(0)) if (this.acts.droneStrike(strike)) bitten.add(`${strike.owner.id}:${strike.target.id}`);
    for (const hit of this.hits) {
      const v = hit.target && unitOf(hit.target.id), source = hit.source && unitOf(hit.source.id);
      if (!v) continue;
      // A projectile that a behaviour moves itself has struck, not whoever sent it.
      const own = hitEffect(hit.tags), flown = hit.tags.includes(OWN_SHOT) || this.arrived.has(source?.id);
      if (source && bitten.has(`${source.id}:${v.id}`)) continue;
      if (own && this.acts.play(own, v, null, source) && !hit.tags.some(tag => BESIDE.has(tag))) continue;
      if (source && source !== v && !hit.tags.includes(OWN_SHOT) && !struck.has(`${source.id}:${v.id}`) && this.acts.castHit(source, v, hit.at)) { struck.add(`${source.id}:${v.id}`); continue; }
      if (source && hit.applyWay !== 'none' && !flown && source !== v) {
        const key = `${source.id}:${v.id}`;
        if (struck.has(key) || this.acts.hit(battle, source, v)) { struck.add(key); continue; }
      }
      const close = source && hit.applyWay !== 'none' && Math.hypot(source.x - v.x, source.y - v.y) <= 1.6 && !flown;
      if (close) fx._slashAt = source.id;
      fx.damage(v, hit.amount, hit.type, close ? source : null);
      if (!hit.tags?.some(tag => AREAS[tag]) && source && !flown && !this.acts.knows(source.unit) && needsTrace(hit, this.arrived) && !melee.has(`${source.id}:${v.id}`)) {
        melee.set(`${source.id}:${v.id}`, true);
        const strong = skillStrike(source.unit), color = shotStyle({ source: source.unit, target: v.unit, visual: 'arrow' }).color;
        fx._beam(source, v, color, strong ? .28 : .16, strong ? .25 : 0);
      }
    }
    this.hits.length = 0;
  }
  // --- marks and areas -------------------------------------------------------------------------------------------------
  /** The ring an operator or a summon stands on, gold for as long as its skill lasts, with an arrow the way it was made to face. */
  drawFeet(battle) {
    const cam = this.stage.projection, list = battle.allyUnits.filter(u => u.alive && u.dir && u.kind !== 'device' && !u.mem?.regularHidden && !u.mem?.effectOnly && !this.stage.views.get(u.id)?.effectOnly);
    const turned = u => battle.regularSummons?.get(u.mem?.regularSummonCard)?.config.chooseFacing !== false;
    const near = cam.project(0, 0, 0, {}), far = cam.project(9, 6, 0, {});
    const standing = [near.x, near.y, far.x, far.y, ...list.flatMap(u => [u.x, u.y, turned(u) && u.dir, glows(u)])].join();
    if (standing === this.standing) return;
    this.standing = standing;
    const g = this.feet.clear();
    for (const u of list) {
      const h = this.stage.heightAt(Math.round(u.y), Math.round(u.x)) + .02, [dr, dc] = dirVec(u.dir), color = glows(u) ? 0xffc94a : 0x66d6c7;
      // `along` the way it faces, `aside` across it.
      const point = (along, aside) => { const p = cam.project(u.x + dc * along - dr * aside, u.y + dr * along + dc * aside, h, {}); return [p.x, p.y]; };
      const ring = Array.from({ length: 32 }, (_, i) => point(Math.cos(i / 16 * Math.PI) * .36, Math.sin(i / 16 * Math.PI) * .36)).flat(), arrow = [[.6, 0], [.42, .15], [.46, 0], [.42, -.15]].flatMap(([a, b]) => point(a, b));
      g.lineStyle(4, 0x0b1416, .45).drawPolygon(ring).lineStyle(2, color, .8).drawPolygon(ring).lineStyle(0);
      if (turned(u)) g.lineStyle(1.5, 0x0b1416, .6).beginFill(color, .95).drawPolygon(arrow).endFill().lineStyle(0);
    }
  }
  /** A skill begins that the client shows nothing for. */
  begin(view) { this.fx.ring(view.x, view.y, view.z, .3, .8, 0xffc94a, .45, 'hex'); }
  drawMarks(battle) {
    const g = this.marks, o = this.over, cam = this.stage.projection, field = this.stage.data.stage.geometry;
    g.clear(); o.clear();
    for (const zone of this.stage.zones ?? []) if (battle.time < zone.end) zone.drawn = this.acts.area(zone);
    for (const { alive, mem } of battle.units) if (alive && mem?.tileEffects) this.drawGround(g, onBoard(mem.tileEffects.keys, field), field);
    const ring = (x, y, r, color, alpha, fill = 0, width = 2) => {
      const h = this.stage.heightAt(Math.round(y), Math.round(x)) + .02, points = [];
      for (let i = 0; i < 40; i++) { const p = cam.project(x + Math.cos(i / 20 * Math.PI) * r, y + Math.sin(i / 20 * Math.PI) * r, h, {}); points.push(p.x, p.y); }
      g.lineStyle(width, color, alpha).beginFill(color, fill).drawPolygon(points).endFill().lineStyle(0);
    };
    const reticle = (p, r, color, turn) => {
      o.lineStyle(5, 0x14080a, .5).drawCircle(p.x, p.y, r).lineStyle(2.5, color, .95).drawCircle(p.x, p.y, r).drawCircle(p.x, p.y, r * .22);
      for (let i = 0; i < 4; i++) { const a = turn + i * Math.PI / 2; o.moveTo(p.x + Math.cos(a) * r * .62, p.y + Math.sin(a) * r * .62).lineTo(p.x + Math.cos(a) * r * 1.3, p.y + Math.sin(a) * r * 1.3); }
      o.lineStyle(0);
    };
    const chest = view => { const p = this.fx._bodyPt(view, SHOT_HEIGHT.aim, {}); return p; };
    let body = null, impacts = 0;
    const locked = new Map();
    for (const mark of skillMarks(battle)) {
      if (mark.kind === 'lock') {
        const view = mark.target && this.views.get(mark.target.id);
        const p = view ? chest(view) : cam.project(mark.x, mark.y, this.stage.heightAt(Math.round(mark.y), Math.round(mark.x)) + .4, {});
        const r = p.s * (.26 + .34 * (1 - mark.progress));
        if (mark.progress < 1 && this.views.get(mark.source.id)) {
          const a = this.fx._bodyPt(this.views.get(mark.source.id), SHOT_HEIGHT.launch, {});
          o.lineStyle(1.5, LOCK, .35 + .5 * mark.progress).moveTo(a.x, a.y).lineTo(p.x, p.y).lineStyle(0);
        }
        // Several locks on one enemy nest, so their number can be counted.
        const key = mark.target?.id ?? `${mark.x},${mark.y}`, nth = locked.get(key) ?? 0;
        locked.set(key, nth + 1);
        if (this.acts.mark(mark, nth)) continue;
        if (nth) o.lineStyle(2.5, LOCK, .9).drawCircle(p.x, p.y, r * (1.3 + nth * .24)).lineStyle(0);
        else reticle(p, r, LOCK, battle.time * 1.2);
      } else if (mark.kind === 'impact') {
        // A volley lands shell by shell: only the next ones are filled, or their areas would cover the board.
        const next = impacts++ < 2;
        if (this.acts.mark(mark)) { if (next) ring(mark.x, mark.y, mark.r * Math.max(.08, 1 - mark.progress), 0xffb35c, .95, 0, 3); continue; }
        ring(mark.x, mark.y, mark.r, LOCK, next ? .9 : .35, next ? .08 + .12 * mark.progress : 0);
        if (!next) continue;
        ring(mark.x, mark.y, mark.r * Math.max(.08, 1 - mark.progress), 0xffb35c, .95, 0, 3);
      } else if (mark.kind === 'lane') this.drawLane(g, mark, field);
      else if (mark.kind === 'field') { this.drawField(g, mark, field, battle.time, this.acts.mark(mark)); body = mark; }
    }
    this.drawShadow(body);
    this.traces = this.traces.filter(t => t.target.alive && t.source.alive && battle.time < t.end);
    for (const t of this.traces) {
      const view = this.views.get(t.target.id), from = this.views.get(t.source.id);
      if (!view || !from) continue;
      const p = chest(view), a = this.fx._bodyPt(from, SHOT_HEIGHT.launch, {}), k = (battle.time - t.start) / (t.end - t.start);
      o.lineStyle(2, LOCK, .25 + .55 * k).moveTo(a.x, a.y).lineTo(p.x, p.y).lineStyle(0);
      reticle(p, p.s * (.55 - .25 * k), LOCK, k * 2);
    }
  }
  /** A turret's line of fire: arrowheads that fill towards the shot as it charges, all lit while it aims. */
  drawLane(g, { x, y, dir, reach, charge, progress }, field) {
    const cam = this.stage.projection, [dr, dc] = dirVec(dir), aiming = progress != null;
    const steps = Math.floor(Math.min(reach, dc > 0 ? field.cols - 1 - x : dc < 0 ? x : dr > 0 ? field.rows - 1 - y : y));
    for (let i = 1; i <= steps; i++) {
      const cx = x + dc * i, cy = y + dr * i, h = this.stage.heightAt(Math.round(cy), Math.round(cx)) + .02;
      const at = (along, side) => cam.project(cx + dc * along - dr * side, cy + dr * along + dc * side, h, {});
      const lit = aiming || (charge ?? 0) * steps >= i, tip = at(.14, 0), left = at(-.12, .16), right = at(-.12, -.16);
      if (aiming) { const p = [at(-.5, -.12), at(.5, -.12), at(.5, .12), at(-.5, .12)].flatMap(q => [q.x, q.y]); g.beginFill(LOCK, .18 + .3 * progress).drawPolygon(p).endFill(); }
      g.lineStyle(aiming ? 4 : 2.5, LOCK, aiming ? .95 : lit ? .7 : .22).moveTo(left.x, left.y).lineTo(tip.x, tip.y).lineTo(right.x, right.y).lineStyle(0);
    }
  }
  /** The tiles an effect covers, with arrows that run the way it faces unless the client's own effect does (`plain`). */
  drawField(g, mark, field, time, plain) {
    const cam = this.stage.projection, tiles = onBoard(mark.tiles, field);
    const [dr, dc] = dirVec(mark.dir);
    for (const key of tiles) {
      const r = Math.floor(key / 21), c = key % 21, h = this.stage.heightAt(r, c) + .022;
      const at = (along, side) => cam.project(c + dc * along - dr * side, r + dr * along + dc * side, h, {});
      g.beginFill(mark.color, plain ? .14 : .26).drawPolygon([[-.5, -.5], [.5, -.5], [.5, .5], [-.5, .5]].flatMap(([x, y]) => { const p = cam.project(c + x, r + y, h, {}); return [p.x, p.y]; })).endFill();
      if (plain) continue;
      const along = (r - Math.round(mark.y)) * dr + (c - Math.round(mark.x)) * dc;
      for (const shift of [-.2, .14]) {
        const tip = at(shift + .14, 0), left = at(shift - .08, .22), right = at(shift - .08, -.22);
        g.lineStyle(3.5, 0xd9c8ff, .45 + .5 * Math.max(0, Math.sin(time * 4 - (along + shift) * 2.2))).moveTo(left.x, left.y).lineTo(tip.x, tip.y).lineTo(right.x, right.y).lineStyle(0);
      }
    }
    this.drawEdge(g, tiles, field, 0xb79bff);
  }
  /** The ground an operator holds: a tint and a line around it, beside the client's effect on each tile. */
  drawGround(g, tiles, field) {
    const cam = this.stage.projection; g.beginFill(GROUND, .16);
    for (const key of tiles) {
      const r = Math.floor(key / 21), c = key % 21, h = this.stage.heightAt(r, c) + .022;
      g.drawPolygon([[-.5, -.5], [.5, -.5], [.5, .5], [-.5, .5]].flatMap(([x, y]) => { const p = cam.project(c + x, r + y, h, {}); return [p.x, p.y]; }));
    }
    g.endFill(); this.drawEdge(g, tiles, field, GROUND);
  }
  /** A line around tiles, wherever they end. */
  drawEdge(g, tiles, field, color) {
    const cam = this.stage.projection; g.lineStyle(2.5, color, .95);
    for (const edge of regionEdges(tiles, field.rows, field.cols)) {
      const h = this.stage.heightAt(edge.row, edge.col) + .024, a = cam.project(...edge.a, h, {}), b = cam.project(...edge.b, h, {});
      g.moveTo(a.x, a.y).lineTo(b.x, b.y);
    }
    g.lineStyle(0);
  }
  /** A body an effect leaves on the board: the operator's own model as a dark shape. */
  drawShadow(mark) {
    const key = mark && `operator/${mark.body}/default/${mark.dir === 'UP' ? 'back' : 'front'}`, loaded = key && this.stage.preloaded.get(key);
    if (this.shadow && this.shadow.key !== key) { this.shadow.actor.destroy(); this.shadow = null; }
    if (!loaded) return;
    if (!this.shadow) {
      const actor = new BattleActor(loaded.skeleton, loaded.entry);
      actor.spine.tint = 0x2a1a48; actor.spine.alpha = .72; actor.update(.001);
      this.stage.pixi.stage.addChild(actor.spine);
      this.shadow = { key, actor };
    }
    const p = this.stage.projection.project(mark.x, mark.y, this.stage.heightAt(Math.round(mark.y), Math.round(mark.x)), {}), spine = this.shadow.actor.spine;
    spine.scale.set((mark.dir === 'LEFT' ? -1 : 1) * p.s / 400, p.s / 400); spine.position.set(p.x, p.y); spine.zIndex = this.stage.depth(p.y) - .25;
  }
  /** Faust's cloak at a moment of the battle's clock, so it stands still in a pause and is the same after a skip. `s` is the size of a tile. */
  drawCloak({ sprite, unit }, view, time) {
    const p = this.stage.projection.project(unit.x, unit.y, view.z, {}), s = p.s;
    sprite.position.set(p.x, p.y - s * CLOAK.height);
    for (const block of sprite.children) {
      const { layer, slot } = block, seed = slot + (layer.spark ? 50 : 0), life = layer.life[0] + (layer.life[1] - layer.life[0]) * noise(seed, 1, 0);
      const at = time / life + noise(seed, 2, 0), born = Math.floor(at), t = at - born, random = n => noise(seed, born, n), [w, h] = layer.size(random);
      const wide = along(layer.wide, t), high = layer.spark ? wide : Math.min(1, .5 + t * 5), shade = Math.round(255 * Math.min(1, along(CLOAK.shade, t) * 1.44));
      if (!layer.spark) block.texture = blockPatterns()[Math.floor(random(3) * 4)];
      block.position.set((random(1) - .5) * CLOAK.width * s, (random(2) - .5) * CLOAK.tall * s);
      block.width = w * wide * s; block.height = h * high * s;
      block.tint = shade << 16 | shade << 8 | shade; block.alpha = Math.min(1, along(layer.alpha, t) * 1.76);
    }
  }
  // --- barriers and conditions -----------------------------------------------------------------------------------------
  drawProtection(battle, dt) {
    const seen = new Set();
    for (const unit of battle.units) {
      if (!unit.alive || unit.mem?.regularHidden || unit.mem?.scenery) continue;
      const state = protection(unit), view = this.views.get(unit.id);
      if (!state.kind || !view || state.kind === 'invulnerable' && this.acts.showsInvulnerable(unit)) continue;
      seen.add(unit.id);
      const original = this.acts.keepOn('protection', PROTECTIONS[state.kind], view);
      let mark = this.bubbles.get(unit.id);
      if (!mark || mark.kind !== state.kind) {
        mark?.sprite.destroy({ children: true });
        const sprite = state.kind === 'cloak' ? cloak() : new P.Sprite(bubble());
        if (state.kind !== 'cloak') { sprite.anchor.set(.5); sprite.tint = BUBBLES[state.kind]; }
        this.stage.pixi.stage.addChild(sprite);
        this.bubbles.set(unit.id, mark = { sprite, kind: state.kind, unit, age: this.stage.standing ? 1 : 0, flash: 0, amount: state.amount, hits: state.hits });
      }
      mark.age += dt; mark.flash = Math.max(0, mark.flash - dt * 4);
      if (state.amount < mark.amount - 1e-6 || state.hits < mark.hits) mark.flash = 1;
      mark.amount = state.amount; mark.hits = state.hits;
      // A bubble about to burst trembles, faster towards the end.
      const left = state.burst == null ? null : Math.max(0, state.burst - battle.time), shake = left == null ? 0 : .05 * Math.sin(battle.time * (16 + 20 / (left + .4)));
      const p = this.fx._bodyPt(view, .5, {}), grow = Math.min(1, .5 + mark.age * 3), size = p.s * (view.isEnemy ? Math.max(.95, view._headTiles * 1.2) : 1.2) * grow;
      if (state.kind !== 'cloak') mark.sprite.position.set(p.x, p.y);
      if (state.kind === 'cloak') this.drawCloak(mark, view, battle.time);
      else mark.sprite.scale.set(size * (1 + shake + .02 * Math.sin(battle.time * 3)) / 256, size * (1 - shake) / 256);
      mark.sprite.alpha = Math.min(1, (state.kind === 'sanctuary' ? .5 : state.kind === 'cloak' ? 1 : .72) + mark.flash * .4);
      mark.sprite.zIndex = this.stage.depth(this.stage.projection.project(unit.x, unit.y, view.z, {}).y) + .25;
      mark.sprite.visible = !original; mark.owner = state.owner;
    }
    for (const [id, mark] of this.bubbles) if (!seen.has(id)) {
      if (mark.unit.alive) this.burst(mark);
      mark.sprite.destroy({ children: true }); this.bubbles.delete(id);
    }
  }
  /** A barrier that broke or a bubble that burst. */
  burst({ unit, kind, sprite, owner }) {
    if (kind === 'bubble' && this.acts.burst(unit, owner)) return;
    const { x, y } = sprite.position, z = this.stage.heightAt(Math.round(unit.y), Math.round(unit.x)), color = BUBBLES[kind], s = this.stage.projection.project(unit.x, unit.y, z, {}).s;
    if (kind !== 'cloak') this.fx.particle('ring', x, y, { tint: color, life: .35, s0: s / 128 * 1.1, s1: s / 128 * 2.1, a0: 1 });
    this.fx.burst(x, y, s, kind === 'bubble' ? 16 : 10, color, { speed: 2.6, life: .5, tex: kind === 'bubble' ? 'dot' : 'shard', size: .4, g: 1.5 });
    if (kind !== 'bubble') return;
    this.fx.particle('flare', x, y, { tint: 0xffe0f2, life: .3, s0: s / 128 * 1.6, s1: s / 128 * .5 });
    this.fx.ring(unit.x, unit.y, z, .2, 1.3, color, .45, 'shock');
  }
  drawIcons(battle) {
    const seen = new Set();
    for (const unit of battle.units) {
      const view = this.views.get(unit.id), keys = unit.alive && view && !unit.mem?.regularHidden && !unit.mem?.stageSurfaceOnly && !unit.mem?.scenery
        // The client's own effect of a condition says it already; an icon stands in where there is none.
        ? statusIcons(unit).filter(key => !this.acts.keepOn(key, this.acts.condition(unit, key), view)) : [];
      if (!keys.length) continue;
      seen.add(unit.id);
      const wanted = keys.join();
      let row = this.icons.get(unit.id);
      if (row?.wanted !== wanted) {
        row?.root.destroy({ children: true });
        row = { wanted, root: new P.Container() };
        keys.forEach((key, i) => { const texture = statusTexture(key); if (!texture) return; const sprite = new P.Sprite(texture); sprite.anchor.set(.5); sprite.x = (i - (keys.length - 1) / 2) * 34; row.root.addChild(sprite); });
        this.layers.text.addChild(row.root); this.icons.set(unit.id, row);
      }
      const p = this.stage.projection.project(unit.x, unit.y, view.z, {});
      row.root.position.set(p.x, p.y - view._headTiles * p.s - 14); row.root.scale.set(Math.max(14, Math.min(20, p.s * .2)) / 32);
      row.root.x += unit.skill && unit.side === 'ally' && unit.skill.ready ? p.s * .34 : 0;
    }
    for (const [id, row] of this.icons) if (!seen.has(id)) { row.root.destroy({ children: true }); this.icons.delete(id); }
  }
  clear() {
    if (this.battle && this.handle) for (const handle of [this.handle, ...this.notes]) this.battle.off(handle);
    this.restore?.(); this.restore = this.handle = this.battle = null;
    this.hits.length = this.strikes.length = this.latched.length = this.heals.length = this.born.length = this.traces.length = 0;
    for (const { root } of this.shots.values()) { root.visible = false; this.shotPool.push(root); }
    this.shots.clear();
    for (const mark of this.bubbles.values()) mark.sprite.destroy({ children: true });
    for (const row of this.icons.values()) row.root.destroy({ children: true });
    this.bubbles.clear(); this.icons.clear(); this.views.clear();
    this.shadow?.actor.destroy(); this.shadow = null;
    this.marks.clear(); this.over.clear(); this.feet.clear(); this.standing = '';
    this.fx.clear(); this.acts.clear(); this.art.clear();
  }
  destroy() { this.clear(); this.fx.destroy(); this.art.destroy(); }
}
