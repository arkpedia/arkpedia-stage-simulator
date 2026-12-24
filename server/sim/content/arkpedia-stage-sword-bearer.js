// SPDX-License-Identifier: GPL-3.0-or-later
// 15-2's Theresis and Shadows of the Lord (reviewed in shared/arkpedia/stage-sword-bearer.js; Ascalon's side is
// arkpedia-enemy-ascalon.js).
// - Theresis appears when the level's first action switches her on. Nothing harms her. 22 s after she appears, and
//   every 22 s after, C1_Attack: at its attack event her sword-qi leaves straight right (10 tiles/s for 10 s, radius
//   0.5, through everything). An enemy-side ground unit it reaches dies (her aura: InstantKill before the hit, because
//   she holds trap_mptxs_mark); Ascalon takes the hit instead (her shield and mark decide what it does); an airborne one
//   takes ATK x1 Physical.
// - Her skill (the player's one action): 1 SP per hit Ascalon lands on her, 13 to cast, none while it runs. At the cast
//   the level's branch summon_trap brings out the four Shadows; 7.73 s later (the End clip's attack event inside the
//   10 s channel) her sword-qi leaves again, carrying trap_mptxs_s: Ascalon's shield finishes before the hit.
// - Each Shadow: invincible; 1.5 s after it appears, Hack: a channel of the rune's `duration` (8.5 s) whose End clip's
//   attack event sends the same sword-qi in its facing (ATK x1.5; the same aura kill), at the same moment as
//   Theresis's. It withdraws `live_duration` (10 s) after it appeared.
// Readings [inference]: no normal attack starts while the skill runs, and one due meanwhile starts when it ends; a
// Shadow is on the players' side from its appearance (its first 1.5 s on the enemy side change nothing: it is
// invincible, blocks nothing and does not attack).
import { swordBearerDefinition, stageDeviceSpec } from '../../../shared/arkpedia/device-runtime.js';
import { addPiercingWave } from './arkpedia-piercing-wave.js';
import { finishAscalonShield } from './arkpedia-enemy-ascalon.js';

const THERESIS = 'trap_228_mptxs', LORD_SHADOW = 'trap_761_skzthx', BRANCH = 'summon_trap';
const VECTORS = { RIGHT: [1, 0], LEFT: [-1, 0] };
const TEXT = 'Theresis: 13 hits taken charge her skill. Casting it brings out the Shadows of the Lord; with them she cuts down everything in their rows and breaks Ascalon\'s shield.';

