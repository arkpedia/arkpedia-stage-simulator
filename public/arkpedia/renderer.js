// SPDX-License-Identifier: GPL-3.0-or-later
import * as THREE from "/vendor/three.module.js";
import { Camera, clearHud, fitCamera, lerpCamera, syncThreeCamera, pickTile } from "/js/render/projection.js";
import { BattleActor } from "./battle-actor.js";
import { HeartCandleActor } from "./heart-candle.js";
import { EffectOnlyActor } from "./effect-only-actor.js";
import { regularVisualHeight } from "./regular-form-visual.js";
import { createAssets } from "/js/assets.js";
import { regionEdges } from "/shared/arkpedia/placement.js";
import { rangeStripes } from "/shared/arkpedia/battle-ui.js";
import { spriteFacing, regularModelKey, enemyModelKey, stageDeviceModelKeys } from "/shared/arkpedia/facing.js";
import { skillHud, skillSourceFor, ammunitionHud } from "/shared/arkpedia/skill-hud.js";
import { regularTokenIdsFor } from "/shared/arkpedia/summons.js";
import { modelEntry } from '/shared/arkpedia/model-entry.js';
import { drawRoutes } from './routes.js';
import { arenaCamera, battlePart, battleView, fitColumns, inArena, NOTHING, stageParts } from '/shared/arkpedia/stage-view.js';
import { FLUX_REFLECTOR_PORTS } from '/shared/arkpedia/flux-reflector-ports.js';
import { dirVec } from '/shared/direction.js';
import { loadStageArt } from "./stage-art.js";
import { loadStageScene } from "./stage-scene.js";
import { StageEffects } from "./stage-effects.js";
import { withLocalArtBase } from "/shared/arkpedia/stage-art.js";
import { loadGates } from "./gates.js";
import { BoardCopy } from './board-copy.js';
import { Sketch } from './sketch.js';
import { loadSkillParticles, SkillParticleLayer } from "./particles.js";
import { FallbackActor, syncFallbackLabels } from "./fallback-actor.js";
import { BattleEffects } from "./battle-effects.js";
import { DeviceModels } from "./device-models.js";
import { deviceShape } from "/shared/arkpedia/device-shapes.js";
import { comesIn, kitOf, poseOf, prefabOf } from "/shared/arkpedia/enemy-kits.js";
import { deviceCharge, elementGauge, ELEMENT_COLOUR, protection } from "/shared/arkpedia/battle-visuals.js";
import { stageTileView } from '/shared/arkpedia/stage-tile-view.js';
import { tileDeviceMarkers, DEVICE_MARKER_TONES } from '/shared/arkpedia/stage-device-markers.js';
import { artilleryTiles } from '/shared/arkpedia/stage-device-geometry.js';
const P = globalThis.PIXI;
const tileRangeStripes = rangeStripes();
// What a blast is, by the colour of its ring.
const BLAST_COLORS = { default: 0xf08a3c, pulse: 0xf08a3c, heal: 0x52b47e, cold: 0x7fd0ff, blizzard: 0x7fd0ff, arts: 0xb08cf0, apoptosis: 0xb08cf0, stun: 0xf2d24e };
const BLAST_SECONDS = 0.5;
/** Lasting areas the battle reports with a `zone` fx (Blood Mist, pollution, burning ground, operator fields...). */
const ZONE_COLORS = { bloodMist: 0xc0263a, pollution: 0xa02a22, lightOfGlory: 0xf2d24e, burningArea: 0xf06a2c, sandStorm: 0xd6b46a,
  barrel: 0x9aa3a8, spores: 0x7fc46b, tinman: 0x7fd0ff, tinman1: 0x7fd0ff, default: 0xb08cf0 };
