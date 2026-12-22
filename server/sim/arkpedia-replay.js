// SPDX-License-Identifier: GPL-3.0-or-later
// A run of a stage, recorded as the player's commands. The simulation is the same for the same squad, seed and commands,
// so a run needs nothing else: playing it again, skipping ahead and going back all build a fresh battle and give it the
// commands at the ticks they were given at. No battle state is ever copied.
//
// A log entry is [tick, during, command]. `tick` is the battle's tick count when the command ran. `during` is 1 for one
// that ran inside that tick, at its player-operations point, and 0 for one that ran after it, between two ticks.
import { deployRegularSummon, retreatRegularSummon, selectedRegularSummon } from './content/arkpedia-summon-deck.js';

/** What a device's button calls, by the kind of device; every other kind is a manual device. */
const DEVICE_ACTIONS = {
  'flow-generator': (b, id) => b.stageFlowGenerators.retreat(id), loader: (b, id) => b.stageBombLoaders.activate(id),
  'core-amplifier': (b, id) => b.stageRevenant.activate(id), 'weakening-node': (b, id) => b.stageWeakeningNodes.activate(id),
  'hidden-tunnel': (b, id) => b.stageMainline16.activate(id), firewall: (b, id) => b.stageMainline17.activate(id),
  'sword-bearer': (b, id) => b.stageSwordBearer.activate(id), 'cart-launchpoint': (b, id) => b.stageCarts.activate(id),
};
const copyDeck = (battle, id) => {
  const state = selectedRegularSummon(battle, id);
  if (!state?.unit || !state.deck?.copyFrom) throw Error('Nothing can copy an operator here.');
  return state;
};
const COMMANDS = {
  deploy: (b, { id, row, col, dir }) => b.deployOperator(id, row, col, dir),
  summon: (b, { id, row, col, dir }) => deployRegularSummon(b, id, row, col, dir),
  supply: (b, { id, row, col, dir }) => b.deployToken(id, row, col, dir),
  retreat: (b, { id }) => (b.retreatOperator(id), true),
  retreatSummon: (b, { id }) => (retreatRegularSummon(b, id), true),
  retreatSupply: (b, { id }) => (b.retreatStageToken(id), true),
  skill: (b, { id }) => b.activateOperator(id),
  secondary: (b, { id }) => b.secondaryActionOperator(id),
  device: (b, { id, kind }) => (DEVICE_ACTIONS[kind] ?? ((battle, key) => battle.manualStageDevices.activate(key)))(b, id) !== false,
  // Muelsyse's Flowing Shape: choosing an operator to copy opens the skill, and closing the choice ends it.
  copyOpen: (b, { id }) => { const { deck, unit } = copyDeck(b, id); return deck.beginCopy(unit); },
  copy: (b, { id, donor, dir }) => { const { deck, unit } = copyDeck(b, id); return deck.copyFrom(unit, donor, dir); },
  copyCancel: (b, { id }) => (copyDeck(b, id).unit.skill.end('copy-cancel'), true),
};
/** Gives the battle one command. Returns whether it was accepted; throws the battle's own reason when it is refused. */
export function execute(battle, command) {
  const run = Object.hasOwn(COMMANDS, command?.do) ? COMMANDS[command.do] : null;
  if (!run) throw Error(`Unknown command: ${command?.do}`);
  return !!run(battle, command);
}

/** One battle and its log, and what is left of the recorded run it is following, if any. */
export class BattleRun {
  /** `make(seed)` builds the battle; `follow` is a recorded run (`{ log, end }`) to play again. */
  constructor(make, { seed, follow = null }) {
    this.seed = seed; this.battle = make(seed); this.log = [];
    this.follow = follow; this.at = 0; this.broken = null;
  }
  get following() { return !!this.follow; }
  get tick() { return this.battle.tickCount; }
  /** The recorded run ends where the player stopped it. */
  get end() { return this.follow?.end ?? this.tick; }
  give(command, during = false) {
    const tick = this.tick, accepted = execute(this.battle, command);
    if (accepted) this.log.push([tick, during ? 1 : 0, command]);
    return accepted;
  }
  /** Runs one tick, giving the recorded commands that belong to it. */
  step() {
    this.catchUp();
    const { battle } = this, next = this.tick + 1;
    if (this.follow) for (let i = this.at; i < this.follow.log.length && this.follow.log[i][0] === next && this.follow.log[i][1]; i++) {
      this.at = i + 1;
      battle.queuePlayerOperation(() => this.repeat(this.follow?.log[i][2], true));
    }
    battle.step();
    this.catchUp();
  }
  /** Commands given between ticks take effect as soon as the clock reaches them, so a paused replay shows them. */
  catchUp() {
    while (this.follow) {
      const entry = this.follow.log[this.at];
      if (!entry || entry[1] || entry[0] > this.tick) break;
      this.at++;
      this.repeat(entry[2], false);
    }
    if (this.follow && this.at >= this.follow.log.length && this.tick >= this.end) this.takeOver();
  }
  repeat(command, during) {
    if (!command || !this.follow) return;
    let reason = 'It was not accepted.';
    try { if (this.give(command, during)) return; } catch (error) { reason = error.message; }
    // The simulator changed since the run was recorded: what follows would no longer be the player's run.
    this.broken = { tick: this.tick, command, reason };
    this.takeOver();
  }
  /** The player continues from here: what was recorded for later is dropped, what has happened stays in the log. */
  takeOver() { this.follow = null; }
  /** The run so far, to be followed later. */
  record() { return { seed: this.seed, log: this.log.map(entry => [...entry]), end: this.tick }; }
}
