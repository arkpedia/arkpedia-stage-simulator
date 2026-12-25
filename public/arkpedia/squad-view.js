// SPDX-License-Identifier: GPL-3.0-or-later
// Markup and wording of the squad board and the operator picker on the
// briefing screen. app.js owns the state and the events.
import { escapeHtml as escape } from './mission-picker.js';

/** Every reader-facing string of the squad screen, kept together. */
export const TEXT = {
  squad: 'Your squad',
  stageSquad: 'Stage squad',
  fixedEmpty: 'This stage provides its forces on the field.',
  edit: 'Edit squad',
  done: 'Done',
  clear: 'Clear',
  count: (members, slots) => `${members} / ${slots}`,
  withSupport: '+ support',
  emptySlot: 'Add an operator',
  lockedSlot: 'Not available on this stage',
  supportLabel: 'Support',
  supportEmpty: 'Add support',
  supportHint: 'Fully trained',
  supportLocked: 'No room for a support unit',
  editOperator: name => `Edit ${name}`,
  removeOperator: name => `Remove ${name}`,
  removeSupport: name => `Remove support ${name}`,
  search: 'Find an operator',
  searchPlaceholder: 'Name, class or 6★',
  searchKeys: 'Enter adds the first match',
  classFilter: 'Filter by class',
  rarityFilter: 'Filter by rarity',
  allClasses: 'All',
  branchFilter: 'Filter by branch',
  positionFilter: 'Filter by position',
  positions: { MELEE: 'Melee', RANGED: 'Ranged' },
  sort: 'Sort',
  sorts: { rarity: 'Rarity', level: 'Level', name: 'Name' },
  shown: count => `<b>${count}</b> <span>${count === 1 ? 'operator' : 'operators'}</span>`,
  inSquadOnly: 'In squad',
  ownedOnly: 'Owned',
  notOwned: 'Not owned',
  noMatches: 'No operators match these filters.',
  noOwned: count => `None you own. ${count} more ${count === 1 ? 'matches' : 'match'}.`,
  showUnowned: 'Show them',
  resetFilters: 'Show all operators',
  inSquad: 'In squad',
  isSupport: 'Support',
  notSelected: 'Not selected',
  quickAdd: name => `Add ${name} to the squad`,
  quickRemove: name => `Remove ${name} from the squad`,
  quickSupport: name => `Use ${name} as support`,
  pickingSupport: 'Choose your support unit. It joins fully trained and does not use a squad slot.',
  cancel: 'Cancel',
  add: 'Add to squad',
  remove: 'Remove from squad',
  moveToSquad: 'Move to squad',
  asSupport: 'Use as support',
  removeSupportButton: 'Remove support',
  supportBuild: 'The support unit always fights at its highest promotion, level, skill rank, potential and trust.',
  supportSelect: 'Support · optional',
  noSupport: 'No support',
  supportSkill: 'Support skill',
  skill: 'Skill',
  skillLocked: (label, elite, level) => `${label} unlocks at Elite ${elite}${level > 1 ? ' level ' + level : ''}`,
  full: slots => `The squad is full (${slots} operators). Remove one to add another.`,
  stageFull: limit => `This stage allows at most ${limit} operators, including support.`,
  noSupportSlot: limit => `This stage allows ${limit} operators in total. Remove one to make room for a support unit.`,
  sameOperator: (name, other) => `${name} is another form of ${other}. Only one of them can join.`,
  limitNote: limit => `This stage allows ${limit} operators, including support.`,
  chooseOne: 'Choose an operator to enter battle.',
  accountLevel: 'My level',
  maxLevel: 'Max level',
  levelPreset: 'Level preset',
  account: {
    open: 'Import account',
    opened: count => `Account · ${count}`,
    title: 'Your account',
    where: 'On Arkpedia, open Account, then Import / export, then Backups, and press Export everything. Choose that file here.',
    choose: 'Choose file', drop: 'or drop it here',
    paste: 'Paste backup text', pasteLabel: 'Backup text', read: 'Import text',
    privacy: 'Read on this device. Nothing is uploaded.',
    owned: (count, total) => `${count} of ${total} operators owned`,
    levels: 'Operator levels', levelAccount: 'My account', levelMax: 'Max level',
    modules: 'Modules are not applied yet.',
    unmatched: names => `Not in the simulator: ${names.join(', ')}.`,
    remove: 'Remove account', replace: 'Import again', close: 'Done',
    errors: {
      'not-export': 'That is not an Arkpedia export.',
      'no-operators': 'That export has no operators. Import your game account on Arkpedia first.',
      'too-large': 'That file is too large.',
      damaged: 'That file is damaged.',
    },
    storage: 'This browser did not save your account. It stays until you leave the page.',
  },
};

