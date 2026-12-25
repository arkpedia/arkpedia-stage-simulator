// SPDX-License-Identifier: GPL-3.0-or-later
// Minimal battlefield marker for records whose chibi skeleton is absent from the SD snapshot.
// Keeps the simulation playable while the original artwork streams in (or stays unavailable).
// The marker carries the record's name, so a device or an enemy without artwork is still told apart:
// a standing figure is a unit, a diamond is a stage device. A device with a solid shape on the board (device-models.js) keeps
// only its name and its charge.
const P = globalThis.PIXI;

const DEVICE_ID = /^(device:)?trap_/;
const COLORS = { neutral: [0xd1c58c, 0x655d3c], enemy: [0xd16a6a, 0x6e2d2d], ally: [0x63c7ef, 0x235c73] };
/** A cloaked figure, feet at (0, 0), as [control x, control y, x, y] curves up its left side; the right side mirrors them. */
const CLOAK = [[-104, 4, -98, -34], [-88, -150, -62, -196], [-50, -222, -26, -228]];

export class FallbackActor {
  /** `tone` overrides the side colour (a tile-bound device is coloured by what it does); `modelled`: its body is on the board; `name` replaces the record's; `waiting`: its own body is still on its way, so it goes unnamed. */
  constructor(unit, { tone = null, modelled = false, name = null, waiting = false } = {}) {
    this.modelled = modelled;
    this.spine = new P.Container();
    this.spine.sortableChildren = true;
    this.body = new P.Graphics();
    this.ring = new P.Graphics();
    this.device = DEVICE_ID.test(String(unit.defId ?? ''));
    this.tone = tone;
    this.label = new P.Text(String(name ?? unit.name ?? unit.def?.name ?? '').replace('((dummy text))', ''), { // the client's name for what it leaves unnamed
      fontFamily: 'system-ui, sans-serif', fontSize: modelled || !this.device ? 76 : 104, fontWeight: '600', fill: 0xf2f6f6, align: 'center',
      stroke: 0x10181c, strokeThickness: 22, lineJoin: 'round', wordWrap: true, wordWrapWidth: 900, lineHeight: 112,
    });
    this.label.anchor.set(.5, 0);
    this.label.position.set(0, modelled ? 110 : this.device ? 205 : 125);
    if (modelled) this.label.alpha = .8;
    this.waiting = waiting; this.label.visible = !waiting && !!this.label.text;
    this.baseLabel = this.label.text; this.baseTone = tone;
    this.markerLabeled = false; this.chargeTone = null;
    this.spine.addChild(this.body, this.ring, this.label);
    this.setSide(unit.side);
    this.gaugeHeight = modelled ? 300 : this.device ? 38 : 330; // over a solid shape or a figure, across a flat marker
    this.mode = 'idle';
  }
  setSide(side) {
    if (this.side === side) return;
    this.side = side;
    const body = this.body;
    const [light, shade] = COLORS[side] ?? COLORS.ally;
    const color = this.tone ?? light, dark = this.tone ? 0x1d282d : shade;
    body.clear();
    if (this.modelled) return;
    if (this.device) {
      // A device is a diamond, smaller than a unit so it does not hide the tile it stands on.
      const diamond = r => [0, -r, r, 0, 0, r, -r, 0];
      body.beginFill(dark, 0.95).lineStyle(20, color, 1).drawPolygon(diamond(170)).endFill();
      body.lineStyle(0).beginFill(color, 0.9).drawPolygon(diamond(88)).endFill();
      return;
    }
    // The bar at its feet tells whose it is; the figure itself has no colour unless a kit supplies a marker tone.
    body.beginFill(0x000000, 0.35).drawEllipse(0, 0, 120, 38).endFill();
    body.beginFill(0x27333a, 0.96).lineStyle({ width: this.tone != null ? 14 : 9, color: this.tone ?? 0xb9c8ce, alpha: this.tone != null ? 1 : .9, join: 'round' }).moveTo(-98, 0);
    for (const [cx, cy, x, y] of CLOAK) body.quadraticCurveTo(cx, cy, x, y);
    body.lineTo(26, -228);
    for (let i = CLOAK.length - 1; i >= 0; i--) { const [cx, cy] = CLOAK[i], [x, y] = i ? CLOAK[i - 1].slice(2) : [-98, 0]; body.quadraticCurveTo(-cx, cy, -x, y); }
    body.closePath().endFill();
    body.beginFill(0x27333a, 1).drawCircle(0, -266, 48).endFill();
  }
  /** Its body will not come: its name tells what it is. */
  nameIt() { this.waiting = false; this.label.visible = !!this.label.text; }
  /** How full a charging device is, 0 to 1; null hides the ring. */
  setCharge(charge) {
    if (charge === this.charge && this.tone === this.chargeTone) return;
    this.charge = charge; this.chargeTone = this.tone;
    this.ring.clear();
    if (charge == null) return;
    const start = -Math.PI / 2;
    this.ring.lineStyle(26, 0x10181c, 0.7).arc(0, 0, 228, 0, Math.PI * 2);
    if (charge > 0) this.ring.lineStyle(26, this.tone ?? 0xffd27a, 1).moveTo(0, -228).arc(0, 0, 228, start, start + Math.PI * 2 * charge);
  }
  /** A kit's presentation of the unit (`u.mem.markerState`): another name, tone and ring fill; null restores it. */
  setMarkerState(state) {
    const label = state?.label ?? this.baseLabel, tone = state?.tone ?? this.baseTone, charge = state?.charge ?? null;
    this.markerLabeled = state?.label != null;
    if (label !== this.label.text) this.label.text = label;
    this.label.visible = (this.markerLabeled || !this.waiting) && !!label;
    if (tone !== this.tone) { this.tone = tone; const side = this.side; this.side = null; this.setSide(side); }
    this.setCharge(charge);
  }
  deploy() {}
  attack() {} // a marker has no attack clip; the renderer calls this for every attack event
  update() {
    // The renderer mirrors a unit that faces left; its name must still read left to right.
    this.label.scale.x = this.spine.scale.x < 0 ? -1 : 1;
  }
  die() {}
  setBase() {}
  setSkill() {}
  setRegularSkin() {}
  setRegularVisual() {}
  destroy() { this.spine.destroy({ children: true }); }
}

/** Devices of one name have one shape, and figures are all alike: naming the first of them is enough.
 *  A kit-supplied marker label (such as each captured Star Ring) names an individual active state and stays visible. */
export function syncFallbackLabels(actors) {
  const named = new Set();
  for (const actor of actors) {
    if (!(actor instanceof FallbackActor) || actor.waiting || actor.markerLabeled || actor.device && !actor.modelled) continue;
    actor.label.visible = !named.has(actor.label.text);
    named.add(actor.label.text);
  }
}
