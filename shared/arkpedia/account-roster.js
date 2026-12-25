// SPDX-License-Identifier: GPL-3.0-or-later
// The operators a reader owns, from an Arkpedia export, as simulator builds. Everything runs where it is called: the
// page reads the file in the browser and keeps only operator ids and build numbers (accountRecord), never the
// Doctor's name, id, wallet or pulls the export also holds.
//
// Accepted: the site's "Export everything" ZIP, a backup's JSON text, a friend file, or the site's own local storage
// when the simulator is served from the same origin.
// Modules are left out on purpose: battles on the page run without them (server/sim/arkpedia.js `playerModules`).
import { availableSkills, defaultBuild, skillRankCap } from './loadout.js';

export const ACCOUNT_KEY = 'arkpedia.simulator.account';
const PLAYER_FILE = 'arkpedia-player-data.json';
// The site's own limits (arkpedia-app lib/planner/untrusted.ts, lib/account/exportFiles.ts).
const MAX_JSON = 4 * 1024 * 1024, MAX_ZIP = 3 * MAX_JSON;

export class AccountError extends Error { constructor(code) { super(code); this.code = code; } }
const isObject = value => !!value && typeof value === 'object' && !Array.isArray(value);
const integer = (value, min, max) => { const n = Math.floor(Number(value)); return Number.isFinite(n) && n >= min && n <= max ? n : null; };

/** One file of a ZIP archive, inflated by the platform. Null when the archive does not hold it. */
export async function readZipEntry(bytes, wanted, limit = MAX_JSON) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength), text = new TextDecoder();
  let end = bytes.length - 22;
  while (end >= 0 && view.getUint32(end, true) !== 0x06054b50) end--;
  if (end < 0) throw new AccountError('damaged');
  try {
    let at = view.getUint32(end + 16, true);
    for (let i = view.getUint16(end + 10, true); i > 0; i--) {
      if (view.getUint32(at, true) !== 0x02014b50) throw new AccountError('damaged');
      const method = view.getUint16(at + 10, true), packed = view.getUint32(at + 20, true), size = view.getUint32(at + 24, true);
      const nameLength = view.getUint16(at + 28, true), local = view.getUint32(at + 42, true);
      const name = text.decode(bytes.subarray(at + 46, at + 46 + nameLength));
      at += 46 + nameLength + view.getUint16(at + 30, true) + view.getUint16(at + 32, true);
      if (name !== wanted) continue;
      if (size > limit) throw new AccountError('too-large');
      const start = local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true), data = bytes.subarray(start, start + packed);
      if (method === 0) return text.decode(data);
      if (method !== 8) throw new AccountError('damaged');
      // The declared size is only a claim, so the output is counted as it arrives.
      const reader = new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader(), parts = [];
      for (let total = 0; ;) {
        const { done, value } = await reader.read();
        if (done) return new Blob(parts).text();
        total += value.length;
        if (total > limit) { await reader.cancel(); throw new AccountError('too-large'); }
        parts.push(value);
      }
    }
  } catch (error) { throw error instanceof AccountError ? error : new AccountError('damaged'); }
  return null;
}

/** The parsed export in a file's bytes (ZIP or JSON). */
export async function readExport(bytes) {
  const zip = bytes[0] === 0x50 && bytes[1] === 0x4b;
  if (bytes.length > (zip ? MAX_ZIP : MAX_JSON)) throw new AccountError('too-large');
  const text = zip ? await readZipEntry(bytes, PLAYER_FILE) : new TextDecoder().decode(bytes);
  if (text === null) throw new AccountError('not-export');
  return parseExport(text);
}
export function parseExport(text) {
  if (text.length > MAX_JSON) throw new AccountError('too-large');
  try { return JSON.parse(text); } catch { throw new AccountError('not-export'); }
}

/** One operator as the site stores it (arkpedia-app lib/planner/roster.ts Owned), or null when it is not one. */
function cleanEntry(value) {
  const elite = integer(value?.elite, 0, 2), level = integer(value?.level, 1, 90), rank = integer(value?.skillLevel, 1, 7);
  if (elite === null || level === null || rank === null) return null;
  const masteries = {};
  if (isObject(value.masteries)) for (const [i, m] of Object.entries(value.masteries)) {
    const index = integer(i, 0, 7), mastery = integer(m, 1, 3);
    if (index !== null && mastery !== null) masteries[index] = mastery;
  }
  const potential = integer(value.potential, 1, 6), trust = integer(value.trust, 0, 200), skill = integer(value.defaultSkill, 0, 7);
  return { elite, level, rank, ...(Object.keys(masteries).length ? { masteries } : {}),
    ...(potential !== null ? { potential } : {}), ...(typeof value.trust === 'number' && trust !== null ? { trust } : {}),
    ...(typeof value.defaultSkill === 'number' && skill !== null ? { skill } : {}) };
}