export const CLASS_ORDER = ['PIONEER', 'WARRIOR', 'TANK', 'SNIPER', 'CASTER', 'MEDIC', 'SUPPORT', 'SPECIAL'];
export const RARITY_FILTERS = [[6, '6★'], [5, '5★'], [4, '4★'], [3, '1–3★']];

const rarityClass = rarity => 'rarity-' + Math.max(1, Math.min(6, Number(rarity) || 1));
const stars = rarity => '★'.repeat(Math.max(1, Math.min(6, Number(rarity) || 1)));

function memberSlot(card, { support = false, fixed = false } = {}) {
  const name = escape(card.name);
  return `<div class="squad-slot squad-chip filled ${rarityClass(card.rarity)}${support ? ' support-slot' : ''}${card.editing ? ' editing' : ''}" data-member="${escape(card.id)}">
    ${support ? `<span class="slot-tag">${TEXT.supportLabel}</span>` : ''}
    <${fixed ? 'div' : `button type="button" aria-label="${escape(TEXT.editOperator(card.name))}"`} class="slot-main" data-edit="${escape(card.id)}">
      <span class="slot-art"><img src="${escape(card.icon)}" alt="" decoding="async">${card.classIcon ? `<img class="slot-class" src="${escape(card.classIcon)}" alt="">` : ''}${card.skillIcon ? `<img class="slot-skill" src="${escape(card.skillIcon)}" alt="" decoding="async" onerror="this.hidden=true">` : ''}</span>
      <span class="slot-name">${name}</span><span class="slot-build">${card.build.split(' · ').map(part => `<span>${escape(part)}</span>`).join(' ')}</span>
    </${fixed ? 'div' : 'button'}>
    ${fixed ? '' : `<button type="button" class="slot-remove" data-remove="${escape(card.id)}" aria-label="${escape((support ? TEXT.removeSupport : TEXT.removeOperator)(card.name))}"><span aria-hidden="true">×</span></button>`}
  </div>`;
}

/** `slots` comes from squadSlots(); `card(id)` describes one operator. */
export function boardHtml(slots, card, { fixed = false } = {}) {
  if (fixed && !slots.operators.length) return `<p class="squad-empty">${TEXT.fixedEmpty}</p>`;
  const operators = slots.operators.map(slot => slot.id ? memberSlot(card(slot.id), { fixed })
    : slot.locked ? `<div class="squad-slot locked" title="${TEXT.lockedSlot}"><span class="sr-only">${TEXT.lockedSlot}</span></div>`
    : `<button type="button" class="squad-slot empty" data-add-slot aria-label="${TEXT.emptySlot}"><span aria-hidden="true">+</span></button>`).join('');
  const support = !slots.support ? ''
    : slots.support.id ? memberSlot(card(slots.support.id), { support: true })
    : slots.support.locked ? `<div class="squad-slot support-slot locked" title="${TEXT.supportLocked}"><span class="slot-tag">${TEXT.supportLabel}</span><span class="slot-note">${TEXT.supportLocked}</span></div>`
    : `<button type="button" class="squad-slot support-slot empty" data-add-support><span class="slot-tag">${TEXT.supportLabel}</span><span aria-hidden="true">+</span><span class="slot-note">${TEXT.supportEmpty}</span></button>`;
  return `<div class="squad-operators${fixed ? ' fixed' : ''}">${operators}</div>${support ? `<div class="squad-support">${support}</div>` : ''}`;
}

const chip = (data, inside, extra = '', title = '') => `<button type="button" class="filter-chip ${extra}" ${data} aria-pressed="false"${title ? ` title="${escape(title)}"` : ''}>${inside}</button>`;

