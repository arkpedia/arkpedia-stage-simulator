// SPDX-License-Identifier: GPL-3.0-or-later
// The way to a battle in three steps: episode, operation, squad. This module draws the step bar and the first two
// steps and switches between them; app.js draws the squad step and owns the battle.
//
// The step is in the address (#episodes, #ep-7, #training, #all, #squad), so Back and Forward walk the steps. Only
// opening another stage loads the page again: a stage's data is installed once per page.
import data from '../../data/arkpedia-episodes.json' with { type: 'json' };
import { assetUrl } from '../../shared/arkpedia/asset-delivery.js';
import { briefingMap, escapeHtml as escape } from './mission-picker.js';

/** Every reader-facing string of the stage selection, kept together. */
export const STAGE_TEXT = {
  steps: 'Steps',
  episode: 'Episode', operation: 'Operation', squad: 'Squad',
  chooseEpisode: 'Choose an episode',
  results: 'Search results',
  search: 'Search all stages', searchPlaceholder: 'Stage code or name',
  training: 'Training', trainingShort: 'TR', all: 'All stages', allShort: 'ALL',
  otherStages: 'Operation',
  episodeLabel: number => `EP ${String(number).padStart(2, '0')}`,
  stages: count => `${count} ${count === 1 ? 'stage' : 'stages'}`,
  previous: name => `Previous: ${name}`, next: name => `Next: ${name}`,
  toOperations: 'Operations', toSquad: 'Choose squad',
  mode: 'Difficulty', photo: 'Field', map: 'Routes', view: 'Stage picture',
  blocked: 'Not available yet', testOnly: 'Test only',
  none: 'No matching stages.', more: 'Show more stages',
  dp: 'Starting DP', life: 'Life', enemies: 'Enemy types', limit: 'Deploy limit',
  loadFailed: 'Stage details could not be loaded.',
};

const image = path => assetUrl(data.images.repository, data.images.commit, path.split('/').map(encodeURIComponent).join('/'));
const episodeOf = new Map(data.episodes.map(e => [String(e.number), e]));
const PAGE = 48;

export const branches = data.branches;
export const branchIcon = id => data.branches[id]?.icon ? image(data.branches[id].icon) : null;
/** The stage's picture, or null; a harder mode shows its stage's. */
export function stagePicture(directory, stage) {
  const file = data.previews[stage.id] ?? data.previews[directory.modes(stage)[0].stage.id];
  return file ? image('stages-images/' + file) : null;
}
export function groupName(group) {
  if (group === 'training') return STAGE_TEXT.training;
  if (group === 'all') return STAGE_TEXT.otherStages;
  return [STAGE_TEXT.episodeLabel(group), episodeOf.get(group)?.name].filter(Boolean).join(' · ');
}

/** The step an address names: `{ step, group? }`, or null when it names none. */
export function parseStep(hash) {
  if (hash === '#episodes') return { step: 'episode' };
  if (hash === '#squad') return { step: 'squad' };
  const group = /^#(?:ep-(\d+)|(training|all))$/.exec(hash);
  return group ? { step: 'operation', group: group[1] ?? group[2] } : null;
}
export const groupHash = group => /^\d+$/.test(group) ? '#ep-' + group : '#' + group;

/** One card per stage: a search that only finds a harder mode opens the card on that mode. */
export function operationCards(directory, matches) {
  const cards = new Map();
  for (const stage of matches) {
    const modes = directory.modes(stage), base = modes[0].stage, rank = modes.findIndex(m => m.stage === stage);
    const card = cards.get(base.id);
    if (!card) cards.set(base.id, { base, pick: stage, rank, modes });
    else if (rank < card.rank) Object.assign(card, { pick: stage, rank });
  }
  return [...cards.values()];
}