export class StageSwordBearer {
  constructor(b, devices, geometry, stage = null) {
    this.battle = b; this.entries = new Map(); this.pending = new Map(); this.shadows = new Set(); this.theresis = null;
    const mine = devices.filter(d => stageDeviceSpec(d)?.swordBearer);
    if (!mine.length) return;
    const rule = stage?.rules?.swordBearer;
    for (const d of mine) {
      if (d.key === THERESIS) {
        if (!(d.hidden === true && d.scheduledActivation === true && d.alias === THERESIS) || this.pending.has(d.alias)) throw Error('Theresis requires her own activation');
        this.pending.set(d.alias, { d, spec: swordBearerDefinition(THERESIS, { level: 1, skillLevel: 1 }) });
      } else if (d.key === LORD_SHADOW) {
        if (!(d.hidden === true && d.branchActivated === true && typeof d.alias === 'string') || this.pending.has(d.alias)) throw Error('Shadows of the Lord must be hidden branch-activated aliases');
        if (!(rule?.duration > 0 && rule.liveDuration > 0)) throw Error('Shadows of the Lord require their talent rule');
        this.pending.set(d.alias, { d, spec: { ...swordBearerDefinition(LORD_SHADOW, { level: 1, skillLevel: 1 }), duration: rule.duration, liveDuration: rule.liveDuration } });
      } else throw Error(`Unknown sword-bearer device: ${d.key}`);
    }
    if (!b.stageBranches?.hasNext(BRANCH)) throw Error('Theresis requires the summon_trap branch');
    // Her SP: each hit Ascalon (the holder of enemy_mpascl_mark) lands on her, though it is cancelled.
    b.on('beforeTargetModifier', c => {
      const m = this.theresis?.mem.swordBearer;
      if (!m || c.target !== this.theresis || !c.source?.mem?.ascalon) return;
      // Every strike on her shield shows, whether or not it counts (public/arkpedia/client-acts.js).
      this.theresis.mem.shieldStruck = (this.theresis.mem.shieldStruck ?? 0) + 1;
      if (m.casting) return;
      m.sp = Math.min(m.spec.skill.spCost, m.sp + 1); m.hits++;
    });
    b.on('tick', ({ dt }) => this.tick(dt));
  }
  /** ACTIVATE_PREDEFINED on Theresis's key or a Shadow's alias: it appears. False for anything else. */
  reveal(alias) {
    const waiting = this.pending.get(alias);
    if (!waiting) return false;
    this.pending.delete(alias);
    if (waiting.d.key === THERESIS) this.placeTheresis(waiting); else this.placeShadow(waiting);
    return true;
  }
  place(d, spec, name) {
    const b = this.battle, unit = b.spawnDevice(d.key, d.row, d.col, { name, hp: spec.hp, atk: spec.atk, def: spec.def ?? 0, res: spec.res ?? 0,
      blockCnt: spec.block, dir: 'RIGHT', obstacle: false });
    if (!unit) return null;
    unit.def.profession = 'TRAP'; unit.deploymentSlotCost = 0; unit.mem.deviceKey = d.key;
    unit.mem.stageDeviceId = `stage-device:${d.key}:${d.row}:${d.col}`; unit.profile.holdsBattle = false;
    b.addBuff(unit, { key: `stage:${d.key}`, persist: true, flags: { invulnerable: true, noMove: true, noDisplace: true, disarm: true, noHeal: true } });
    unit.markDirty();
    return unit;
  }
  placeTheresis({ d, spec }) {
    const unit = this.place(d, spec, 'Theresis');
    if (!unit) throw Error('Occupied Theresis tile');
    const b = this.battle;
    unit.mem.swordBearer = { spec, sp: spec.skill.initSp, hits: 0, casting: false, casts: 0, attacks: 0, nextAttack: b.time + spec.disarmed, release: null, appeared: b.time };
    this.theresis = unit;
    const entry = { id: unit.mem.stageDeviceId, name: 'Theresis', key: d.key, row: d.row, col: d.col, unit,
      spec: { kind: 'sword-bearer', description: TEXT, range: [[0, 0]], spCost: spec.skill.spCost } };
    Object.defineProperty(entry.spec, 'statusLabel', { enumerable: true, get: () => {
      const m = unit.mem.swordBearer; return m.casting ? 'Skill active' : `${m.sp} / ${spec.skill.spCost} SP`;
    } });
    Object.defineProperty(entry.spec, 'actionLabel', { enumerable: true, value: 'Use skill' });
    this.entries.set(entry.id, entry);
  }
  placeShadow({ d, spec }) {
    const unit = this.place(d, spec, 'Shadow of the Lord');
    // An occupied tile finishes without a body, as for the other activated devices.
    if (!unit) return;
    const b = this.battle, slash = spec.markDelay + spec.duration - spec.end + spec.release;
    if (!(slash > spec.markDelay && slash <= spec.liveDuration + 1e-9)) throw Error('Shadow of the Lord slashes outside its life');
    unit.mem.lordShadow = { spec, slashAt: b.time + slash, leaveAt: b.time + spec.liveDuration, slashed: false, direction: d.direction };
    if (!VECTORS[d.direction]) throw Error(`Unsupported Shadow of the Lord facing: ${d.direction}`);
    this.shadows.add(unit);
  }

