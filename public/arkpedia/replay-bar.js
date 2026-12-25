// SPDX-License-Identifier: GPL-3.0-or-later
// The replay's controls: a timeline of the run with the player's commands on it. It only asks the page to move; the page
// owns the battle.
export const TEXT = {
  open: 'Replay and go back', bar: 'Replay', time: 'Battle time', previous: 'Go back to the previous action', next: 'Skip to the next action',
  play: 'Play from here', close: 'Close the replay', saved: 'Replay last run', earlier: 'Replay earlier run', result: 'Replay',
  unreadable: 'The saved run cannot be read.', changed: 'The simulator has changed since this run was recorded, and it went differently.',
  ended: 'The recorded run ends here. Press Play to continue.', from: at => `You are playing from ${at}.`,
  broken: (at, what, why) => `The replay stopped at ${at}: ${what} is no longer possible (${why}) You are playing from here.`,
  actions: { deploy: name => `Deploy ${name}`, retreat: name => `Retreat ${name}`, skill: name => `${name}: skill`, secondary: name => `${name}: second action`,
    summon: () => 'Place a summon', supply: () => 'Place a device', retreatSummon: () => 'Retreat a summon', retreatSupply: () => 'Retreat a device',
    device: () => 'Use a device', steer: () => 'Steer Planetary Debris', copyOpen: () => 'Open the copy choice', copy: name => `Copy ${name}`, copyCancel: () => 'Close the copy choice' },
};
export const clock = seconds => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`;

/**
 * `names(id)` is an operator's name, `dt` the seconds of a tick. `seek(tick)`, `play()` and `close()` are the page's.
 * Returns `{ element, show(follow), hide(), update(tick, target) }`; `target` is where a skip in progress goes.
 */
export function createReplayBar({ names, dt, seek, play, close }) {
  const element = document.createElement('div');
  element.className = 'replay-bar'; element.hidden = true;
  element.setAttribute('role', 'group'); element.setAttribute('aria-label', TEXT.bar);
  element.innerHTML = `<button class="replay-previous" aria-label="${TEXT.previous}" title="${TEXT.previous}"><span aria-hidden="true">⏮︎</span></button>
    <div class="replay-track"><div class="replay-marks" aria-hidden="true"></div><input type="range" min="0" step="1" aria-label="${TEXT.time}"></div>
    <button class="replay-next" aria-label="${TEXT.next}" title="${TEXT.next}"><span aria-hidden="true">⏭︎</span></button>
    <output class="replay-time"></output><button class="replay-play primary">${TEXT.play}</button>
    <button class="replay-close" aria-label="${TEXT.close}" title="${TEXT.close}"><span aria-hidden="true">×</span></button>`;
  const $ = name => element.querySelector('.replay-' + name), range = element.querySelector('input'), marks = $('marks');
  let run = null, at = 0, held = false;
  const what = ([, , command]) => TEXT.actions[command.do](names(command.donor ?? command.id) ?? 'a summon');
  // Going back to an action means the moment before it, so that it can be done differently.
  const before = entry => Math.max(0, entry[0] - 1), after = entry => entry[0];
  const previous = () => run.log.findLast(entry => before(entry) < at), next = () => run.log.find(entry => after(entry) > at);
  const time = tick => { $('time').textContent = `${clock(tick * dt)} / ${clock(run.end * dt)}`; range.setAttribute('aria-valuetext', clock(tick * dt)); };
  range.oninput = () => { held = true; time(Number(range.value)); };
  range.onchange = () => { held = false; seek(Number(range.value)); };
  $('previous').onclick = () => { const entry = previous(); if (entry) seek(before(entry)); };
  $('next').onclick = () => { const entry = next(); seek(entry ? after(entry) : run.end); };
  $('play').onclick = play; $('close').onclick = close;
  return {
    element, what,
    show(follow) {
      run = follow; element.hidden = false; range.max = String(Math.max(1, run.end));
      marks.innerHTML = '';
      for (const entry of run.log) {
        const mark = document.createElement('i');
        mark.dataset.do = entry[2].do; mark.style.left = `${100 * entry[0] / Math.max(1, run.end)}%`;
        marks.append(mark);
      }
    },
    hide() { run = null; held = false; element.hidden = true; },
    update(tick, target = null) {
      if (!run) return;
      at = tick;
      element.classList.toggle('skipping', target != null);
      if (held) return;
      range.value = String(target ?? tick); time(target ?? tick);
      element.style.setProperty('--played', String(tick / Math.max(1, run.end)));
      const back = previous(), on = next();
      $('previous').disabled = !back; $('next').disabled = tick >= run.end;
      $('previous').title = back ? `${TEXT.previous}: ${what(back)}` : TEXT.previous;
      $('next').title = on ? `${TEXT.next}: ${what(on)}` : TEXT.next;
    },
  };
}