function tile({ group, number, name, art, wide, count, current }) {
  return `<a class="ep-tile" href="${groupHash(group)}" data-group="${escape(group)}"${current ? ' aria-current="true"' : ''}>
    <span class="ep-art${group === 'training' || !art ? ' plain' : ''}${wide ? ' wide' : ''}">${art ? `<img src="${escape(art)}" alt="" decoding="async">` : ''}</span>
    <span class="ep-band"><b>${escape(number)}</b><span class="ep-name">${escape(name)}</span><small>${escape(STAGE_TEXT.stages(count))}</small></span></a>`;
}

function episodesHtml(directory, activeGroup, everything) {
  const count = group => directory.list(group, '').length;
  const training = directory.training.length ? tile({ group: 'training', number: STAGE_TEXT.trainingShort, name: STAGE_TEXT.training,
    art: stagePicture(directory, directory.training[0]), count: directory.training.length, current: activeGroup === 'training' }) : '';
  const known = data.acts.map(act => ({ act, list: directory.chapters.filter(n => episodeOf.get(String(n))?.act === act.index) }));
  const rows = known.filter(row => row.list.length).map(({ act, list }, i, all) => `<section class="act act-${act.index}" aria-label="${escape(act.name)}">
    <h3 class="act-plate"><img src="${escape(image(act.mark))}" alt="" width="86" height="33"><span>${escape(act.name)}</span></h3>
    <div class="act-row">${i ? '' : training}${list.map(n => { const e = episodeOf.get(String(n));
      return tile({ group: String(n), number: String(n).padStart(2, '0'), name: e.name, art: e.art && image(e.art), wide: e.art?.startsWith('event-poster/'), count: count(String(n)), current: activeGroup === String(n) }); }).join('')}${
      i === all.length - 1 && everything ? tile({ group: 'all', number: STAGE_TEXT.allShort, name: STAGE_TEXT.all, count: directory.published.length, current: activeGroup === 'all' }) : ''}</div></section>`);
  return rows.join('');
}

function cardHtml({ base, pick, modes }, { directory, href, current }) {
  const art = stagePicture(directory, base), blocked = modes.every(m => m.stage.availability === 'blocked');
  const inside = `<span class="op-art">${art ? `<img src="${escape(art)}" alt="" loading="lazy" decoding="async">` : `<b aria-hidden="true">${escape(base.code)}</b>`}</span>
    <span class="op-line"><b>${escape(base.code)}</b><span class="op-name">${escape(base.name)}</span></span>
    <span class="op-modes" aria-hidden="true">${modes.map(() => '<i></i>').join('')}</span>`;
  return blocked ? `<div class="op-card blocked" title="${STAGE_TEXT.blocked}">${inside}<span class="sr-only">${STAGE_TEXT.blocked}</span></div>`
    : `<a class="op-card" href="${escape(href(pick))}" data-stage="${escape(pick.id)}" data-base="${escape(base.id)}"${current ? ' aria-current="page"' : ''}>${inside}</a>`;
}

export function stepBarHtml() {
  const step = (id, number) => `<li><a class="flow-step" data-step="${id}"><span class="flow-no" aria-hidden="true">${number}</span><span class="flow-text"><small>${STAGE_TEXT[id]}</small><strong></strong></span></a></li>`;
  return `<nav class="flow-rail" aria-label="${STAGE_TEXT.steps}"><ol>${step('episode', 1)}${step('operation', 2)}${step('squad', 3)}</ol>
    <div class="flow-action"><a class="flow-next" id="flow-next"><span></span> <span aria-hidden="true">→</span></a><button class="primary" id="start" hidden>Enter battle <span aria-hidden="true">→</span></button></div></nav>`;
}

export function stageSelectHtml() {
  return `<section class="stage-select" aria-label="Stage selection"><div class="select-bar">
      <a class="group-move" id="group-previous" hidden><span aria-hidden="true">‹</span></a><h2 id="select-title" tabindex="-1"></h2><a class="group-move" id="group-next" hidden><span aria-hidden="true">›</span></a>
      <span id="mission-count"></span>
      <label class="stage-search"><span class="sr-only">${STAGE_TEXT.search}</span><input id="stage-search" type="search" placeholder="${STAGE_TEXT.searchPlaceholder}" autocomplete="off" aria-controls="missions"></label></div>
    <div class="step-episode"></div>
    <div class="step-operation" hidden><div class="op-panel"><div id="missions" class="op-grid"></div><button id="more-missions" type="button" hidden>${STAGE_TEXT.more}</button></div><aside class="op-detail" id="op-detail" aria-live="polite"></aside></div></section>`;
}