const normal = name => String(name).normalize('NFKC').toLowerCase().replace(/[’'`]/g, "'").trim();
/** Operator display names to ids; an alternate form is listed under its own name, e.g. "Amiya (Guard)". */
export function rosterNameIndex(roster) {
  const byName = new Map();
  for (const op of Object.values(roster))
    for (const name of [op.name, op.appellation, op.sourceAppellation, op.formName && `${op.name} (${op.formName})`])
      if (name && !byName.has(normal(name))) byName.set(normal(name), op.id);
  return byName;
}

/** The builds an export carries, by operator name. The planner's own list can hold operators the reader does not have. */
function exportedBuilds(value) {
  if (!isObject(value)) throw new AccountError('not-export');
  if (value.kind === 'arkpedia-friend') return value.roster;
  const stores = value.kind === 'arkpedia-backup' ? value.stores : 'arkpediaAccount' in value || 'plannerRoster' in value ? value : null;
  if (!isObject(stores)) throw new AccountError('not-export');
  const account = stores.arkpediaAccount;
  if (isObject(account?.operatorBuilds)) return account.operatorBuilds;
  if (!isObject(stores.plannerRoster)) throw new AccountError('no-operators');
  if (!Array.isArray(account?.operators)) return stores.plannerRoster;
  const owned = new Set(account.operators);
  return Object.fromEntries(Object.entries(stores.plannerRoster).filter(([name]) => owned.has(name)));
}

/** What the page keeps of an export: `{ version, operators: { id: entry }, unmatched }`. */
export function accountRecord(value, roster) {
  const names = rosterNameIndex(roster), operators = {}, unmatched = [], builds = exportedBuilds(value);
  if (!isObject(builds)) throw new AccountError('no-operators');
  for (const [name, raw] of Object.entries(builds)) {
    const entry = cleanEntry(raw), id = names.get(normal(name));
    if (!entry) continue;
    if (id) operators[id] = entry; else unmatched.push(name.slice(0, 80));
  }
  if (!Object.keys(operators).length) throw new AccountError('no-operators');
  return { version: 1, operators, unmatched };
}

/** A stored record, or null for anything else. */
export function parseAccountRecord(text) {
  try {
    const value = JSON.parse(text);
    if (value?.version !== 1 || !isObject(value.operators)) return null;
    const operators = {};
    for (const [id, entry] of Object.entries(value.operators)) {
      const kept = /^char_[a-z0-9_]+$/i.test(id) && cleanEntry({ ...entry, skillLevel: entry?.rank, defaultSkill: entry?.skill });
      if (kept) operators[id] = kept;
    }
    if (!Object.keys(operators).length) return null;
    return { version: 1, operators, unmatched: Array.isArray(value.unmatched) ? value.unmatched.filter(name => typeof name === 'string') : [],
      levels: value.levels === 'max' ? 'max' : 'account' };
  } catch { return null; }
}

/** The account the site itself keeps in this browser, when the simulator shares its origin; null elsewhere. */
export function siteAccount(storage, roster) {
  try {
    const read = key => { const raw = storage.getItem(key); return raw === null ? undefined : JSON.parse(raw); };
    const arkpediaAccount = read('arkpediaAccount');
    return arkpediaAccount ? accountRecord({ arkpediaAccount, plannerRoster: read('plannerRoster') }, roster) : null;
  } catch { return null; }
}

/** What the simulator keeps of an account: a copy of an imported one, only the level choice for the site's own, a mark for one removed. */
export function accountText(account) {
  return JSON.stringify(!account ? { version: 1, none: true } : account.site ? { version: 1, site: true, levels: account.levels } : account);
}
/** The account to start with: the kept one; without one, or with only its level choice kept, the site's as it is now. */
export function openAccount(storage, key, roster) {
  let kept = null;
  try { kept = JSON.parse(storage.getItem(key)); } catch { /* Unreadable, or storage is unavailable. */ }
  if (kept?.none) return null;
  const copy = kept && !kept.site ? parseAccountRecord(JSON.stringify(kept)) : null;
  if (copy) return copy;
  const own = siteAccount(storage, roster);
  return own && { ...own, site: true, levels: kept?.levels === 'max' ? 'max' : 'account' };
}

/** The rank an owned operator has a skill at: 1 to 7, then 8 to 10 for masteries 1 to 3. */
export function accountSkillRank(op, entry, skillId, elite = entry.elite) {
  const mastery = entry.masteries?.[op.skills.findIndex(skill => skill.id === skillId)] ?? 0;
  return Math.max(1, Math.min(elite === 2 && mastery ? 7 + mastery : entry.rank, skillRankCap(op, skillId, elite)));
}

/** A legal build of an owned operator at its account levels: its in-game skill, else its most trained one. */
export function accountBuild(op, entry) {
  const elite = Math.min(entry.elite, op.phases.length - 1), level = Math.min(entry.level, op.phases[elite].maxLevel);
  const open = availableSkills(op, elite, level), rank = skill => accountSkillRank(op, entry, skill.id, elite);
  const skill = open.find(s => op.skills.indexOf(s) === entry.skill) ?? open.reduce((best, s) => !best || rank(s) >= rank(best) ? s : best, null);
  return { ...defaultBuild(op), elite, level, potential: Math.min(entry.potential ?? 1, op.potentialRanks.length + 1),
    // An older export has no trust; 100% is where its stat bonus is complete.
    trust: entry.trust ?? 100, skillId: skill?.id ?? null, skillRank: skill ? rank(skill) : null };
}