export function editorHtml({ classIcons, classNames, query }) {
  return `<div class="roster-panel">
    <div class="roster-tools">
      <div class="roster-top">
        <label class="roster-search"><span class="sr-only">${TEXT.search}</span><svg viewBox="0 0 20 20" aria-hidden="true"><circle cx="8.5" cy="8.5" r="5.5"/><path d="m13 13 4.5 4.5"/></svg><input id="roster-search" type="search" placeholder="${TEXT.searchPlaceholder}" value="${escape(query)}" autocomplete="off" autocapitalize="off" spellcheck="false" enterkeyhint="done" aria-controls="roster" title="${TEXT.searchKeys}"></label>
        <button type="button" id="account-open" aria-haspopup="dialog"></button>
      </div>
      <div class="filter-row class-row" role="group" aria-label="${TEXT.classFilter}">${chip('data-all-classes', TEXT.allClasses, 'all-chip')}${CLASS_ORDER.map(profession =>
        chip(`data-profession="${profession}"`, `<img src="${escape(classIcons[profession])}" alt="${escape(classNames[profession])}"><span aria-hidden="true">${escape(classNames[profession])}</span>`, 'class-chip', classNames[profession])).join('')}</div>
      <div class="filter-row branch-row" id="branch-row" role="group" aria-label="${TEXT.branchFilter}" hidden></div>
      <div class="filter-row"><span class="chip-group" role="group" aria-label="${TEXT.rarityFilter}">${RARITY_FILTERS.map(([rarity, label]) =>
        chip(`data-rarity="${rarity}"`, label, rarityClass(rarity))).join('')}</span><span class="chip-group" role="group" aria-label="${TEXT.positionFilter}">${Object.entries(TEXT.positions).map(([id, label]) =>
        chip(`data-position="${id}"`, label)).join('')}</span>${chip('data-in-squad', TEXT.inSquadOnly)}${chip('data-owned', TEXT.ownedOnly, 'owned-chip')}
        <span class="roster-order"><span id="roster-count" role="status"></span><label><span class="sr-only">${TEXT.sort}</span><select id="roster-sort">${Object.entries(TEXT.sorts).map(([id, label]) => `<option value="${id}">${label}</option>`).join('')}</select></label></span></div>
    </div>
    <p class="pick-banner" id="pick-banner" role="status" hidden><span>${TEXT.pickingSupport}</span><button type="button" id="pick-cancel">${TEXT.cancel}</button></p>
    <div class="roster" id="roster" aria-label="Available operators"></div>
  </div>
  <div class="detail-panel">
    <div id="build" class="build-card"></div>
    <div class="support-card"><label class="support">${TEXT.supportSelect}<select id="support"><option value="">${TEXT.noSupport}</option></select></label><div id="support-build"></div><p class="help">${TEXT.supportBuild}</p></div>
  </div>
  <dialog class="account-dialog" id="account-dialog" aria-labelledby="account-title"></dialog>`;
}

/** Branch chips of the chosen classes: `list` holds { id, name, icon }. */
export const branchChipsHtml = list => list.map(({ id, name, icon }) =>
  chip(`data-branch="${escape(id)}"`, `${icon ? `<img src="${escape(icon)}" alt="">` : ''}<span>${escape(name)}</span>`, 'branch-chip')).join('');

/** The account dialog: how to bring an account in, or what is in. `error` is an AccountError code. */
export function accountHtml({ account, total, error, unsaved }) {
  const t = TEXT.account, count = account ? Object.keys(account.operators).length : 0;
  const source = `<div class="account-drop" id="account-drop"><button type="button" class="${account ? '' : 'primary'}" id="account-choose">${account ? t.replace : t.choose}</button><span>${t.drop}</span><input type="file" id="account-file" accept=".zip,.json,application/zip,application/json" hidden></div>
    <details class="account-paste"><summary>${t.paste}</summary><textarea id="account-text" rows="4" aria-label="${t.pasteLabel}" spellcheck="false"></textarea><button type="button" id="account-read">${t.read}</button></details>`;
  return `<div class="account-head"><h3 id="account-title">${t.title}</h3><button type="button" class="account-close" id="account-close" aria-label="${t.close}">×</button></div>
    ${account ? `<p class="account-owned">${t.owned(count, total)}</p>
      <div class="account-levels" role="group" aria-label="${t.levels}"><span>${t.levels}</span>${[['account', t.levelAccount], ['max', t.levelMax]].map(([id, label]) =>
        `<button type="button" data-levels="${id}" aria-pressed="${account.levels === id}">${label}</button>`).join('')}</div>
      <p class="help">${t.modules}${account.unmatched.length ? ' ' + escape(t.unmatched(account.unmatched)) : ''}</p>` : `<p class="account-where">${t.where}</p>`}
    ${source}
    <p class="error" role="alert">${error ? t.errors[error] ?? t.errors.damaged : ''}</p>
    <div class="account-foot"><span class="help">${unsaved ? t.storage : t.privacy}</span>${account ? `<button type="button" id="account-remove">${t.remove}</button>` : ''}</div>`;
}