/**
 * Runs the steps inside `host` (already holding stepBarHtml, stageSelectHtml and the squad step). `state` outlives the
 * page being drawn again after a battle. `loadStage(entry)` resolves to a stage's data for the detail panel.
 */
export function stageFlow(host, { directory, active, href, state, loadStage, everything, memberCount, onStep = () => {} }) {
  const $ = selector => host.querySelector(selector);
  const layout = $('.mission-layout'), select = $('.stage-select'), episodes = $('.step-episode'), operations = $('.step-operation');
  const list = $('#missions'), detail = $('#op-detail'), search = $('#stage-search');
  const activeGroup = directory.group(active), groups = ['training', ...directory.chapters.map(String), ...(everything ? ['all'] : [])]
    .filter(group => directory.list(group, '').length);
  state.group ??= activeGroup; state.pick ??= active; state.view ??= 'photo';
  let limit = PAGE, revision = 0;
  episodes.innerHTML = episodesHtml(directory, activeGroup, everything);

  const searching = () => !!search.value.trim();
  const cards = () => operationCards(directory, directory.list(state.group, search.value));
  const baseOf = stage => directory.modes(stage)[0].stage;
  const squadHref = stage => stage === active ? '#squad' : href(stage) + '#squad';

  function drawList() {
    const all = cards(), picked = baseOf(state.pick).id;
    // The chosen operation stays on the first page, whatever its place.
    const at = all.findIndex(card => card.base.id === picked);
    if (at >= limit) limit = Math.ceil((at + 1) / PAGE) * PAGE;
    list.innerHTML = all.slice(0, limit).map(card => cardHtml(card.base.id === picked ? { ...card, pick: state.pick } : card,
      { directory, href, current: card.base.id === picked })).join('') || `<p class="mission-empty">${STAGE_TEXT.none}</p>`;
    $('#more-missions').hidden = all.length <= limit;
    $('#mission-count').textContent = STAGE_TEXT.stages(all.length);
    // Without a match there is no stage to read about or to go on with.
    detail.hidden = !all.length;
    return all;
  }

  /** Marks the chosen card in place, so choosing one never moves the list or the focus. */
  function markPick() {
    const base = baseOf(state.pick).id;
    for (const card of list.querySelectorAll('a.op-card')) {
      const on = card.dataset.base === base;
      if (on) { card.setAttribute('aria-current', 'page'); card.href = href(state.pick); card.dataset.stage = state.pick.id; }
      else card.removeAttribute('aria-current');
    }
  }

  async function drawDetail() {
    const mine = ++revision, stage = state.pick, picture = stagePicture(directory, stage), modes = directory.modes(stage);
    // Redrawing for another difficulty must not drop keyboard focus from the control that asked for it.
    const held = detail.contains(document.activeElement) ? document.activeElement.dataset : null;
    detail.innerHTML = `<div class="op-visual${state.view === 'map' || !picture ? ' map' : ''}">
        ${picture ? `<img class="op-photo" src="${escape(picture)}" alt="" decoding="async">` : ''}<div class="op-map"></div>
        ${picture ? `<div class="op-views" role="group" aria-label="${STAGE_TEXT.view}">${['photo', 'map'].map(view =>
          `<button type="button" data-view="${view}" aria-pressed="${state.view === view}">${STAGE_TEXT[view]}</button>`).join('')}</div>` : ''}</div>
      <div class="op-title"><b>${escape(stage.code)}</b><h3>${escape(stage.name)}</h3></div>
      ${modes.length > 1 ? `<div class="stage-modes" role="group" aria-label="${STAGE_TEXT.mode}">${modes.map(m => m.stage.availability === 'blocked'
        ? `<span class="stage-mode unavailable" title="${STAGE_TEXT.blocked}">${escape(m.label)}</span>`
        : `<button type="button" class="stage-mode" data-mode="${escape(m.stage.id)}" aria-pressed="${m.stage === stage}">${escape(m.label)}</button>`).join('')}</div>` : ''}
      <dl class="op-facts">${['dp', 'life', 'limit', 'enemies'].map(key => `<div><dt>${STAGE_TEXT[key]}</dt><dd data-fact="${key}">–</dd></div>`).join('')}</dl>
      <p class="op-description"></p>`;
    if (held?.mode) detail.querySelector(`[data-mode="${CSS.escape(held.mode)}"]`)?.focus({ preventScroll: true });
    try {
      const loaded = await loadStage(stage);
      if (mine !== revision || !loaded) return;
      detail.querySelector('.op-map').innerHTML = briefingMap(loaded);
      detail.querySelector('.op-description').textContent = loaded.description ?? '';
      const facts = { dp: loaded.battle.initial_dp, life: loaded.battle.max_life, limit: loaded.battle.unit_limit, enemies: Object.keys(loaded.enemies ?? {}).length };
      for (const [key, value] of Object.entries(facts)) if (value != null) detail.querySelector(`[data-fact="${key}"]`).textContent = value;
    } catch { if (mine === revision) detail.querySelector('.op-description').textContent = STAGE_TEXT.loadFailed; }
  }

  function pick(stage) {
    if (stage === state.pick) return;
    state.pick = stage; markPick(); drawBar(); void drawDetail();
  }

  function drawBar() {
    const stage = state.pick, values = { episode: groupName(directory.group(stage)), operation: `${stage.code} ${stage.name}`, squad: memberCount() };
    const links = { episode: '#episodes', operation: groupHash(state.group), squad: squadHref(stage) };
    for (const link of host.querySelectorAll('.flow-step')) {
      const step = link.dataset.step;
      link.href = links[step]; link.querySelector('strong').textContent = values[step];
      if (step === state.step) link.setAttribute('aria-current', 'step'); else link.removeAttribute('aria-current');
    }
    const next = $('#flow-next'), squad = state.step === 'squad';
    next.hidden = squad || detail.hidden && state.step === 'operation'; $('#start').hidden = !squad;
    next.href = state.step === 'episode' ? groupHash(state.group) : squadHref(stage);
    next.firstElementChild.textContent = state.step === 'episode' ? STAGE_TEXT.toOperations : STAGE_TEXT.toSquad;
  }

  function drawStep() {
    const operation = state.step === 'operation';
    layout.dataset.step = state.step;
    select.hidden = state.step === 'squad'; $('.step-squad').hidden = state.step !== 'squad';
    episodes.hidden = operation; operations.hidden = !operation;
    $('#select-title').textContent = !operation ? STAGE_TEXT.chooseEpisode : searching() ? STAGE_TEXT.results : groupName(state.group);
    const at = groups.indexOf(state.group);
    for (const [id, group, label] of [['#group-previous', groups[at - 1], STAGE_TEXT.previous], ['#group-next', groups[at + 1], STAGE_TEXT.next]]) {
      const link = $(id);
      link.hidden = !operation || searching(); link.classList.toggle('off', !group);
      if (group) { link.href = groupHash(group); link.setAttribute('aria-label', label(groupName(group))); link.title = groupName(group); }
      else { link.removeAttribute('href'); link.removeAttribute('aria-label'); link.title = ''; }
    }
    if (!operation) $('#mission-count').textContent = '';
    drawBar();
    onStep(state.step, state.step === 'episode' ? STAGE_TEXT.chooseEpisode : groupName(state.group));
  }

  function open({ step, group }) {
    const changed = group && group !== state.group;
    state.step = step;
    if (group) state.group = groups.includes(group) ? group : activeGroup;
    if (step === 'operation') {
      if (changed) limit = PAGE;
      // Another episode starts on its first stage, or on the loaded one when it is there.
      if (!searching() && !cards().some(card => card.modes.some(m => m.stage === state.pick)))
        state.pick = state.group === activeGroup ? active : cards().find(card => card.pick.availability !== 'blocked')?.pick ?? state.pick;
      drawList(); void drawDetail();
    } else if (step === 'squad') state.pick = active;
    drawStep();
  }

  list.onclick = event => {
    const card = event.target.closest('a.op-card');
    if (!card || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    // A second press on the chosen operation goes on to the squad.
    if (card.hasAttribute('aria-current')) location.assign(squadHref(state.pick));
    else pick(directory.published.find(s => s.id === card.dataset.stage));
  };
  detail.onclick = event => {
    const { mode, view } = event.target.closest('button')?.dataset ?? {};
    if (mode) pick(directory.published.find(s => s.id === mode));
    if (view) {
      state.view = view;
      detail.querySelector('.op-visual').classList.toggle('map', view === 'map');
      for (const button of detail.querySelectorAll('[data-view]')) button.setAttribute('aria-pressed', String(button.dataset.view === view));
    }
  };
  // Typing on the episode step shows the matches at once; clearing the box returns to where the search began.
  let before = null;
  search.oninput = () => {
    limit = PAGE;
    if (searching()) { before ??= state.step; state.step = 'operation'; const [first] = drawList(); if (first) { state.pick = first.pick; markPick(); void drawDetail(); } drawStep(); }
    else { const step = before ?? state.step; before = null; open({ step, group: directory.group(state.pick) === 'all' && !everything ? activeGroup : directory.group(state.pick) }); }
  };
  search.onkeydown = event => {
    if (event.key === 'Escape' && search.value) { event.preventDefault(); search.value = ''; search.oninput(); }
    if (event.key === 'Enter' && searching() && cards().length) location.assign(squadHref(state.pick));
  };
  $('#more-missions').onclick = () => { const first = limit; limit += PAGE; drawList(); list.children[first]?.focus(); };
  // Arrow keys walk the tiles and cards the way they are laid out.
  select.addEventListener('keydown', event => {
    const move = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[event.key], from = event.target.closest('.ep-tile, a.op-card');
    if (!move || !from || event.metaKey || event.ctrlKey || event.altKey) return;
    const to = neighbour([...select.querySelectorAll(from.matches('.ep-tile') ? '.ep-tile' : 'a.op-card')], from, move);
    if (to) { event.preventDefault(); to.focus(); }
  });

  const route = fallback => {
    const target = parseStep(location.hash) ?? fallback, from = `${state.step} ${state.group}`;
    if (!target) return;
    if (search.value && location.hash !== '') { search.value = ''; before = null; }
    open(target);
    if (from === `${state.step} ${state.group}`) return;
    // Another step is another page to the reader: it starts at its top, and the keyboard goes along.
    scrollTo(0, 0);
    if (!document.activeElement?.offsetParent) $(state.step === 'squad' ? 'h1' : '#select-title').focus({ preventScroll: true });
  };
  // A link to the address already open fires no hashchange, but a search may have moved the view since.
  layout.addEventListener('click', event => {
    const link = event.target.closest('a.flow-step, a.flow-next, a.ep-tile, a.group-move');
    if (link?.hash && link.href === location.href) { event.preventDefault(); route(state.home); }
  });
  drawList();
  open(state.step ? { step: state.step } : state.home);
  return { route: () => route(state.home), refresh: drawBar, get step() { return state.step; } };
}

/** The element of a wrapping grid one step from `from`: beside it, or nearest in the row above or below. */
export function neighbour(items, from, [dx, dy]) {
  if (dx) return items[items.indexOf(from) + dx] ?? null;
  const box = from.getBoundingClientRect(), middle = box.left + box.width / 2;
  let best = null, bestScore = Infinity;
  for (const item of items) {
    const b = item.getBoundingClientRect(), gap = dy > 0 ? b.top - box.top : box.top - b.top;
    if (!b.width || gap < 2) continue;
    const score = gap * 1000 + Math.abs(b.left + b.width / 2 - middle);
    if (score < bestScore) { best = item; bestScore = score; }
  }
  return best;
}