const models = createAssets({
  loadSpine: async (entry) => {
    const asset = await P.Assets.load({
      src: entry.skel,
      data: {
        spineAtlasFile: entry.atlas,
        imageMetadata: {
          alphaMode: entry.pma ? P.ALPHA_MODES.PMA : P.ALPHA_MODES.UNPACK,
        },
      },
    });
    return asset.spineData;
  },
});
/** A lasting area: drawn on the ground for its whole life (`dur` / `duration` battle seconds). Null for other events. */
export function lastingZone(ev, time) {
  if (ev[0] !== "fx" || ev[1] !== "zone") return null;
  const d = ev[4] ?? {}, life = d.dur ?? d.duration ?? 0, r = d.r ?? d.radius ?? 1;
  return life > 0 && r > 0 ? { x: ev[2] ?? d.x, y: ev[3] ?? d.y, r, start: time, end: time + life, ...(d.effect ? { effect: d.effect } : {}),
    color: ZONE_COLORS[d.kind] ?? ZONE_COLORS[d.skill] ?? ZONE_COLORS.default } : null;
}
export class StageRenderer {
  constructor(host, data, onPick, {nativeEffects = null, density = Math.min(devicePixelRatio, 2)} = {}) {
    this.host = host;
    this.data = data;
    this.views = new Map();
    this.currentBattle = null;
    this.preloaded = new Map();
    /** Models that could not be loaded. */
    this.missing = new Set();
    this.nativeEffects = nativeEffects;
    this.externalNativeEffects = nativeEffects !== null;
    // Further owner-loaded passes beside the legacy Tragodia slot above; an
    // external pass (previews/reviews) replaces them all.
    this.ownedNativeEffects = new Map();
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color("#10191d");
    this.camera = new THREE.PerspectiveCamera();
    this.three = new THREE.WebGLRenderer({ antialias: devicePixelRatio < 2 });
    this.invalidateBoard = () => { this.boardDirty = true; };
    this.three.domElement.addEventListener("webglcontextrestored", this.invalidateBoard);
    this.three.setPixelRatio(density);
    this.three.domElement.setAttribute("aria-hidden", "true");
    host.append(this.three.domElement);
    this.pixi = new P.Application({
      backgroundAlpha: 0,
      antialias: devicePixelRatio < 2,
      autoStart: false,
      resolution: density,
      autoDensity: true,
    });
    this.pixi.stage.sortableChildren = true;
    this.pixi.view.setAttribute("aria-hidden", "true");
    host.append(this.pixi.view);
    this.controls = document.createElement("div");
    this.controls.className = "tile-controls";
    this.controls.inert = true;
    host.append(this.controls);
    // The Londinium artillery is a BossHudTrap: a boss-style bar (name, SP slider) at the top of the field.
    this.artilleryHud = document.createElement('div');
    this.artilleryHud.className = 'artillery-hud';
    this.artilleryHud.setAttribute('role', 'status');
    host.append(this.artilleryHud);
    const sky = new THREE.HemisphereLight(0xcce2e4, 0x33454a, 2.2);
    // The gameplay plane is X/Y and height is Z, unlike Three's default Y-up.
    sky.position.set(0, 0, 1);
    this.scene.add(sky);
    const sun = new THREE.DirectionalLight(0xffebcc, 2);
    sun.position.set(-5, -3, 12);
    this.scene.add(sun);
    const g = data.stage.geometry;
    this.rect = { r0: 0, r1: g.rows - 1, c0: 0, c1: g.cols - 1 };
    // A stage of several parts shows the one the battle has come to.
    this.parts = stageParts(data.stage); this.part = 0; this.travel = null;
    if (this.parts) { this.curtain = document.createElement('div'); this.curtain.className = 'battle-curtain'; this.curtain.hidden = true; host.append(this.curtain); }
    this.tiles = [];
    this.heightAt = (r, c) => stageTileView(g.tileLegend[g.tileGrid[r]?.[c]]).height;
    const steerTiles = this.data.stage?.gravity?.steering?.tiles ?? null;
    for (let row = 0; row < g.rows; row++)
      for (let col = 0; col < g.cols; col++) {
        const type = g.tileGrid[row][col];
        const height = this.heightAt(row, col);
        const view = stageTileView(g.tileLegend[type], { steerTiles }), color = view.color;
        const mesh = new THREE.Mesh(
          new THREE.BoxGeometry(0.97, 0.97, 0.18 + height),
          new THREE.MeshStandardMaterial({ color, roughness: 0.92 }),
        );
        mesh.position.set(col, row, (height - 0.18) / 2);
        this.scene.add(mesh);
        this.tiles.push({ mesh, row, col, type, color, label: view.label, kind: view.kind, feature: view.feature });
        if (view.focusable) {
          const button = document.createElement("button");
          button.className = "tile-hit";
          button.type = "button";
          button.setAttribute(
            "aria-label",
            `${view.label}, row ${row + 1}, column ${col + 1}`,
          );
          // The game's own wording of a special tile, for a pointer and for a screen reader.
          if (view.feature) button.title = `${view.feature.name}. ${view.feature.description}`;
          button.onclick = () => this.onPick(row, col);
          button.onfocus = () => {
            this.focusTile = { row, col };
          };
          button.onblur = () => {
            this.focusTile = null;
          };
          this.controls.append(button);
          this.tiles.at(-1).button = button;
        }
      }
    this.onPick = onPick;
    this.surface = new Sketch();
    this.surface.zIndex = 0;
    this.pixi.stage.addChild(this.surface);
    this.overlay = {};
    this.battleEffects = new BattleEffects(this);
    this.deviceModels = new DeviceModels(this.scene, { sd: this.data.sd, ready: () => { this.boardDirty = true; this.render(this.currentBattle, 0, []); } });
    this.observer = new ResizeObserver(() => this.resize());
    this.observer.observe(host);
    this.resize();
    this.artStatus = document.createElement("span");
    this.artStatus.className = "stage-art-status";
    this.artStatus.setAttribute("role", "status");
    host.append(this.artStatus);
    this.artStatus.textContent = "Loading stage artwork…";
    this.artReady = this.loadArt();
    this.gatesReady = this.loadGateArt();
    this.particlesReady = this.loadParticleArt();
  }
  async loadParticleArt() {
    await this.artReady;
    if (this.destroyed) return;
    try {
      const assets = await loadSkillParticles(this.data.skillEffects);
      if (this.destroyed) { assets.dispose(); return; }
      this.skillParticles = new SkillParticleLayer(this.pixi.stage, assets);
    } catch (error) {
      if (!this.destroyed) this.artStatus.textContent += " · Skill effect artwork unavailable";
      console.warn("Could not load original skill particles", error);
    }
  }
  async loadGateArt() {
    await this.artReady;
    if (this.destroyed) return;
    try {
      const gates = await loadGates(this.data.stage, this.heightAt, this.data.sd);
      if (!gates) return;
      if (this.destroyed) { gates.dispose(); return; }
      this.gates = gates;
      for (const gate of gates.group.children) gate.visible = inArena(this.parts, this.part, gate.position.y);
      this.gateScene = new THREE.Scene(); this.gateScene.add(gates.group);
      this.board ??= new BoardCopy(this.three);
      this.boardDirty = true;
      this.render(this.currentBattle, 0, []);
    } catch (error) {
      if (!this.destroyed) this.artStatus.textContent += " · Entry/defence artwork unavailable";
      console.warn("Could not load original entry/defence boxes", error);
    }
  }
  async loadArt() {
    try {
      const art = await loadStageScene(this.data.stage, this.data.sd, this.three.capabilities.getMaxAnisotropy())
        ?? (this.data.stage.art ? await loadStageArt({ ...this.data.stage, art: withLocalArtBase(this.data.stage.art, this.data.sd) }) : null);
      if (!art) {
        if (!this.destroyed) this.artStatus.textContent = "Simplified terrain";
        return;
      }
      if (this.destroyed) { art.dispose(); return; }
      this.art = art;
      this.scene.add(art.group);
      this.heightAt = (r, c) => art.heights[r]?.[c] ?? 0;
      if (art.effects?.map || art.effects?.screen) this.stageEffects = new StageEffects(this.pixi.stage, art.effects, { sd: this.data.sd, pieces: art.pieces, project: (x, y, h) => this.projection.project(x, y, h, {}) });
      this.onStageEffects?.(this.stageEffects);
      for (const tile of this.tiles) tile.mesh.visible = false;
      this.resize();
      this.artStatus.textContent = "";
    } catch (error) {
      if (!this.destroyed) this.artStatus.textContent = "Stage artwork unavailable · simplified map";
      console.warn("Could not load original stage artwork", error);
    }
  }
  entry(key) {
    return modelEntry(this.data.sd,key);
  }
  nativeEffectPasses() {
    return [this.nativeEffects, ...(this.externalNativeEffects ? [] : this.ownedNativeEffects.values())].filter(Boolean);
  }
  async ownNativeEffects(key, wanted, load) {
    const current = this.ownedNativeEffects.get(key);
    if (wanted && !current) {
      const pass = await load();
      if (this.destroyed) { pass.dispose(); throw Error(`Stage renderer was closed while loading ${key} effects`); }
      this.ownedNativeEffects.set(key, pass);
    } else if (!wanted && current) {
      current.dispose(); this.ownedNativeEffects.delete(key);
    }
  }
  async loadNativeEffects(ids) {
    const attempt = (name, load) => load().catch(error => { if (!this.destroyed) console.warn(`${name}'s effects are unavailable`, error); });
    await Promise.all([
      attempt('Tragodia', async () => {
        if (ids.includes('char_1042_phatm2') && !this.nativeEffects) {
          const { loadTragodiaStageEffects } = await import('./tragodia-assets.js');
          const pass = await loadTragodiaStageEffects({three: THREE, renderer: this.three,
            descriptor: this.data.nativeEffects?.tragodia, heightAt: (row,col) => this.heightAt(row,col)});
          if (this.destroyed) { pass.dispose(); return; }
          this.nativeEffects = pass;
        } else if (!ids.includes('char_1042_phatm2') && this.nativeEffects) {
          this.nativeEffects.dispose(); this.nativeEffects = null;
        }
      }),
      attempt('Aphrissa', () => this.ownNativeEffects('aphrissa', ids.includes('char_4229_aphris'), async () => {
        const { loadAphrissaStageEffects } = await import('./aphrissa-assets.js');
        return loadAphrissaStageEffects({three: THREE, stage: this, descriptor: this.data.nativeEffects?.aphrissa});
      })),
    ]);
  }
  async preload(ids, onProgress) {
    // Tragodia's cage and Aphrissa's beams are decoration: they load beside the bodies, and one that fails costs only itself.
    const natives = this.externalNativeEffects ? null : this.loadNativeEffects(ids);
    const tokenIds = regularTokenIdsFor(ids);
    // Only preload skeletons that exist in this SD snapshot. Records without a model get a labelled
    // fallback marker in render(), instead of rejecting the whole preload and hiding every unit.
    // First what every battle shows, then the views that only a unit facing up or down needs.
    const facing = (list, way) => list.map(id => `operator/${id}/default/${way}`);
    const keys = [...new Set([
      ...facing(ids, 'front'),
      ...Object.keys(this.data.enemies).map(
        (id) => enemyModelKey(id, this.data.enemies[id]),
      ),
      ...stageDeviceModelKeys(this.data.stage),
      ...facing(tokenIds, 'front'), ...facing([...ids, ...tokenIds], 'back'), ...facing(tokenIds, 'down'),
    ])].filter((key) => this.data.sd.models[key]);
    let done = 0;
    // Stream the selected models at bounded concurrency. A missing model keeps its fallback marker.
    const pending = keys.filter((k) => !this.preloaded.has(k));
    const workers = Array.from(
      { length: Math.min(3, pending.length) },
      async () => {
        while (pending.length && !this.destroyed) {
          const key = pending.shift();
          let entry;
          try {
            entry = this.entry(key);
            const skeleton = await models.spine.acquire(entry);
            if (this.destroyed) { models.spine.release(entry); return; }
            this.preloaded.set(key, { entry, skeleton });
          } catch (error) {
            if (entry) models.spine.release(entry);
            if (!this.destroyed) console.warn(`Chibi artwork unavailable: ${key}`, error);
            this.missing.add(key);
            for (const view of this.views.values()) if (view.key === key) view.actor.nameIt?.();
          }
          onProgress?.(++done, keys.length);
        }
      },
    );
    await Promise.all(workers);
    await this.particlesReady;
    await natives;
    // Release unselected squad models. The inherited refcount cache disposes idle CPU/GPU assets.
    for (const [key, value] of this.preloaded)
      if (!keys.includes(key)) {
        models.spine.release(value.entry);
        this.preloaded.delete(key);
      }
  }
  /** How many pixels a point of the screen has: fewer where the graphics card cannot keep up (frame-care.js). */
  setDensity(density) { this.three.setPixelRatio(density); this.pixi.renderer.resolution = density; this.resize(); }
  resize() {
    const width = Math.max(1, this.host.clientWidth),
      height = Math.max(1, this.host.clientHeight);
    this.boardDirty = true;
    this.three.setSize(width, height, false);
    this.pixi.renderer.resize(width, height);
    this.travel = null; this.curtain && (this.curtain.hidden = true);
    this.look(this.cameraOf(this.part));
    this.stageEffects?.resize(width, height);
    this.render(this.currentBattle, 0, []);
  }
  cameraOf(part) {
    const width = Math.max(1, this.host.clientWidth), height = Math.max(1, this.host.clientHeight);
    if (!this.host.classList.contains('battle-board')) return fitCamera(this.rect, { width, height, padding: { top: 12, bottom: 12, left: 8, right: 8 } }, { tilt: 28, dist: 20, headroom: 1, margin: 0.2 });
    const { camera, keep } = battleView(this.data.stage, part, width, height);
    // The upper rows may reach between the counters in the corners, as in the client; the first row stays above the cards.
    return fitColumns(clearHud(new Camera(camera), { top: Math.min(40, height * .09), bottom: Math.min(158, Math.max(88, height * .215)) }, keep, { width, height }), keep, width, height);
  }
  /** Points the board at `camera`: everything on it takes its place from there. */
  look(camera) {
    this.projection = arenaCamera(camera, this.parts, this.part); this.boardDirty = true;
    syncThreeCamera(camera, this.camera, Math.max(1, this.host.clientWidth), Math.max(1, this.host.clientHeight));
    this.art?.show?.(this.part);
    for (const gate of this.gates?.group.children ?? []) gate.visible = inArena(this.parts, this.part, gate.position.y);
    this.deviceModels?.show(row => inArena(this.parts, this.part, row));
    if (this.stageEffects) this.stageEffects.dirty = true;
    const inView = this.parts?.parts[this.part];
    for (const tile of this.tiles)
      if (tile.button) {
        tile.button.hidden = !!inView && (tile.row < inView.r0 || tile.row > inView.r1);
        const points = this.corners(tile.row, tile.col);
        const x = Math.min(...points.map((p) => p.x)),
          y = Math.min(...points.map((p) => p.y));
        const width = Math.max(...points.map((p) => p.x)) - x,
          height = Math.max(...points.map((p) => p.y)) - y;
        Object.assign(tile.button.style, {
          left: `${x}px`,
          top: `${y}px`,
          width: `${width}px`,
          height: `${height}px`,
          clipPath: `polygon(${points.map((p) => `${((p.x - x) / width) * 100}% ${((p.y - y) / height) * 100}%`).join(",")})`,
        });
      }
  }
  /** Takes the view to the part the battle has come to: through black, or along the way. A battle that was opened or wound
   * to another moment shows its part at once. */
  followParts(battle, dt) {
    const part = battle ? battlePart(battle) : this.part, jump = Math.abs((battle?.time ?? 0) - (this.seenAt ?? 0)) > 1;
    this.seenAt = battle?.time ?? 0;
    const { parts, move, seconds } = this.parts;
    if (part !== (this.travel?.to ?? this.part) && parts[part]) {
      if (jump || matchMedia('(prefers-reduced-motion: reduce)').matches) { this.travel = null; this.curtain.hidden = true; this.part = part; this.look(this.cameraOf(part)); return; }
      this.travel = { to: part, at: 0, from: this.projection.clone(), goal: this.cameraOf(part) };
    }
    const way = this.travel; if (!way) return;
    way.at = Math.min(1, way.at + dt / seconds);
    if (move === 'cut') {
      // Black by a quarter of the time; from two thirds on the new part opens from its middle.
      if (way.at >= .3 && this.part !== part) { this.part = part; this.look(way.goal); }
      const open = Math.max(0, way.at - .67) / .33 * 110;
      this.curtain.hidden = way.at >= 1; this.curtain.style.opacity = Math.min(1, way.at * 4);
      this.curtain.style.background = open ? `radial-gradient(ellipse, transparent ${open - 12}%, #000 ${open}%)` : '#000';
    } else { this.part = part; this.look(lerpCamera(way.from, way.goal, way.at * way.at * (3 - 2 * way.at))); }
    if (way.at >= 1) this.travel = null;
  }
  pickAt(clientX, clientY) {
    const rect = this.host.getBoundingClientRect(),
      g = this.data.stage.geometry;
    return pickTile(
      this.projection,
      clientX - rect.left,
      clientY - rect.top,
      this.heightAt,
      [...new Set(this.tiles.map(t => this.heightAt(t.row, t.col)))].sort((a, b) => b - a),
      g.rows,
      g.cols,
    );
  }
  worldAt(clientX, clientY, tile) {
    const rect = this.host.getBoundingClientRect();
    return this.projection.unproject(
      clientX - rect.left,
      clientY - rect.top,
      this.heightAt(tile.row, tile.col),
    );
  }
  /** Whether the map has anything on this tile: what lies around it is scenery. */
  usedTile(row, col) { const g = this.data.stage.geometry; return !NOTHING.has(g.tileLegend[g.tileGrid[row]?.[col]]?.key ?? 'tile_empty'); }
  corners(row, col, inset = 0) {
    const h = this.heightAt(row, col) + 0.012,
      d = 0.485 - inset;
    return [
      [-d, -d],
      [d, -d],
      [d, d],
      [-d, d],
    ].map(([x, y]) => this.projection.project(col + x, row + y, h));
  }
  highlight(overlay = {}) {
    this.overlay = overlay;
  }
  drawSurface() {
    const g = this.surface,
      state = this.overlay,
      geometry = this.data.stage.geometry;
    g.clear();
    const polygon = (row, col, color, alpha, stroke = 0, inset = 0) => {
      const points = this.corners(row, col, inset);
      g.lineStyle(stroke, color, 0.85)
        .beginFill(color, alpha)
        .drawPolygon(points.flatMap((p) => [p.x, p.y]))
        .endFill();
    };
    // Terrain that looks like any other tile but is not: a tile enemies walk and nobody deploys on is hatched,
    // a special tile carries the colour of what it does (stage-tile-view.js). Water is told by its own colour.
    for (const tile of this.tiles) {
      const h = this.heightAt(tile.row, tile.col) + 0.012;
      if (tile.kind === 'ground-closed') {
        g.lineStyle(2, 0x9fb2b8, 0.45);
        for (const [x0, y0, x1, y1] of [[-.32, -.08, -.08, -.32], [-.32, .32, .32, -.32], [.08, .32, .32, .08]]) {
          const a = this.projection.project(tile.col + x0, tile.row + y0, h), b = this.projection.project(tile.col + x1, tile.row + y1, h);
          g.moveTo(a.x, a.y).lineTo(b.x, b.y);
        }
      }
      if (tile.feature && tile.kind !== 'water') polygon(tile.row, tile.col, Number('0x' + tile.feature.color.slice(1)), 0.2, 2, 0.1);
    }
    // A floating platform has no body: it opens the water tile under it to deployment (arkpedia.js, platformTiles).
    for (const key of this.currentBattle?.platformTiles ?? []) {
      const [row, col] = key.split(',').map(Number);
      polygon(row, col, 0x52b47e, 0.2, 2, 0.08);
    }
    // A charging tile-bound device (Originium Altar, Ice Crystal): the tiles its pulse reaches, brighter as it fills.
    for (const marker of this.deviceMarkers ?? []) {
      const reach = marker.tiles.filter(([row, col]) => row >= 0 && col >= 0 && row < geometry.rows && col < geometry.cols);
      for (const [row, col] of reach)
        polygon(row, col, DEVICE_MARKER_TONES[marker.tone], 0.04 + 0.22 * (marker.charge ?? 0) ** 3, 0, 0.04);
    }
    // The ink event's character tiles (arkpedia-stage-ink.js): gold for Wealth, red for Soldier, blue for Stamp, green for Food, brown for Highland, grey for a tile with
    // no character; fainter while something standing on its patch stops the print.
    const ink = this.currentBattle?.stageInk;
    if (ink?.rule) {
      const stopped = ink.blocked();
      for (const [key, tile] of ink.tiles) if (ink.valid(key))
        polygon(tile.row, tile.col, tile.character === 'Fortune' ? 0xe0b54a : tile.character === 'Camp' ? 0xd9584a : tile.character === 'Trigger' ? 0x6fb3e0 : tile.character === 'Food' ? 0x7fc46b : tile.character === 'Highland' ? 0xb58a5a : tile.character === 'Anchor' ? 0xb08be0 : tile.character === 'Carp' || tile.character === 'Pure' ? 0x2b2f36 : 0x9aa3a8, stopped.has(key) ? .1 : .3, 2, .05);
      // The Writing Knife (white) or a character card (black) while it is on its tile.
      for (const mark of ink.marks) polygon(mark.row, mark.col, mark.kind === 'knife' ? 0xffffff : 0x20242a, .6, 2, .28);
    }
    // Nethersea Brand (arkpedia-stage-nethersea.js): deep teal on Brand tiles, brighter edge while a tile is still protected
    // from spreading; dormant Brand tiles get a faint wash.
    const brand = this.currentBattle?.stageNethersea;
    for (const tile of brand?.tiles.values() ?? []) {
      if (tile.mode === 1) polygon(tile.row, tile.col, 0x1f8a8a, .42, brand.protectedNow(tile) ? 2 : 1, .05);
      else polygon(tile.row, tile.col, 0x3c6b73, .1, 0, .05);
    }
    for (const tile of this.currentBattle?.stageReeds?.tiles.values() ?? []) {
      polygon(tile.row, tile.col, tile.mode === 1 ? 0xef6d38 : tile.mode === 2 ? 0x69b1c1 : 0x7b9a53,
        tile.mode === 1 ? .34 : .15, tile.mode === 1 ? 2 : 1, .06);
    }
    // 14-18: the Kindling Revenant's beams (red from the left, gold from the guns) and a firing gun's row.
    const revenant = this.currentBattle?.stageRevenant;
    if (revenant?.rows) {
      const reach = revenant.beamReach;
      // The reach is unbounded on its far side (±Infinity): draw only the map's columns.
      const span = side => side ? [Math.max(0, side[0]), Math.min(geometry.cols - 1, side[1])] : [0, -1];
      const [r0, r1] = span(reach.red), [g0, g1] = span(reach.gold);
      for (const row of revenant.rows) {
        for (let col = r0; col <= r1; col++) polygon(row, col, 0xe5433a, .3, 0, .08);
        for (let col = g0; col <= g1; col++) polygon(row, col, 0xf2c24e, .3, 0, .08);
      }
      for (const gun of revenant.guns) if (gun.firing && this.currentBattle.time >= gun.firing.at)
        for (let col = 0; col < gun.col; col++) if (this.currentBattle.grid.inRect(gun.row, col)) polygon(gun.row, col, 0xe5433a, .2, 0, .2);
    }
    // Chapter 16: tiles under Toxic Pollution (enemies there are hidden; nothing can be deployed).
    for (const [row, col] of this.currentBattle?.stageMainline16?.pollutedTiles?.() ?? []) if (this.usedTile(row, col)) polygon(row, col, 0x5e0f0b, .42, 0, .01); // The client's dark red stain.
    // Chapter 15: the tile the Intrusive Call is carrying an enemy to (occupying it stops the deploy).
    const prtsMarker = this.currentBattle?.stagePrts?.marker;
    if (prtsMarker) polygon(prtsMarker[0], prtsMarker[1], 0xffffff, .28, 3, .12);
    // Lone Trail cw-p: the rail tile the Planetary Debris is being steered to glows until it arrives (map_038_sign_glow_01).
    const steerTarget = this.currentBattle?.stageGravity?.steering?.target;
    if (steerTarget) polygon(steerTarget[0], steerTarget[1], 0x7fe3ff, .35, 3, .1);
    for (const tile of this.currentBattle?.stageEpoch?.tiles.values() ?? [])
      polygon(tile.row, tile.col, 0x9877d5, .22, 1, .04);
    for (const e of this.currentBattle?.stageMagicCircuit?.entries.values() ?? []) {
      if(e.spec.resonator)polygon(e.row,e.col,e.activated?0x40c9ff:0x6b7f99,e.activated?0.25:0.12,2,0.15);
      if(e.spec.reflector&&e.unit.alive&&e.unit.deployed){
        const height=this.heightAt(e.row,e.col)+0.05;
        const ends=FLUX_REFLECTOR_PORTS[e.unit.dir].map(dir=>{const [dr,dc]=dirVec(dir);
          return this.projection.project(e.col+dc*.42,e.row+dr*.42,height);});
        const center=this.projection.project(e.col,e.row,height);
        g.lineStyle(7,0xe7cb80,.9).moveTo(ends[0].x,ends[0].y).lineTo(center.x,center.y).lineTo(ends[1].x,ends[1].y);
      }
    }
    for (const route of this.currentBattle?.stageMagicCircuit?.field?.routes.values() ?? []) {
      g.lineStyle(5, 0x40c9ff, 0.75);
      for (const [i, cell] of route.path.entries()) {
        const p = this.projection.project(cell.col, cell.row, this.heightAt(cell.row, cell.col) + 0.04);
        if (i) g.lineTo(p.x, p.y); else g.moveTo(p.x, p.y);
      }
    }
    for (const {row, col} of this.data.stage.rules?.forbiddenLocations ?? []) {
      polygon(row, col, 0xd74b4b, 0.18, 1, 0.05);
      const points = this.corners(row, col, 0.22);
      g.lineStyle(3, 0xef7777, 0.9);
      for (const [a, b] of [[0, 2], [1, 3]]) g.moveTo(points[a].x, points[a].y).lineTo(points[b].x, points[b].y);
    }
    if (state.routes) drawRoutes(g, this.data.stage.pathing.paths, (col, row) => this.projection.project(col, row, this.heightAt(row, col) + 0.025));
    for (const key of state.available || [])
      polygon(Math.floor(key / 21), key % 21, 0x72bd50, 0.38, 1, 0.025);
    const range = state.range || [];
    for (const key of range) {
      const row = Math.floor(key / 21),
        col = key % 21;
      if (row >= 0 && col >= 0 && row < geometry.rows && col < geometry.cols) {
        polygon(row, col, 0xffaf26, 0.12);
        for (const stripe of tileRangeStripes) {
          const points = stripe.map(([x, y]) => this.projection.project(col + x, row + y, this.heightAt(row, col) + .014));
          g.lineStyle(0).beginFill(0xffa51e, .55).drawPolygon(points.flatMap(p => [p.x, p.y])).endFill();
        }
      }
    }
    g.lineStyle(2, 0xf0bf63, 0.95);
    const corners = new Map();
    for (const edge of regionEdges(range, geometry.rows, geometry.cols)) {
      const h = this.heightAt(edge.row, edge.col) + 0.015;
      const a = this.projection.project(...edge.a, h),
        b = this.projection.project(...edge.b, h);
      g.moveTo(a.x, a.y).lineTo(b.x, b.y);
      for (const [world, screen] of [
        [edge.a, a],
        [edge.b, b],
      ]) {
        const key = world.join(",");
        if (!corners.has(key)) corners.set(key, []);
        corners.get(key).push(screen);
      }
    }
    // At a raised/ground boundary the same world corner projects to two heights.
    // Join the outside contour over the vertical step, without adding internal tile borders.
    for (const points of corners.values())
      if (points.length === 2) {
        const [a, b] = points;
        if (Math.hypot(a.x - b.x, a.y - b.y) > 0.1)
          g.moveTo(a.x, a.y).lineTo(b.x, b.y);
      }
    for (const tile of [state.chosen, this.focusTile])
      if (tile) polygon(tile.row, tile.col, 0xe3f2ee, 0.12, 2, 0.02);
  }
  /** Tile-bound devices have no unit and no skeleton: each gets a named marker with its charge. */
  drawDeviceMarkers() {
    this.deviceViews ??= new Map();
    const live = new Set();
    for (const marker of this.deviceMarkers) {
      live.add(marker.id);
      let mark = this.deviceViews.get(marker.id);
      if (!mark) {
        mark = new FallbackActor({ defId: marker.key, name: marker.name, side: 'neutral' }, { tone: DEVICE_MARKER_TONES[marker.tone], modelled: !!deviceShape(marker.key) });
        this.pixi.stage.addChild(mark.spine);
        this.deviceViews.set(marker.id, mark);
      }
      const point = this.projection.project(marker.col, marker.row, this.heightAt(marker.row, marker.col));
      mark.spine.scale.set(point.s / 400);
      mark.spine.position.set(point.x, point.y);
      // Behind a unit on the same tile, in front of the tiles behind it.
      mark.spine.zIndex = this.depth(point.y) - .5;
      mark.setCharge(marker.charge);
    }
    for (const [id, mark] of this.deviceViews) if (!live.has(id)) { mark.destroy(); this.deviceViews.delete(id); }
  }
  /** Solid shapes for the devices without a model of their own: units and tile-bound ones alike. Returns whether one changed. */
  syncDevices(battle) {
    const devices = this.deviceMarkers.map(({ id, key, row, col, dir, charge }) => ({ id, key, x: col, y: row, dir, charge }));
    syncFallbackLabels([...this.deviceViews?.values() ?? [], ...[...this.views.values()].map(view => view.actor)]);
    for (const [id, view] of this.views) {
      const u = view.unit;
      if (!u.alive || !(view.actor instanceof FallbackActor) || !view.actor.modelled || u.mem?.regularHidden) continue;
      devices.push({ id, key: u.defId, x: u.x, y: u.y, dir: u.side === 'enemy' && !view.actor.device ? 'LEFT' : u.dir, charge: deviceCharge(battle, u), dim: view.actor.spine.alpha < 1 });
    }
    for (const device of devices) device.z = this.heightAt(Math.round(device.y), Math.round(device.x));
    return this.deviceModels.sync(devices);
  }
  /** The artillery HUD and the reticle over the operator its `gunctrl_mark` holds (the next shot's target). */
  drawArtillery(battle) {
    const guns = battle?.stageArtilleryHud?.() ?? [];
    if (!this.artilleryMarks) {
      this.artilleryMarks = new Sketch();
      this.artilleryMarks.zIndex = 5000;
      this.pixi.stage.addChild(this.artilleryMarks);
    }
    const g = this.artilleryMarks;
    g.clear();
    for (const gun of guns) {
      const unit = gun.markId != null ? battle.units.find(u => u.id === gun.markId && u.alive) : null;
      if (!unit) continue;
      const p = this.projection.project(unit.x, unit.y, this.heightAt(Math.round(unit.y), Math.round(unit.x)));
      const r = Math.max(10, p.s * 0.18), full = gun.sp / gun.spCost;
      // Brighter and pulsing in the last moments before the shot.
      const pulse = full > .9 ? .6 + .4 * Math.abs(Math.sin(battle.time * 8)) : .75;
      g.lineStyle(2, 0xff3b30, pulse).drawCircle(p.x, p.y, r);
      g.lineStyle(2, 0xff3b30, pulse).drawCircle(p.x, p.y, r * .45);
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]])
        g.moveTo(p.x + dx * r * .6, p.y + dy * r * .6).lineTo(p.x + dx * r * 1.35, p.y + dy * r * 1.35);
    }
    const key = guns.map(gun => `${gun.id}:${Math.floor(gun.sp)}:${gun.markId}`).join('|');
    if (key === this.artilleryHudKey) return;
    this.artilleryHudKey = key;
    this.artilleryHud.replaceChildren(...guns.map(gun => {
      const row = document.createElement('div'), fill = document.createElement('span'), label = document.createElement('b'), note = document.createElement('small');
      const left = Math.max(0, (gun.spCost - gun.sp) / gun.spPerSecond);
      row.className = 'artillery-hud-row' + (gun.sp / gun.spCost >= .9 ? ' warning' : '');
      label.textContent = gun.name ?? 'Secondary Defense Artillery';
      fill.className = 'artillery-hud-fill';
      fill.style.width = `${Math.max(0, Math.min(100, 100 * gun.sp / gun.spCost))}%`;
      note.textContent = `${Math.floor(gun.sp)} / ${gun.spCost} SP · ${left < .05 ? (gun.markId == null ? 'ready · waiting for a target' : 'firing') : `fires in ${Math.ceil(left)} s`}`;
      const bar = document.createElement('div'); bar.className = 'artillery-hud-bar'; bar.append(fill);
      row.append(label, bar, note);
      return row;
    }));
  }
  /** The layer of a body by where its feet are: 1000 at the top of the picture, 2500 at the most, under the shots (2600). */
  depth(y) { return 1000 + y * Math.min(1, 1500 / this.pixi.screen.height); }
  drawPreview() {
    const chosen = this.overlay.chosen,
      id = this.overlay.operator;
    if (!chosen || !id) {
      this.preview?.actor.destroy();
      this.preview = null;
      return;
    }
    const key = `operator/${id}/default/${chosen.dir === "UP" ? "back" : "front"}`;
    if (this.preview?.key !== key) {
      this.preview?.actor.destroy();
      const loaded = this.preloaded.get(key);
      if (!loaded) return;
      const actor = new BattleActor(loaded.skeleton, loaded.entry);
      this.pixi.stage.addChild(actor.spine);
      actor.update(0.001);
      this.preview = { key, actor };
    }
    const p = this.projection.project(
      chosen.col,
      chosen.row,
      this.heightAt(chosen.row, chosen.col),
    );
    const spine = this.preview.actor.spine;
    spine.scale.set(((chosen.dir === "LEFT" ? -1 : 1) * p.s) / 400, p.s / 400);
    spine.position.set(p.x, p.y);
    spine.alpha = 0.7;
    spine.zIndex = 2000;
  }
  zoneOf = lastingZone;
  /** `standing`: the next battle drawn is one already under way, whose units have made their entrance. */
  clear({ standing = false, zones = [] } = {}) {
    this.standing = standing;
    this.currentBattle = null;
    this.highlight();
    this.preview?.actor.destroy();
    this.preview = null;
    for (const v of this.views.values()) {
      v.actor.destroy();
      v.hp.destroy();
    }
    this.views.clear();
    this.blasts = [];
    this.zones = zones;
    this.deviceMarkers = [];
    for (const actor of this.deviceViews?.values() ?? []) actor.destroy();
    this.deviceViews?.clear();
    this.battleEffects.clear();
    if (this.deviceModels.models.size) this.boardDirty = true;
    this.deviceModels.clear();
    this.skillParticles?.clear();
    for (const pass of this.nativeEffectPasses()) pass.clear();
  }
  render(battle, dt, events, realDt = 0) {
    this.currentBattle = battle; this.turn = ((this.turn ?? 0) + 1) % 2;
    if (this.parts) this.followParts(battle, Math.max(dt, realDt));
    // A non-actor effect pass may need the current visible Spine pose. Legacy
    // passes keep their existing update order unless they explicitly opt in.
    const nativePasses=this.nativeEffectPasses();
    for(const pass of nativePasses)if(pass.updateAfterActors!==true)pass.update(battle);
    this.deviceMarkers = tileDeviceMarkers(battle);
    this.drawDeviceMarkers();
    this.drawArtillery(battle);
    this.drawSurface();
    this.drawPreview();
    this.onLayout?.();
    // Names for a screen reader need not follow every picture.
    const naming = !(performance.now() - this.namedAt < 200), operatorLabels = new Map();
    if (naming) this.namedAt = performance.now();
    if (battle) {
      const live = new Set();
      for (const u of battle.units) {
        if (!u.alive || u.mem?.effectOnly) continue;
        live.add(u.id);
        // Reviewed original abilities can explicitly face the Front skeleton
        // while healing, even when the operator is deployed facing up.
        const back = u.side === "ally" && (u.mem?.regularVisualDirection ?? u.dir) === "UP"
          && u.mem?.regularAttackFacing !== "Front" && !u.mem?.regularFormVisual?.forceFront;
        let key = regularModelKey(u);
        // What the client's own table says of an enemy: whether it has a body and a gauge, and its pose.
        const { table, pending } = this.battleEffects.art, kit = u.side === "enemy" ? kitOf(table, prefabOf(u)) : null;
        const drawn = !kit || !!this.data.sd.models[key] || !!deviceShape(u.defId);
        if (!drawn && pending) continue;
        const formVisual = u.mem?.regularFormVisual ?? (kit && (u.mem?.enemyPhase || u.mem?.enemyCast)
          ? poseOf(kit, u, battle.time, clip => this.preloaded.get(key)?.entry.animations?.[clip] ?? 0) : undefined);
        // Some original back skeletons omit the outgoing substitute clips. The
        // source front skeleton contains them; use it only for that transition.
        if (back && formVisual?.clip && !this.preloaded.get(key)?.entry.animations?.[formVisual.clip]) {
          const front = `operator/${u.defId}/default/front`;
          if (this.preloaded.get(front)?.entry.animations?.[formVisual.clip]) key = front;
        }
        let view = this.views.get(u.id);
        const sameLife=!!view&&view.unit===u&&view.life===u.deploySeq;
        // Streamed models can arrive after a unit's fallback was created. The
        // model key and deployment are unchanged, but the actor must upgrade.
        const replacing = !!view && (view.key !== key || !sameLife
          || view.actor instanceof FallbackActor && this.preloaded.has(key));
        if (replacing) {
          view.actor.destroy(); view.hp.destroy(); this.views.delete(u.id); view = null;
        }
        if (!view) {
          const loaded = this.preloaded.get(key);
          const heartCandle = u.defId === 'enemy_5601_entlec' && u.mem?.entelechiaHost;
          const effectOnly = !!u.mem?.stageSurfaceOnly || !drawn && !!kit.bare || nativePasses.some(pass => pass.isActor?.(u) === true);
          const skillIndex = this.data.operators[u.defId]?.skills.findIndex(skill => skill.id === u.skill?.id);
          const actor = effectOnly ? new EffectOnlyActor(P, { gaugeHeight: 280 })
            : heartCandle ? new HeartCandleActor(P)
            : loaded ? new BattleActor(loaded.skeleton, loaded.entry,
              skillIndex >= 0 ? skillIndex : null,
              { attackDrivenSkill: u.profile?.attackDrivenSkill === true })
            : new FallbackActor(u, { modelled: !!deviceShape(u.defId), waiting: !!this.data.sd.models[key] && !this.missing.has(key), name: this.enemyName?.(u.defId, u.name ?? u.def?.name) });
          const hp = new Sketch();
          this.pixi.stage.addChild(actor.spine, hp);
          if (!sameLife && !this.standing && (!kit || comesIn(kit))) actor.deploy();
          view = { actor, hp, key, unit:u, life:u.deploySeq, effectOnly };
          this.views.set(u.id, view);
        }
        view.unit = u;
        const gramophone = battle.stageGramophones?.entries.get(u.mem?.stageDeviceId);
        view.actor.setSide?.(gramophone?.control ?? u.side);
        if (view.actor instanceof FallbackActor) view.actor.setMarkerState?.(u.mem?.markerState ?? null);
        const capture = battle.capturableStageDevices?.entries.get(u.mem?.stageDeviceId);
        if (capture) view.actor.spine.alpha = capture.state === 'rebooting' ? .45 : 1;
        // A unit that cannot be aimed at for its stealth is see-through, as in the game.
        else if (!view.actor.device) view.actor.spine.alpha = u.s.flags.stealth || u.s.flags.camou ? .55 : 1;
        // An owner may take its unit off the field visually without ending its life (Ch'en the Dawnstreak S2).
        view.actor.spine.visible = view.hp.visible = !u.mem?.regularHidden;
        // What only stands there, and a device that nothing can damage, has no health to show.
        if (u.mem?.stageSurfaceOnly || u.mem?.scenery || view.actor.device && u.s.flags.invulnerable && u.s.flags.untargetable) view.hp.visible = false;
        const point = this.projection.project(
          u.x,
          u.y,
          this.heightAt(Math.round(u.y), Math.round(u.x)) + regularVisualHeight(formVisual, battle.time),
        );
        // Common skeleton scale preserves the slug's smaller size relative to an operator.
        const scale = point.s / 400;
        view.facing = spriteFacing(u, view);
        view.actor.spine.scale.set(view.facing * scale, scale);
        view.actor.spine.position.set(point.x, point.y);
        view.actor.spine.zIndex = this.depth(point.y);
        if (dt > 0)
          view.moving =
            view.x !== undefined &&
            Math.hypot(u.x - view.x, u.y - view.y) > 0.0001;
        if (u.side === "enemy")
          view.actor.setBase(view.moving ? "move" : "idle");
        view.actor.setSkill(
          !!u.skill?.active || battle.time < u.skillAnimUntil,
        );
        view.actor.setRegularSkin(u.mem?.regularSpineSkin);
        view.actor.setRegularVisual(formVisual);
        view.actor.setAttackSpeedScale?.(u.s.slowDownRate);
        // A deployment's entrance may finish while the combat clock is paused. Attacks and skills never advance then.
        // On a slow device (`light`, frame-care.js) half of the bodies are animated on this picture, the others on the next.
        view.owed = (view.owed ?? 0) + (dt || (view.actor.mode === "deploy" ? realDt : 0));
        if (!this.light || !view.shown || (this.turn + u.id) % 2 === 0) { view.actor.update(view.owed); view.owed = 0; view.shown = true; }
        view.x = u.x;
        view.y = u.y;
        view.hp.clear();
        // The bars are drawn around their own origin and in whole pixels, so a unit that walks takes them along as they are.
        const size = Math.round(point.s), w = Math.round(Math.max(Math.min(24, size * .9), Math.min(96, size * 0.5))), y = 0, x = -w / 2;
        // They lie at the unit's feet, as in the client: over its head they would cover whoever stands in the row behind.
        const below = Math.round(size * .2), head = -below - Math.round(view.actor.gaugeHeight * scale);
        view.hp.position.set(point.x, point.y + below);
        if (u.mem?.enemySign) {
          // mainline14_enemy_sign_effect (enemy_common_sign_01): a red marker over the listed enemies.
          const sy = head - 12, sr = Math.max(6, Math.min(10, size * 0.08));
          view.hp.lineStyle(1.5, 0x2a0a0a).beginFill(0xe0303a)
            .drawPolygon([-sr, sy - sr, sr, sy - sr, 0, sy + sr * .4]).endFill().lineStyle(0);
        }
        if (!u.mem?.regularHideHp && !kit?.noGauge) {
          view.hp
            .beginFill(0x10191d, 0.9)
            .drawRect(x - 1, y - 1, w + 2, 6)
            .endFill();
          view.hp
            .beginFill(u.side === "ally" || u.mem?.regularModelFacing ? 0x64d5ae : 0xe27c66)
            .drawRect(x, y, w * Math.max(0, Math.min(1, u.hp / u.s.maxHp)), 4)
            .endFill();
          // A barrier lies over the HP bar in white, as long as it is large; a barrier of hits has one mark for each.
          const guard = protection(u);
          if (guard.amount > 0) view.hp.beginFill(0x10191d, .9).drawRect(x - 1, y - 5, w + 2, 4).endFill()
            .beginFill(0xf4f8ff).drawRect(x, y - 4, Math.max(2, w * Math.min(1, guard.amount)), 3).endFill();
          for (let i = 0; i < Math.min(8, guard.hits); i++) view.hp.lineStyle(1, 0x10191d, .9).beginFill(0xffd97a)
            .drawRect(x + i * 7, y - (guard.amount > 0 ? 11 : 7), 5, 5).endFill().lineStyle(0);
        }
        // Elemental injury: a coloured bar over the health, which empties again while its burst runs.
        const element = u.mem?.regularHideHp || kit?.noGauge ? null : elementGauge(u);
        if (element) {
          const guarded = protection(u), top = y - 5 - (guarded.amount > 0 ? 4 : 0) - (guarded.hits > 0 ? 7 : 0), colour = ELEMENT_COLOUR[element.element] ?? 0xffffff;
          view.hp.beginFill(element.burst ? colour : 0x10191d, element.burst ? .45 : .9).drawRect(x - 1, top, w + 2, 4).endFill()
            .beginFill(colour).drawRect(x, top + .5, Math.max(1, w * element.fraction), 3).endFill();
        }
        const skill = u.side === "ally" || u.mem?.regularModelFacing ? skillHud(skillSourceFor(u)?.skill) : null;
        const ammo = u.side === 'enemy' ? u.mem?.enemyAmmo ?? u.mem?.hudPips : null;
        if (capture?.state === 'rebooting') {
          const fraction = Math.max(0, Math.min(1, (battle.time - capture.activeAt) / capture.spec.duration));
          view.hp.beginFill(0x263238, .95).drawRect(x, y + 7, w, 4).endFill();
          view.hp.beginFill(0xffa235).drawRect(x, y + 7, w * fraction, 4).endFill();
        }
        if (ammo) {
          const gap = 2, width = Math.min(10, (w - (ammo.max - 1) * gap) / ammo.max);
          for (let i = 0; i < ammo.max; i++) view.hp
            .beginFill(i < ammo.current ? 0xffb454 : 0x263238, .95)
            .drawRect(x + i * (width + gap), y + 7, width, 4).endFill();
        }
        const ident = u.side === 'enemy' ? u.mem?.identityGauge : null;
        if (ident) {
          // Chapter-12 identification: two halves, phase one then phase two.
          const half = (w - 2) / 2;
          for (let i = 0; i < 2; i++) {
            const f = i + 1 < ident.phase ? 1 : i + 1 === ident.phase ? ident.fraction : 0;
            view.hp.beginFill(0x263238, .95).drawRect(x + i * (half + 2), y + 7, half, 4).endFill();
            if (f > 0) view.hp.beginFill(0x7fc8ff).drawRect(x + i * (half + 2), y + 7, half * f, 4).endFill();
          }
        }
        if (skill) {
          // The green SP gauge sits immediately below HP; orange counts down an active skill.
          view.hp
            .beginFill(0x10191d, 0.95)
            .drawRect(x - 1, y + 6, w + 2, 5)
            .endFill();
          view.hp
            .beginFill(skill.state === "overloaded" ? 0xf04c39 : skill.state === "active" ? 0xffa235 : 0x9bd538)
            .drawRect(x, y + 7, Math.round(w * skill.fraction * 2) / 2, 3)
            .endFill();
          if (skill.ready) {
            // Compact game-style ready diamond and lightning bolt. No pulsing while paused.
            const cy = head - 15,
              radius = Math.max(9, Math.min(13, size * 0.12));
            view.hp
              .lineStyle(1.5, 0x242820)
              .beginFill(skill.charged ? 0xf04c39 : 0xffd953)
              .drawPolygon([
                0, cy - radius,
                radius, cy,
                0, cy + radius,
                -radius, cy,
              ])
              .endFill()
              .lineStyle(0);
            view.hp
              .beginFill(0x242820)
              .drawPolygon([
                radius * 0.15, cy - radius * 0.65,
                -radius * 0.4, cy + radius * 0.05,
                -radius * 0.02, cy + radius * 0.05,
                -radius * 0.15, cy + radius * 0.65,
                radius * 0.4, cy - radius * 0.12,
                radius * 0.04, cy - radius * 0.12,
              ])
              .endFill();
          }
        }
        const ammunition = u.side === 'ally' ? ammunitionHud(u) : null;
        if (ammunition) {
          const top = y + (skill ? 13 : 6), segment = w / ammunition.maximum;
          for (let i = 0; i < ammunition.maximum; i++) view.hp
            .beginFill(i < ammunition.current ? 0x63c7ef : 0x243a43, .95)
            .drawRect(x + i * segment, top, Math.max(1, segment - 1), 3)
            .endFill();
        }
        view.hp.zIndex = 3000;
        if (naming && u.side === "ally")
          operatorLabels.set(
            `${u.tileR},${u.tileC}`,
            `${u.name}, row ${u.tileR + 1}, column ${u.tileC + 1}. ${skill?.text || (u.skill?.noSkill ? "No skills" : "Passive skill")}${ammunition ? `. ${ammunition.text}` : ''}`,
          );
      }
      for (const [id, v] of this.views)
        if (!live.has(id)) {
          if (v.dying === undefined) {
            const death = v.unit?.mem?.regularDeathVisual;
            if (death?.hide) v.actor.spine.visible = false;
            if (death?.die) v.actor.setRegularVisual(death);
            v.deathDuration = Number.isFinite(death?.duration) && death.duration > 0 ? death.duration : 0.6;
            v.dying = v.deathDuration;
            v.actor.die();
            v.hp.clear();
          }
          v.dying -= dt || realDt;
          v.actor.update(dt || realDt);
          v.actor.spine.alpha = Math.max(0, v.dying / v.deathDuration);
          if (v.dying > 0) continue;
          v.actor.destroy();
          v.hp.destroy();
          this.views.delete(id);
        }
      for (const ev of events) {
        if (ev[0] === "skill" && ev[2] === 1) {
          const unit = battle.units.find(u => u.id === ev[1]);
          if (unit) this.skillParticles?.trigger(unit);
        }
        // A blast the battle reports (an Originium Altar's pulse, an Ice Crystal, an enemy's death area, a device going
        // off): without it the damage lands with nothing on the board to explain it.
        if (ev[0] === "fx" && ev[1] === "explode")
          (this.blasts ??= []).push({ x: ev[2], y: ev[3], r: ev[4]?.r ?? 1, color: BLAST_COLORS[ev[4]?.kind] ?? BLAST_COLORS.default, age: 0 });
        const zone = lastingZone(ev, battle.time);
        if (zone) (this.zones ??= []).push(zone);
        if (ev[0] !== "atk") continue;
        const v = this.views.get(ev[1]);
        const u = battle.units.find((u) => u.id === ev[1]);
        v?.actor.attack?.(u?.s.interval || 1, false, ev[4]);
      }
    }
    if (naming) for (const t of this.tiles) {
      if (!t.button) continue;
      const label = (battle?.stageScenery?.brokenStumps.has(`${t.row},${t.col}`) ? "Destroyed stump. Deployment prohibited. " :
        battle?.stageForbiddenTiles?.has(`${t.row},${t.col}`) ? "Deployment prohibited. " : "") + (operatorLabels.get(`${t.row},${t.col}`) ||
        `${t.label}, row ${t.row + 1}, column ${t.col + 1}`);
      if (t.button.getAttribute("aria-label") !== label)
        t.button.setAttribute("aria-label", label);
    }
    if (!this.fx) {
      this.fx = new Sketch();
      this.fx.zIndex = 4000;
      // Marks that lie on the floor: under the bodies (1000 and up) and their bars.
      this.floor = new Sketch();
      this.floor.zIndex = 490;
      this.pixi.stage.addChild(this.fx, this.floor);
    }
    this.fx.clear(); this.floor.clear();
    for (const { row, col } of battle?.stageScenery?.brokenStumps.values() ?? []) {
      const points = [[-.38, -.38], [.38, -.38], [.38, .38], [-.38, .38]]
        .map(([x, y]) => this.projection.project(col + x, row + y, this.heightAt(row, col) + .025));
      this.floor.lineStyle(2, 0x94745c, .9).beginFill(0x302622, .92)
        .drawPolygon(points.flatMap(p => [p.x, p.y])).endFill();
      this.floor.lineStyle(2, 0xd8a079, .9).moveTo(points[0].x, points[0].y).lineTo(points[2].x, points[2].y)
        .moveTo(points[1].x, points[1].y).lineTo(points[3].x, points[3].y).lineStyle(0);
    }
    // Lasting areas: a filled disc with an outline, fading out over its last second.
    this.zones = (this.zones ?? []).filter(z => battle && battle.time < z.end && battle.time + 1e-6 >= z.start - 1e-6);
    for (const z of this.zones) {
      const fade = Math.min(1, (z.end - battle.time) / 1), h = this.heightAt(Math.round(z.y), Math.round(z.x)) + 0.02;
      const ring = Array.from({ length: 36 }, (_, i) => {
        const angle = i / 36 * Math.PI * 2;
        return this.projection.project(z.x + Math.cos(angle) * z.r, z.y + Math.sin(angle) * z.r, h);
      });
      // Over the client's own effect of the area only its outline is drawn: that effect alone hardly shows how far it reaches.
      this.floor.lineStyle(z.drawn ? 1 : 2, z.color, (z.drawn ? .45 : .7) * fade).beginFill(z.color, z.drawn ? 0 : .16 * fade).drawPolygon(ring.flatMap(p => [p.x, p.y])).endFill().lineStyle(0);
    }
    // Londinium artillery: the 21 tiles (range x-2, a 5x5 without its corners) the next shot hits, centred on the tile of
    // the operator its mark holds. The shot takes the target's tile when it fires, so the area follows the target.
    // Fills in as the gun charges and pulses in the last 10%.
    const field = this.data.stage.geometry;
    for (const gun of battle?.stageArtilleryHud?.() ?? []) {
      const unit = gun.markId != null ? battle.units.find(u => u.id === gun.markId && u.alive) : null;
      if (!unit) continue;
      const row = Math.round(unit.y), col = Math.round(unit.x), charge = Math.max(0, Math.min(1, gun.sp / gun.spCost));
      const pulse = charge >= .9 ? .65 + .35 * Math.abs(Math.sin(battle.time * 8)) : 1;
      const tiles = artilleryTiles(row, col).filter(([r, c]) => r >= 0 && c >= 0 && r < field.rows && c < field.cols);
      for (const [r, c] of tiles) {
        const h = this.heightAt(r, c) + .018, corner = (x, y) => this.projection.project(c + x, r + y, h);
        const pts = [corner(-.5, -.5), corner(.5, -.5), corner(.5, .5), corner(-.5, .5)];
        const centre = r === row && c === col;
        this.floor.lineStyle(1, 0xff6b5e, .35 * pulse).beginFill(0xff3b30, ((centre ? .2 : .1) + .25 * charge) * pulse)
          .drawPolygon(pts.flatMap(p => [p.x, p.y])).endFill();
      }
      this.floor.lineStyle(3, 0xff3b30, (.55 + .45 * charge) * pulse);
      for (const edge of regionEdges(tiles.map(([r, c]) => r * 21 + c), field.rows, field.cols)) {
        const h = this.heightAt(edge.row, edge.col) + .02;
        const a = this.projection.project(...edge.a, h), b = this.projection.project(...edge.b, h);
        this.floor.moveTo(a.x, a.y).lineTo(b.x, b.y);
      }
      this.floor.lineStyle(0);
    }
    // Tiles an effect has closed to deployment for now (Steam Knight seals, Frost Nova's and Winter's Scar's ice,
    // the Mandragora's Gaze): a grey-blue cross, unless a device body stands there.
    const sealed = new Set([...(battle?.noDeployTiles ?? []), ...(battle?.mandragoraSeals ?? []).map(t => `${t.row},${t.col}`)]);
    // The part of a stage the fight is not on is closed too; nothing marks it.
    const elsewhere = battle?.stageMainline16?.away ?? battle?.stageMainline17?.away;
    for (const key of sealed) {
      if (elsewhere?.has(key)) continue;
      const [row, col] = key.split(',').map(Number);
      if (!battle.grid?.inRect?.(row, col) || battle.units.some(u => u.alive && u.kind === 'device' && Math.round(u.y) === row && Math.round(u.x) === col)) continue;
      const h = this.heightAt(row, col) + .02, corner = (x, y) => this.projection.project(col + x, row + y, h);
      const pts = [corner(-.4, -.4), corner(.4, -.4), corner(.4, .4), corner(-.4, .4)];
      this.floor.lineStyle(2, 0x8fb4c9, .85).beginFill(0x2a3a44, .35).drawPolygon(pts.flatMap(p => [p.x, p.y])).endFill();
      this.floor.moveTo(pts[0].x, pts[0].y).lineTo(pts[2].x, pts[2].y).moveTo(pts[1].x, pts[1].y).lineTo(pts[3].x, pts[3].y).lineStyle(0);
    }
    // Yurodstvo's Domain (16-16, H16-4): tiles where ally units lose 70 ASPD; a violet square.
    for (const key of battle?.stageDomainTiles ?? []) {
      const [row, col] = key.split(',').map(Number);
      if (!battle.grid?.inRect?.(row, col)) continue;
      const h = this.heightAt(row, col) + .02, corner = (x, y) => this.projection.project(col + x, row + y, h);
      const pts = [corner(-.47, -.47), corner(.47, -.47), corner(.47, .47), corner(-.47, .47)];
      this.floor.lineStyle(2, 0xb07cff, .9).beginFill(0x6a3fb0, .3).drawPolygon(pts.flatMap(p => [p.x, p.y])).endFill().lineStyle(0);
    }
    // Mimic Machine (15-20, H15-4): Heavy Ion orbs (their shrinking collider; the burst radius once triggered) and the
    // rays it fires through its nodes while airborne.
    for (const e of battle?.enemies ?? []) for (const a of e.alive ? e.mem?.ab?.list ?? [] : []) {
      for (const o of Array.isArray(a.orbs) ? a.orbs : []) {
        const h = this.heightAt(Math.round(o.y), Math.round(o.x)) + .45, c = this.projection.project(o.x, o.y, h);
        const ring = (r, color, alpha, fill) => {
          const pts = Array.from({ length: 24 }, (_, i) => this.projection.project(o.x + Math.cos(i / 24 * Math.PI * 2) * r, o.y + Math.sin(i / 24 * Math.PI * 2) * r, h - .43));
          this.fx.lineStyle(2, color, alpha).beginFill(color, fill).drawPolygon(pts.flatMap(p => [p.x, p.y])).endFill().lineStyle(0);
        };
        if (o.fuse != null) ring(o.radius, 0xb08cf0, .9, .18); else ring(o.hit, 0xb08cf0, .55, .06);
        this.fx.beginFill(0xd9c8ff, .95).drawCircle(c.x, c.y, Math.max(4, c.s * .06)).endFill();
      }
      if (a.fly && typeof a.fly === 'object' && 'threshold' in a.fly) {
        // Held in the air by the hand: a cyan ring on the ground under it and a tether up to the hand.
        const g = this.heightAt(Math.round(e.y), Math.round(e.x)) + .02;
        const pts = Array.from({ length: 24 }, (_, i) => this.projection.project(e.x + Math.cos(i / 24 * Math.PI * 2) * .45, e.y + Math.sin(i / 24 * Math.PI * 2) * .45, g));
        this.fx.lineStyle(2, 0x6fe3ff, .9).beginFill(0x6fe3ff, .12).drawPolygon(pts.flatMap(p => [p.x, p.y])).endFill().lineStyle(0);
        const hand = battle.stagePrts?.hand;
        if (hand?.alive) {
          const p1 = this.projection.project(e.x, e.y, g + .6), p2 = this.projection.project(hand.x, hand.y, this.heightAt(Math.round(hand.y), Math.round(hand.x)) + .6);
          this.fx.lineStyle(2, 0x6fe3ff, .6).moveTo(p1.x, p1.y).lineTo(p2.x, p2.y).lineStyle(0);
        }
      }
      for (const s of a.raySegments ?? []) {
        if (battle.time - s.at > .2) continue;
        const h = this.heightAt(Math.round(s.y1), Math.round(s.x1)) + .3;
        const p1 = this.projection.project(s.x1, s.y1, h), p2 = this.projection.project(s.x2, s.y2, h);
        this.fx.lineStyle(Math.max(3, p1.s * s.width * .5), 0xb08cf0, .25).moveTo(p1.x, p1.y).lineTo(p2.x, p2.y)
          .lineStyle(2, 0xe6dcff, .9).moveTo(p1.x, p1.y).lineTo(p2.x, p2.y).lineStyle(0);
      }
    }
    // Blasts: a ring that opens over the area and fades in half a second of battle time.
    this.blasts = (this.blasts ?? []).filter(blast => (blast.age += dt) < BLAST_SECONDS);
    for (const blast of this.blasts) {
      const t = blast.age / BLAST_SECONDS, radius = blast.r * (0.35 + 0.65 * (1 - (1 - t) ** 3));
      const h = this.heightAt(Math.round(blast.y), Math.round(blast.x)) + 0.03;
      const ring = Array.from({ length: 28 }, (_, i) => {
        const angle = i / 28 * Math.PI * 2;
        return this.projection.project(blast.x + Math.cos(angle) * radius, blast.y + Math.sin(angle) * radius, h);
      });
      this.fx.lineStyle(3, blast.color, 1 - t).beginFill(blast.color, 0.24 * (1 - t))
        .drawPolygon(ring.flatMap(p => [p.x, p.y])).endFill().lineStyle(0);
    }
    // Shared controller geometry supplies a lightweight fallback visual; no
    // per-stage copies of the native coil artwork or simulation clocks.
    for (const beam of battle?.electricCoils?.beams ?? []) {
      if (beam.remaining <= 0 || !beam.target.alive) continue;
      const a = this.projection.project(beam.source.x, beam.source.y, this.heightAt(beam.source.tileR, beam.source.tileC) + .45);
      const z = this.projection.project(beam.target.x, beam.target.y, this.heightAt(beam.target.tileR, beam.target.tileC) + .45);
      this.fx.lineStyle(7, 0x65dce8, .25).moveTo(a.x, a.y).lineTo(z.x, z.y)
        .lineStyle(2, 0xc2faff, .95).moveTo(a.x, a.y).lineTo(z.x, z.y).lineStyle(0);
    }
    // Source-timed projectile markers use the authoritative combat position and
    // remain visible through the actual dwell window, including after retreat.
    for (const projectile of (battle?.projectiles.list ?? []).filter(p => p.data?.enemyTileTrigger)) {
      const {row,col,armed}=projectile.data.enemyTileTrigger;
      const point=this.projection.project(col,row,this.heightAt(row,col)+.03),radius=point.s*.22;
      this.floor.lineStyle(2,armed?0xff735e:0xdfbd77,.9).beginFill(0x4b201d,.35)
        .drawEllipse(point.x,point.y,radius,radius*.5).endFill().lineStyle(0);
    }
    for (const projectile of [
      ...(battle?.projectiles.list ?? []).filter(p => p.data?.stageCart != null),
      ...(battle?.regularVisualProjectiles ?? []),
      ...(battle?.civilightParticles ?? []),
      ...(battle?.reedFireballs ?? []),
    ]) {
      // A Self-Driving Cart (arkpedia-stage-carts.js) has no model here: a marker on the ground, the players' colour.
      if (projectile.data?.stageCart != null) {
        const at = this.projection.project(projectile.x, projectile.y, this.heightAt(Math.round(projectile.y), Math.round(projectile.x)) + .05), r = at.s * .2;
        this.fx.lineStyle(2, 0xe8f6ff, .95).beginFill(0x4aa3d8, .9).drawEllipse(at.x, at.y, r, r * .55).endFill().lineStyle(0);
        continue;
      }
      const point = this.projection.project(projectile.x, projectile.y,
        this.heightAt(Math.round(projectile.y), Math.round(projectile.x)) + 0.5);
      this.fx.beginFill(projectile.color ?? 0xfbd29a, 0.85).drawCircle(point.x, point.y, 3).endFill();
    }
    for(const pass of nativePasses)if(pass.updateAfterActors===true)pass.update(battle);
    if (this.syncDevices(battle)) this.boardDirty = true;
    this.battleEffects.update(battle, dt, events, realDt);
    this.stageEffects?.update(dt, realDt);
    if (battle) this.standing = false;
    this.skillParticles?.render(battle?.time ?? 0, this.projection, this.heightAt);
    // The underlying map and camera are static. Gate animation uses the battle
    // clock; unit animation, selection and placement live on the Pixi canvas.
    const gateStep = this.gates?.step(battle?.time ?? 0) ?? 0;
    // Only a pass with something to show costs a new picture of the board; one more takes away what it showed.
    const showing = nativePasses.filter(pass => pass.instanceCount !== 0 || pass.pendingCount > 0);
    if (this.boardDirty || gateStep !== this.lastGateStep || showing.length) {
      this.gates?.update(gateStep);
      if (this.boardDirty || showing.length || !this.gates) {
        this.three.render(this.scene, this.camera);
        if (this.gates && !showing.length) this.board.take();
      } else this.board.put();
      // The gates are map information: they are drawn over the buildings too, but under a cage or a beam.
      if (this.gates) { this.three.autoClear = false; this.three.render(this.gateScene, this.camera); this.three.autoClear = true; }
      for (const pass of showing) pass.render(this.three, this.camera);
      this.lastGateStep = gateStep;
      // Draw the bare map once more when a native effect has ended.
      this.boardDirty = showing.length > 0;
    }
    this.pixi.renderer.render(this.pixi.stage);
  }
  destroy() {
    this.destroyed = true;
    this.gates?.group.removeFromParent();
    this.gates?.dispose();
    this.board?.dispose();
    this.art?.dispose();
    this.art?.group.removeFromParent();
    this.artStatus.remove();
    this.observer.disconnect();
    this.clear();
    this.battleEffects.destroy();
    this.stageEffects?.destroy();
    this.deviceModels.destroy();
    for (const pass of this.nativeEffectPasses()) pass.dispose();
    this.skillParticles?.dispose();
    for (const v of this.preloaded.values()) models.spine.release(v.entry);
    this.preloaded.clear();
    // three.js shares one lookup table among all renderers, and that table remembers every renderer that used it: without this
    // the whole closed battle stays in memory. The next renderer uploads the table again.
    const shared = new Set();
    this.scene.traverse((o) => {
      for (const material of [o.material ?? []].flat()) { shared.add(this.three.properties.get(material).uniforms?.dfgLUT?.value); material.dispose(); }
      o.geometry?.dispose();
    });
    for (const table of shared) table?.dispose();
    this.three.domElement.removeEventListener("webglcontextrestored", this.invalidateBoard);
    this.three.dispose();
    this.pixi.destroy(true, {
      children: true,
      texture: false,
      baseTexture: false,
    });
  }
}
