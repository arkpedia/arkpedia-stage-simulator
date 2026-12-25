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
// A command that changes the battle must report true, or it would be missing from the log: those that refuse by throwing do.
const COMMANDS = {
  deploy: (b, { id, row, col, dir }) => b.deployOperator(id, row, col, dir),
  summon: (b, { id, row, col, dir }) => (deployRegularSummon(b, id, row, col, dir), true),
  supply: (b, { id, row, col, dir }) => (b.deployToken(id, row, col, dir), true),
  retreat: (b, { id }) => (b.retreatOperator(id), true),
  retreatSummon: (b, { id }) => (retreatRegularSummon(b, id), true),
  retreatSupply: (b, { id }) => (b.retreatStageToken(id), true),
  skill: (b, { id }) => b.activateOperator(id),
  secondary: (b, { id }) => b.secondaryActionOperator(id),
  device: (b, { id, kind }) => ((DEVICE_ACTIONS[kind] ?? ((battle, key) => battle.manualStageDevices.activate(key)))(b, id), true),
  steer: (b, { row, col }) => {
    if (!b.stageGravity?.steering) throw Error('This stage has no steering');
    const error = b.stageGravity.steer(row, col);
    if (error) throw Error(error);
    return true;
  },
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

/** One battle and its log, and the recorded run it is following, if any. */
export class BattleRun {
  /** `make(seed)` builds the battle; `follow` is a recorded run (`{ log, end }`) to play again. */
  constructor(make, { seed, follow = null }) {
    this.seed = seed; this.battle = make(seed); this.log = [];
    this.follow = follow; this.at = 0; this.broken = null; this.stepping = false;
  }
  get following() { return !!this.follow; }
  get tick() { return this.battle.tickCount; }
  /** Everything recorded has been played again. The run stays there until the next step or command. */
  get atEnd() { return !!this.follow && this.at >= this.follow.log.length && (this.tick >= this.follow.end || this.battle.finished); }
  /** Gives a command of the player's. One that is accepted during a replay ends it: the player continues from here. */
  give(command) {
    const tick = this.tick, during = this.stepping ? 1 : 0;
    if (!execute(this.battle, command)) return false;
    this.takeOver();
    this.log.push([tick, during, command]);
    return true;
  }
  /** Runs one tick, giving the recorded commands that belong to it. */
  step() {
    this.catchUp();
    if (this.atEnd) this.takeOver();
    const { battle, follow } = this, next = this.tick + 1;
    for (let i = this.at; i < follow?.log.length && follow.log[i][0] === next && follow.log[i][1]; i++)
      battle.queuePlayerOperation(() => { if (this.follow === follow) this.repeat(i); });
    this.stepping = true;
    try { battle.step(); } finally { this.stepping = false; }
    this.catchUp();
  }
  /** Commands given between ticks take effect as soon as the clock reaches them, so a paused replay shows them. */
  catchUp() {
    while (this.follow && this.at < this.follow.log.length && !this.follow.log[this.at][1] && this.follow.log[this.at][0] <= this.tick) this.repeat(this.at);
  }
  repeat(at) {
    const [tick, during, command] = this.follow.log[at];
    this.at = at + 1;
    let reason = 'It was not accepted.';
    try { if (execute(this.battle, command)) { this.log.push([tick, during, command]); return; } } catch (error) { reason = error.message; }
    // The simulator changed since the run was recorded: what follows would no longer be the player's run.
    this.broken = { tick: this.tick, command, reason };
    this.takeOver();
  }
  /** The player continues from here: what was recorded for later is dropped, what has happened stays in the log. */
  takeOver() { this.follow = null; }
  /** Looks back at the run played so far, from where it stands. */
  review() { this.follow ??= this.record(); this.at = this.log.length; return this.follow; }
  /** The run so far, to be followed later. */
  record() { return { seed: this.seed, log: this.log.map(entry => [...entry]), end: this.tick }; }
}

/** A saved run, or null when it is not one: it comes from the reader's own storage and may be from another version. */
export function parseRun(value) {
  const { seed, log, end } = value ?? {};
  if (!Number.isSafeInteger(seed) || !Number.isSafeInteger(end) || end < 0 || !Array.isArray(log)) return null;
  let last = 0;
  for (const entry of log) {
    const [tick, during, command] = Array.isArray(entry) ? entry : [];
    if (!Number.isSafeInteger(tick) || tick < last || tick > end || ![0, 1].includes(during) || !Object.hasOwn(COMMANDS, command?.do)) return null;
    last = tick;
  }
  return { seed, log, end };
}