  // ----- the skill -----
  error(id) {
    const entry = this.entries.get(id), b = this.battle, m = entry?.unit.mem.swordBearer;
    if (!m || !entry.unit.alive) return 'This device is no longer available.';
    if (b.finished) return 'The battle has ended.';
    if (m.casting) return 'The skill is active.';
    if (m.sp < m.spec.skill.spCost) return 'The skill is charging.';
    return null;
  }
  activate(id) {
    const error = this.error(id); if (error) throw Error(error);
    const b = this.battle, unit = this.entries.get(id).unit, m = unit.mem.swordBearer, s = m.spec.skill;
    m.sp = 0; m.casting = true; m.casts++; m.release = null;
    // Cast start (event 2): MoveNextLevelBranch summon_trap.
    b.stageBranches.advance(BRANCH);
    b.after(s.duration - s.end + s.release, () => { if (unit.alive) this.qi(unit, m.spec.qi, m.spec.qi.direction, s.scale, { skill: true, finish: true }); }, { owner: unit });
    b.after(s.duration, () => { m.casting = false; }, { owner: unit });
    b.fx?.('pulse', { x: unit.x, y: unit.y, id: unit.id, kind: 'swordBearer' });
  }

  // ----- the sword-qi -----
  qi(source, qi, direction, scale, kind) {
    const b = this.battle, v = VECTORS[direction];
    if (!v) throw Error(`Unsupported sword-qi direction: ${direction}`);
    addPiercingWave(b, { source, dx: v[0], dy: v[1], speed: qi.speed, lifetime: qi.lifetime, radius: qi.radius, targetRadius: 0,
      data: { swordQi: kind.finish ? 'skill' : kind.skill ? 'shadow' : 'attack' },
      candidates: () => b.enemies.filter(e => e.alive && e.deployed !== false && !e.hidden && !e.s.flags.untargetable),
      hit: e => this.strike(source, e, scale, kind) });
  }
  strike(source, e, scale, { skill = false, finish = false } = {}) {
    const b = this.battle;
    if (!e.alive) return;
    // Ascalon holds enemy_mpascl_mark: the aura passes her by. trap_mptxs_s first finishes her shield.
    if (e.mem.ascalon) {
      if (finish) finishAscalonShield(b, e);
      if (e.alive) b.dealDamage(source, e, { amount: source.s.atk * scale, type: 'phys', isAttack: !skill, isSkill: skill, applyWay: 'ranged',
        isProjectile: true, attackId: ++b._attackSeq, tags: ['swordBearer:qi'] });
      return;
    }
    // trap_mptxs_aura: an enemy-side ground unit about to be hit by a holder of trap_mptxs_mark dies.
    if (!e.isFlying) { b.kill(e, source); return; }
    b.dealDamage(source, e, { amount: source.s.atk * scale, type: 'phys', isAttack: !skill, isSkill: skill, applyWay: 'ranged',
      isProjectile: true, attackId: ++b._attackSeq, tags: ['swordBearer:qi'] });
  }

  tick() {
    const b = this.battle, t = this.theresis, m = t?.mem.swordBearer;
    if (t?.alive && m && !b.finished) {
      if (m.release != null && b.time + 1e-9 >= m.release) { m.release = null; m.attacks++; this.qi(t, m.spec.qi, m.spec.qi.direction, m.spec.attack.scale, {}); }
      if (!m.casting && m.release == null && b.time + 1e-9 >= m.nextAttack) {
        // C1_Attack: the sword-qi at its attack event; the next one an attack interval after this one starts.
        m.release = b.time + m.spec.attack.release; m.nextAttack = Math.max(m.nextAttack + m.spec.interval, b.time + m.spec.attack.duration);
      }
    }
    for (const u of [...this.shadows]) {
      const s = u.mem.lordShadow;
      if (!u.alive || !u.deployed) { this.shadows.delete(u); continue; }
      if (!s.slashed && b.time + 1e-9 >= s.slashAt) { s.slashed = true; this.qi(u, s.spec.qi, s.direction, s.spec.scale, { skill: true }); }
      // trap_skzthx_life: it withdraws (no defeat).
      if (b.time + 1e-9 >= s.leaveAt) { this.shadows.delete(u); b._remove(u, 'lord-shadow-withdrawn', null, true); }
    }
  }
}
