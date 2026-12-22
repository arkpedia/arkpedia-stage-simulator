// SPDX-License-Identifier: GPL-3.0-or-later
// Squad preparation rules shared by the briefing screen and its tests. The
// battle's own validator (squad.js) stays the authority; these functions keep
// the screen from offering a squad that validator would refuse.
import { SQUAD_LIMIT } from './squad.js';

export const SAVED_SQUAD_KEY = 'arkpedia.simulator.squad';

/** A stage limit counts the support unit; twelve is the most regular members. */
export function operatorSlotCount(squadLimit) {
  return Math.max(1, Math.min(SQUAD_LIMIT, squadLimit));
}

const identity = (operators, id) => operators[id]?.formOf ?? id;

/**
 * Why `id` cannot join as a regular member (`role: 'operator'`) or as the
 * support unit (`role: 'support'`). Returns null when it can.
 */
export function joinError({ id, role = 'operator', chosen, supportId, squadLimit, operators }) {
  const members = [...chosen].filter(member => member !== id);
  const support = supportId && supportId !== id ? supportId : '';
  const total = members.length + (support ? 1 : 0);
  if (role === 'operator' && members.length >= operatorSlotCount(squadLimit)) return 'full';
  if (total + 1 > squadLimit) return role === 'support' && members.length ? 'no-support-slot' : 'full';
  const own = identity(operators, id);
  const clash = [...members, ...(support ? [support] : [])].find(member => identity(operators, member) === own);
  return clash ? { code: 'same-operator', with: clash } : null;
}

/** The board: every regular slot, filled first, then the support slot. */
export function squadSlots({ chosen, supportId, squadLimit, fixed = false }) {
  const members = [...chosen];
  if (fixed) return { operators: members.map(id => ({ id })), support: null, open: 0 };
  const count = Math.max(operatorSlotCount(squadLimit), members.length);
  const total = members.length + (supportId ? 1 : 0);
  const open = Math.max(0, Math.min(operatorSlotCount(squadLimit) - members.length, squadLimit - total));
  const operators = Array.from({ length: count }, (_, index) =>
    index < members.length ? { id: members[index] } : { id: null, locked: index >= members.length + open });
  return { operators, open, support: { id: supportId || null, locked: !supportId && total >= squadLimit } };
}

const order = new Intl.Collator('en', { numeric: true, sensitivity: 'base' });

/** Highest rarity first, then by name: the order never depends on the squad. */
export function rosterOrder(operators) {
  return [...operators].sort((a, b) => b.rarity - a.rarity || order.compare(a.name, b.name));
}

// The Latin letters a player types for a name the game writes in Cyrillic.
const CYRILLIC = { а: 'a', б: 'b', в: 'v', г: 'g', д: 'd', е: 'e', ж: 'zh', з: 'z', и: 'i', к: 'k', л: 'l', м: 'm', н: 'n', о: 'o', п: 'p',
  р: 'r', с: 's', т: 't', у: 'u', ф: 'f', х: 'kh', ц: 'ts', ч: 'ch', ш: 'sh', щ: 'shch', ъ: '', ы: 'y', ь: '', э: 'e', ю: 'yu', я: 'ya' };

/** Search text without case, accents or punctuation: "mlynar" finds Młynar, "kaltsit" Kal'tsit, "olga" Ольга. */
export function searchText(value) {
  return String(value ?? '').normalize('NFKD').replace(/\p{M}/gu, '').toLocaleLowerCase().replace(/[а-я]/g, letter => CYRILLIC[letter])
    .replace(/ł/g, 'l').replace(/ø/g, 'o').replace(/ı/g, 'i').replace(/[’'`.]/g, '').replace(/[^\p{L}\p{N}★*]+/gu, ' ').trim();
}

const words = text => searchText(text).split(' ').filter(Boolean);
const starts = (label, word) => (' ' + label).includes(' ' + word);

/**
 * How well an operator answers a typed search: 0 for no match, more for a better one. Every word has to match. A word
 * matches anywhere in the name, or the start of a word in the class, branch, position or faction; "6*" and "6★" ask for
 * a rarity.
 */
export function searchScore(operator, text, labels = '') {
  const typed = words(text);
  if (!typed.length) return 1;
  const name = searchText([operator.name, operator.sourceName, operator.sourceAppellation].filter(Boolean).join(' '));
  const about = searchText([labels, operator.position, operator.nationId, operator.groupId, operator.teamId].filter(Boolean).join(' '));
  let score = 1;
  for (const word of typed) {
    const stars = /^([1-6])[*★]+$/.exec(word);
    if (stars) { if (operator.rarity !== Number(stars[1])) return 0; }
    else if (starts(name, word)) score += 3;
    else if (name.includes(word)) score += 2;
    else if (!starts(about, word)) return 0;
  }
  const whole = searchText(text);
  return score + (searchText(operator.name) === whole ? 8 : name.startsWith(whole) ? 4 : 0);
}

/** `rarities` holds star counts; three stands for every operator of three stars or fewer. */
export function rosterMatches(operator, { text = '', professions = [], branches = [], rarities = [], positions = [], className = '' } = {}) {
  if (professions.length && !professions.includes(operator.profession)) return false;
  if (branches.length && !branches.includes(operator.subProfessionId)) return false;
  if (positions.length && !positions.includes(operator.position)) return false;
  if (rarities.length && !rarities.includes(Math.max(3, operator.rarity))) return false;
  return searchScore(operator, text, className) > 0;
}

export const ROSTER_SORTS = ['rarity', 'level', 'name'];
/**
 * The picker's order: a typed search puts the closest names first, otherwise the chosen sort. `score` and `build`
 * describe an operator; the squad never moves anyone.
 */
export function sortRoster(operators, { sort = 'rarity', score = () => 1, build = () => null } = {}) {
  const base = rosterOrder(operators), place = new Map(base.map((op, i) => [op, i])), points = new Map(base.map(op => [op, score(op)]));
  const level = op => { const b = build(op); return b ? b.elite * 100 + b.level : -1; };
  return base.sort((a, b) => points.get(b) - points.get(a)
    || (sort === 'level' ? level(b) - level(a) : sort === 'name' ? order.compare(a.name, b.name) : 0) || place.get(a) - place.get(b));
}

export function serializeSquad({ chosen, builds, supportId, supportSkills }) {
  return JSON.stringify({
    operators: [...chosen].map(id => builds[id]),
    support: supportId ? { id: supportId, skillId: supportSkills[supportId] ?? null } : null,
  });
}

/** Unreadable or foreign data means "no saved squad", never an error. */
export function parseSavedSquad(text) {
  try {
    const saved = JSON.parse(text);
    if (!saved || !Array.isArray(saved.operators)) return null;
    if (saved.operators.some(build => !build || typeof build.id !== 'string')) return null;
    const support = saved.support && typeof saved.support.id === 'string' ? saved.support : null;
    return { operators: saved.operators, support };
  } catch { return null; }
}