/** Built once per briefing; rosterState() then keeps each cell current. */
export function rosterHtml(operators, icon) {
  return operators.map(op => `<div class="roster-cell ${rarityClass(op.rarity)}" data-cell="${escape(op.id)}">
    <button type="button" class="roster-item" data-id="${escape(op.id)}"><img src="${escape(icon(op))}" alt="" loading="lazy" decoding="async" fetchpriority="low"><span class="roster-build" aria-hidden="true"></span><span class="roster-name">${escape(op.name)}<br><small></small></span></button>
    <button type="button" class="roster-quick" data-quick="${escape(op.id)}"><span aria-hidden="true"></span></button>
  </div>`).join('') + `<p class="roster-empty" hidden><span></span> <button type="button" id="show-unowned">${TEXT.showUnowned}</button> <button type="button" id="reset-filters">${TEXT.resetFilters}</button></p>`;
}

export function rosterState(cell, { name, chosen, support, editing, picking, build, owned }) {
  const item = cell.querySelector('.roster-item'), quick = cell.querySelector('.roster-quick');
  const state = (chosen ? TEXT.inSquad : support ? TEXT.isSupport : TEXT.notSelected) + (owned ? '' : `, ${TEXT.notOwned.toLowerCase()}`);
  const level = cell.querySelector('.roster-build');
  if (level.textContent !== build) level.textContent = build;
  cell.classList.toggle('not-owned', !owned);
  cell.classList.toggle('in-squad', chosen);
  cell.classList.toggle('is-support', support);
  item.classList.toggle('chosen', chosen);
  item.classList.toggle('editing', editing);
  item.setAttribute('aria-pressed', String(editing));
  item.setAttribute('aria-label', `${TEXT.editOperator(name)}, ${build}, ${state.toLowerCase()}`);
  item.querySelector('small').textContent = state;
  const removing = picking ? support : chosen || support;
  quick.setAttribute('aria-label', (removing ? TEXT.quickRemove : picking ? TEXT.quickSupport : TEXT.quickAdd)(name));
  quick.title = quick.getAttribute('aria-label');
  quick.querySelector('span').textContent = removing ? '✓' : '+';
}

export function buildHeadingHtml(op, { icon, art, className, branch, chosen, support, canSupport, owned, presets }) {
  return `<div class="build-hero ${rarityClass(op.rarity)}"><img class="build-art" src="${escape(art)}" alt="" decoding="async" onerror="this.hidden=true">
    <div class="build-heading"><img src="${escape(icon)}" alt="" decoding="async">
    <div class="build-title"><h3>${escape(op.name)}</h3><p class="build-meta"><span class="build-stars">${stars(op.rarity)}</span><br>${escape([className, branch].filter(Boolean).join(' · '))}${owned ? '' : ` · ${TEXT.notOwned}`}</p></div></div></div>
  <div class="build-actions"><button type="button" id="toggle" class="${chosen ? '' : 'primary'}">${chosen ? TEXT.remove : support ? TEXT.moveToSquad : TEXT.add}</button>${
    support ? `<button type="button" id="as-support">${TEXT.removeSupportButton}</button>`
      : canSupport ? `<button type="button" id="as-support">${TEXT.asSupport}</button>` : ''}</div>${
    support || !presets ? '' : `<div class="level-presets" role="group" aria-label="${TEXT.levelPreset}">${[['account', TEXT.accountLevel], ['max', TEXT.maxLevel]].filter(([id]) => id in presets).map(([id, label]) =>
      `<button type="button" id="preset-${id}" data-preset="${id}" aria-pressed="${presets[id]}">${label}</button>`).join('')}</div>`}`;
}

/** Skill choice as icons. Each entry: { id, label, name, icon, selected, locked }; locked carries the unlock note. */
export function skillPickerHtml(skills, target) {
  if (!skills.length) return '';
  return `<div class="skill-picker" role="group" aria-label="${TEXT.skill}" data-skill-target="${escape(target)}">${skills.map(skill =>
    `<button type="button" class="skill-choice" data-skill="${escape(skill.id)}" aria-pressed="${skill.selected}" ${skill.locked ? 'disabled' : ''} title="${escape(skill.locked || skill.name)}" aria-label="${escape(skill.label + ' · ' + skill.name + (skill.locked ? ' · ' + skill.locked : ''))}">
      <span class="skill-art">${skill.icon ? `<img src="${escape(skill.icon)}" alt="" decoding="async" onerror="this.hidden=true">` : ''}<b>${escape(skill.label)}</b></span><span class="skill-name">${escape(skill.name)}</span></button>`).join('')}</div>`;
}
