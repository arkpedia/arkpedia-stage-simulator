// SPDX-License-Identifier: GPL-3.0-or-later
import { PAGE_URL, SITE_BASE } from "/shared/arkpedia/site-paths.js";
import {
  catalogueFor,
  defaultBuild,
  recordFor,
  availableSkills,
  skillRankCap,
  skillUnlockFor,
} from "/shared/arkpedia/loadout.js";
import { maxedSupport } from "/shared/arkpedia/squad.js";
import { SAVED_SQUAD_KEY, joinError, operatorSlotCount, parseSavedSquad, rosterMatches, rosterOrder, searchScore, searchText, serializeSquad, sortRoster, squadSlots } from "/shared/arkpedia/squad-setup.js";
import { CLASS_ORDER, TEXT, accountHtml, boardHtml, branchChipsHtml, buildHeadingHtml, editorHtml, rosterHtml, rosterState, skillPickerHtml } from "./squad-view.js";
import { fitStorySquad, queueStorySquad, readStorySquad } from "./story-squad.js";
import { ACCOUNT_KEY, accountBuild, accountRecord, accountSkillRank, accountText, openAccount, parseExport, readExport } from "/shared/arkpedia/account-roster.js";
import { briefingMap, fieldNotes, escapeHtml as escape, missionDirectory } from "./mission-picker.js";
import { branchIcon, branches, groupName, neighbour, parseStep, stageFlow, stagePicture, stageSelectHtml, stepBarHtml } from "./stage-select.js";
import { createStageLibraryLoader } from "/shared/arkpedia/stage-library.js";
import { absoluteRangeKeys } from "/sim/targeting.js";
import { loadOperatorText } from "/shared/arkpedia/operator-text.js";
import { classNames, skillIconFile, operatorAssetName, skillDescriptionText } from "/shared/arkpedia/battle-ui.js";
import { swipeFacing } from "/shared/arkpedia/placement.js";
import { skillHud, skillSourceFor, ammunitionHud } from "/shared/arkpedia/skill-hud.js";
import { battleHud } from "/shared/arkpedia/battle-hud.js";
import { interfaceAssetUrl } from "/shared/arkpedia/interface-assets.js";
import { assetUrl, pinnedAssetUrl } from "/shared/arkpedia/asset-delivery.js";
import { densities, FrameCare, isDue, WorkCare } from './frame-care.js';
import { requiresLandscape } from "/shared/arkpedia/viewport.js";
import { flowingShapeDeck, FlowingShapeCopyInteraction } from './muelsyse-copy.js';
import { summonUnitId } from "/shared/arkpedia/summons.js";
import { applyStage, loadStageCatalogue } from "/shared/arkpedia/stages.js";
import { excludedStageOperators, stageSquadLimit, stageUsesFixedSquad } from '/shared/arkpedia/stage-roster.js';
import { stageCardDeploymentBlocked, PROFESSION_BITS } from '/shared/arkpedia/stage-card-rules.js';
import { createBattleMetrics } from '/shared/arkpedia/battle-metrics.js';
import { createDamagePanel } from './damage-panel.js';
import { TEXT as REPLAY, clock, createReplayBar } from './replay-bar.js';
import { STAGE_MODE_FIELDS, stageModeDefaults, validateStageModeRules } from '/shared/arkpedia/stage-mode-rules.js';
import { loadOperatorData } from '/shared/arkpedia/operator-library.js';
import { stageOutcomeSummaries } from '/shared/arkpedia/stage-outcomes.js';
import { applyContractsToData } from '/shared/arkpedia/stage-contracts.js';
import { parseStrategicParam, strategicParam, strategicSetKey } from '/shared/arkpedia/strategic-simulation.js';
import { compileStageRules } from '/shared/arkpedia/stage-rules.js';
import { releaseInfo } from '/shared/arkpedia/release-scope.js';
import { FOCUS_SPEED, effectiveBattleSpeed, isBattleFocused } from '/shared/arkpedia/battle-speed.js';
const app = document.querySelector("#app");
const orientationGate = document.querySelector("#orientation-gate");
let StandardBattle, prepareRegularOperatorRuntime, operatorRuntime, prepareRegularEnemyRuntime, enemyRuntime, prepareRegularDeviceRuntime, deviceRuntime, regularSummonCards, selectedRegularSummon,
  summonPlacementError, BattleRun, parseRun;
async function loadBattleRuntime() {
  const [engine, summons, runtime, enemies, devices, replay] = await Promise.all([
    import('/sim/arkpedia.js'), import('/sim/content/arkpedia-summon-deck.js'),
    import('/sim/content/arkpedia-operator-runtime.js'), import('/sim/content/arkpedia-enemy-runtime.js'), import('/sim/content/arkpedia-device-runtime.js'), import('/sim/arkpedia-replay.js'),
  ]);
  ({ BattleRun, parseRun } = replay);
  ({ StandardBattle } = engine);
  ({ prepareRegularOperatorRuntime } = runtime);
  ({ prepareRegularEnemyRuntime } = enemies);
  ({ prepareRegularDeviceRuntime } = devices);
  ({ regularSummonCards, selectedRegularSummon, summonPlacementError } = summons);
}
// Which of `densities` battles are drawn in: once a device has shown what it can do, the next battle starts there.
let density = 0, frameCare, workCare, touched = 0, shelfMeasured;
let renderer,
  battle,
  workspace,
  selected,
  selectedToken,
  pending,
  inspectingDeployed = false,
  paused = true,
  speed = 1,
  accumulator = 0,
  last = performance.now(),
  lastHud = 0,
  animationFrame = 0;
let loading = false,
  viewport = "preview",
  battleError = "",
  selection,
  dragging = null,
  aimPointer = null,
  showRoutes = false,
  landscapeRequired = false,
  suppressTileClick = false;
let operatorTab = "skill";
let copyFlow = null;
// The battle on screen is `battleRun`'s: every command goes through `battleRun.give`, which records it for the replay.
let battleRun = null, replayBar = null, seeking = null, earlierRun = null, replayNotice = null;
let metrics, damagePanel;
const query = new URLSearchParams(location.search);
const operatorReview = document.documentElement.hasAttribute('data-operator-review');
const operatorSnapshot = query.get('snapshot') === '1' || operatorReview;
const [operatorLibrary, stageIndex, operatorText] = await Promise.all([
  loadOperatorData(fetch, { snapshot: operatorSnapshot }),
  loadStageCatalogue(),
  loadOperatorText(),
]).catch(error => {
  app.innerHTML = '<div class="frame"><h1>Stage player unavailable</h1><p class="notice">The stage catalogue could not be loaded.</p><button onclick="location.reload()">Retry</button></div>';
  throw error;
});
const data = operatorLibrary.data;
const experimental = query.get("experimental") === "1";
const release = releaseInfo(stageIndex);
const requested = query.get("stage");
const stageHref = stage => `${PAGE_URL}?stage=${encodeURIComponent(stage.id)}${experimental ? '&experimental=1' : ''}`;
let activeStage;
// Strategic Simulation: `ss=` lists the chosen optional conditions, `1a,2b` (at most one per level).
let chosenStrategic = [];
try {
  try { chosenStrategic = parseStrategicParam(query.get('ss')); }
  catch (error) { throw Object.assign(error, { code: 'STRATEGIC_INVALID' }); }
  ({ entry: activeStage } = await applyStage(data, stageIndex, requested, fetch, { experimental, embeddedDefault: !requested, strategic: chosenStrategic }));
  document.title = `${data.stage.code} ${data.stage.name} · Arkpedia stage simulator`;
  // A Contingency Contract level: `contracts=` lists the chosen contracts by their rune ids, comma-separated.
  const chosenContracts = (query.get('contracts') ?? '').split(',').map(id => id.trim()).filter(Boolean);
  if (chosenContracts.length) try { applyContractsToData(data, chosenContracts, compileStageRules); }
  catch (error) {
    app.innerHTML = `<div class="frame"><h1>${escape(data.stage.code)}: these contracts cannot be applied</h1><p class="notice">${escape(error.message)}</p><p><a href="${stageHref(activeStage)}">Open the level without contracts</a></p></div>`;
    error.contracts = true; throw error;
  }
} catch (error) {
  if (error.contracts) throw error;
  if (error.code === 'STRATEGIC_INVALID') {
    const plain = `${PAGE_URL}?stage=${encodeURIComponent(requested ?? '')}${experimental ? '&experimental=1' : ''}`;
    app.innerHTML = `<div class="frame"><h1>These Strategic Simulation conditions cannot be applied</h1><p class="notice">${escape(error.message)}</p><p><a href="${escape(plain)}">Open the stage without optional conditions</a></p></div>`;
    throw error;
  }
  if (!['STAGE_NOT_FOUND', 'STAGE_TEST_ONLY', 'STAGE_UNSUPPORTED'].includes(error.code)) {
    app.innerHTML = '<div class="frame"><h1>Could not load this stage</h1><p class="notice">Check your connection and retry.</p><button id="reload-stage">Retry</button></div>';
    document.querySelector('#reload-stage').onclick = () => location.reload();
    throw error;
  }
  // Episode order, without the harder modes of the same stage.
  const available = `<a href="${PAGE_URL}#episodes">All episodes</a>, ` + missionDirectory(stageIndex.stages, experimental).story.slice(0, 12).map(stage =>
    `<a href="${stageHref(stage)}">${escape(stage.code)} ${escape(stage.name)}</a>`).join(', ');
  const hint = error.code === 'STAGE_TEST_ONLY'
    ? `This stage is test-only. <a href="${PAGE_URL}?experimental=1&stage=${encodeURIComponent(error.stage.id)}">Open it in the developer QA view</a>. `
    : '';
  const missing = [...new Set((error.blockers ?? []).map(b => ({ enemy: 'Enemy behavior', device: b.id,
    mode: 'Special-mode rules', conditional: 'Conditional waves', environment: 'Environment mechanics',
    'stage-rules': 'Stage modifiers', 'device-instance': 'Device activation', 'wave-program': 'Wave scheduling' })[b.kind] ?? 'Stage mechanics'))];
  app.innerHTML = `<div class="frame"><h1>${error.stage ? escape(error.stage.code) + ': ' : ''}${release && !error.stage ? escape(release.missing) : 'Stage not supported yet'}</h1>${missing.length ? `<p class="notice">Still needed: ${missing.map(escape).join(', ')}.</p>` : ''}<p class="notice">${hint}Available stages: ${available || 'none'}.</p><a href="${PAGE_URL}">Open ${escape(stageIndex.defaultStage)}</a></div>`;
  throw error;
}
const missions = missionDirectory(stageIndex.stages, experimental);
const catalogue = catalogueFor(data);
const squadLimit = stageSquadLimit(data.stage);
const excludedOperators = excludedStageOperators(data.stage, data.operators);
const ops = Object.values(data.operators).filter(o => !excludedOperators.has(o.id));
const rarityFolder = (op) => ["one", "two", "three", "four", "five", "six"][op.rarity - 1];
const supportPortrait = (op) => {
  const initials = String(op.name).split(/\s+/).map(part => part[0]).join("").slice(0, 2).toUpperCase();
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="120" height="120"><rect width="120" height="120" fill="#2c3440"/><text x="60" y="70" fill="#f3d27a" font-family="sans-serif" font-size="36" text-anchor="middle">${initials}</text></svg>`;
  return `data:image/svg+xml,${encodeURIComponent(svg)}`;
};
const icon = (op) => op.supportOnly ? supportPortrait(op) :
  interfaceAssetUrl(data,"arkpedia/arkpedia-image-assets",`${rarityFolder(op)}-star-icons/${operatorAssetName(op.name)} - Base.webp`);
const artwork = (op) => op.supportOnly ? supportPortrait(op) :
  interfaceAssetUrl(data,"arkpedia/arkpedia-skin-assets",`${rarityFolder(op)}-star-skins/${operatorAssetName(op.name)} - Base.webp`);
const summonIcon = id => {
  const avatar = data.tokens?.[id]?.avatar;
  if (typeof avatar === 'string' && (avatar.startsWith('https://') ||
    data.sd.localBase && avatar.startsWith(data.sd.localBase))) return pinnedAssetUrl(avatar);
  if (avatar?.path) return assetUrl(data.sd.repository, data.sd.commit, avatar.path);
  throw Error('Missing original summon avatar: ' + id);
};
function selectedEntry(id = selected) {
  const device = battle?.manualStageDevices?.entries.get(id) ?? battle?.stageBombLoaders?.entries.get(id) ?? battle?.capturableStageDevices?.entries.get(id) ?? battle?.electricCoils?.entries.get(id) ?? battle?.stageTurrets?.entries.get(id) ?? battle?.stageMagicCircuit?.entries.get(id) ?? battle?.stageFlowGenerators?.entries.get(id) ?? battle?.stageGramophones?.entries.get(id) ?? battle?.stageScenery?.entries.get(id) ?? battle?.stageRevenant?.entries?.get(id) ?? battle?.stageWeakeningNodes?.entries.get(id) ?? battle?.stageMainline16?.entries?.get(id) ?? battle?.stageMainline17?.entries?.get(id) ?? battle?.stageSwordBearer?.entries?.get(id) ?? battle?.stageHeatVents?.entries?.get(id) ?? battle?.stageCarts?.entries?.get(id);
  if (device && !device.supplied) return { ...device, kind: 'stage-device', record: { rangeGrid: device.spec.range } };
  const supply = typeof id === 'string' && id.startsWith('stage-supply:')
    ? battle?.units.find(u => u.mem.stageSupplyId === id) : null;
  if (supply) {
    const card = supply.mem.stageSupplyDefinition ?? battle.stage.raw.tokens.find(t => t.unitId === supply.mem.stageSupplyToken);
    return { id, kind: 'stage-supply', name: card.name, unit: supply, state: supply.alive ? 'active' : 'spent',
      record: { rangeGrid: card.range }, spec: { ...card, passive: true,
        description: card.description ?? `Stuns enemies on its tile and four adjacent tiles for ${card.stun} seconds. Consumed on release; retreat cancels it without a refund.` } };
  }
  const entry = battle?.bench[id];
  if (entry) return { ...entry, kind: 'operator', id, record: battle.data.rawChess(id),
    name: data.operators[id].name, icon: icon(data.operators[id]),
    art: artwork(data.operators[id]), unit: entry.unit?.alive ? entry.unit : null };
  const state = battle && selectedRegularSummon(battle, id);
  return state ? { ...state, kind: state.unit ? 'token' : 'summon', id,
    name: state.record.name, icon: summonIcon(state.tokenId), art: summonIcon(state.tokenId) } : null;
}
function placementError(id, row, col) {
  return id?.startsWith('summon:') ? summonPlacementError(battle, id, row, col)
    : battle.placementError(id, row, col);
}
const statIcon = (name) =>
  assetUrl("arkpedia/arkpedia-image-assets", data.sources["arkpedia/arkpedia-image-assets"], `stat-icons/${name}.webp`);
const imageAsset = path => interfaceAssetUrl(data,"arkpedia/arkpedia-image-assets",path);
const classIcon = record => classNames[record.profession] ? imageAsset(`class-icons/${classNames[record.profession]}.webp`) : null;
const classImage = (record, css = '') => classIcon(record) ? `<img class="${css}" src="${classIcon(record)}" alt="">` : '';
function skillIcon(build) {
  const op = data.operators[build.id];
  const skill = op.skills.find(s => s.id === build.skillId);
  if (skill?.assetIcon) return imageAsset(skill.assetIcon);
  const level = skill?.levels[build.skillRank - 1];
  const file = skillIconFile(op.name, level?.name);
  return file ? imageAsset(`skill-icons/${file}`) : null;
}
// Works on roster summaries too: a skill keeps one name and icon across its ranks.
function skillIconOf(op, skill) {
  if (skill?.assetIcon) return imageAsset(skill.assetIcon);
  const file = skillIconFile(op.name, skill?.levels[0]?.name);
  return file ? imageAsset(`skill-icons/${file}`) : null;
}
function skillChoices(op, selectedId, unlocked) {
  return op.skills.map((skill, index) => {
    const unlock = skillUnlockFor(skill);
    return { id: skill.id, label: `S${index + 1}`, name: operatorText.skillName(op.id, skill.id, skill.levels[0].name), icon: skillIconOf(op, skill), selected: skill.id === selectedId,
      locked: unlocked.includes(skill) ? '' : TEXT.skillLocked(`S${index + 1}`, unlock.elite, unlock.level) };
  });
}
function battleReadouts() {
  const digits = String(battle.total).length * 2 + 1;
  return `<div class="battle-hud" aria-label="Battle status">
    <div class="battle-status-plate">
      <span class="battle-reading" id="enemy-reading" title="Enemies resolved"><img src="${statIcon("enemies")}" alt=""><span class="sr-only">Enemies resolved </span><strong id="enemy-count" style="min-width:${digits}ch"></strong></span>
      <span class="battle-reading life-reading" title="Life points"><img src="${statIcon("life")}" alt=""><span class="sr-only">Life points </span><strong id="life-count" style="min-width:${String(battle.life).length}ch"></strong></span>
    </div>
    <div class="blood-debt" id="blood-debt" role="meter" aria-label="Blood Debt" aria-valuemin="0" hidden>
      <span class="blood-debt-label" id="blood-debt-label"></span><span class="blood-debt-bar"><span></span></span>
    </div>
    <div class="battle-resources">
      <div class="dp-panel"><div class="dp-reading"><img src="${statIcon("cost")}" alt=""><span class="sr-only">DP </span><strong id="dp-count" style="min-width:${String(battle.flags.dpMax).length}ch"></strong></div>
        <div class="dp-recovery" id="dp-recovery" role="meter" aria-label="DP recovery toward next point" aria-valuemin="0" aria-valuemax="100"><span></span></div>
        <span class="dp-rate" id="dp-rate"></span>
      </div>
      <span class="deployment-limit" id="deployment-limit"></span>
      <span class="fever-reading" id="fever-reading" role="status" hidden></span>
      <span class="gravity-reading" id="gravity-reading" role="status" hidden></span>
    </div>
  </div>`;
}
function skillDescription(level) {
  return escape(skillDescriptionText(level));
}
const hasFixedSquad = stageUsesFixedSquad(data.stage);
// The reader's own operators, once imported: owned ids and their levels. A stage that brings its own squad ignores them. `levels` says which build an operator starts from.
let account = operatorSnapshot || hasFixedSquad ? null : (() => {
  try { return openAccount(localStorage, ACCOUNT_KEY, data.operators); } catch { return null; } // Storage may be unavailable.
})();
let accountUnsaved = false;
const owned = id => !account || id in account.operators;
const startBuild = op => account?.levels === 'account' && account.operators[op.id] ? accountBuild(op, account.operators[op.id]) : defaultBuild(op);
const builds = Object.fromEntries(ops.map((o) => [o.id, startBuild(o)]));
const supportSkills = Object.fromEntries(ops.map((o) => [o.id, defaultBuild(o).skillId]));
const rankLabel = (rank) => rank > 7 ? `M${rank - 7}` : `Rank ${rank}`;
const fixedCards = data.stage.waveProgram?.predefined?.entries.filter(e => e.kind === 'card').map(e => e.build.id)
  ?? data.stage.fixedSquad?.map(entry => entry.unit_id) ?? [];
const starterIds = ['char_123_fang', 'char_208_melan', 'char_122_beagle', 'char_124_kroos', 'char_120_hibisc', 'char_210_stward'];
const candidates = [...new Set([...starterIds, ...ops.map(op => op.id)])].filter(id => data.operators[id] && !excludedOperators.has(id));
const incomingSquad = readStorySquad(activeStage.id);
// The last squad the reader built is kept in one local store and offered on
// every stage. Recorded operator reviews always start from the fixture's squad.
const remembersSquad = !hasFixedSquad && !operatorSnapshot;
function savedSquad() {
  if (!remembersSquad) return null;
  try { return parseSavedSquad(localStorage.getItem(SAVED_SQUAD_KEY)); } catch { return null; }
}
const carried = hasFixedSquad ? null : fitStorySquad(incomingSquad ?? savedSquad(), catalogue, excludedOperators, squadLimit);
const chosen = new Set(hasFixedSquad ? fixedCards : carried?.operators.map(op => op.id) ?? candidates.slice(0, Math.min(6, squadLimit)));
for (const build of carried?.operators ?? []) builds[build.id] = { ...build };
if (carried?.support) supportSkills[carried.support.id] = carried.support.skillId;
const rosterOps = rosterOrder(ops);
const operatorSlots = operatorSlotCount(squadLimit);
let editing = ops[0].id,
  supportId = carried?.support?.id ?? "",
  rosterQuery = "",
  editorOpen = false,
  pickingSupport = false;
const rosterFilter = { professions: new Set(), branches: new Set(), rarities: new Set(), positions: new Set(), inSquad: false, owned: !!account };
let rosterSort = 'rarity', rosterOrdered = '';
const branchName = op => branches[op.subProfessionId]?.name ?? '';
const levelLabel = b => `E${b.elite} ${b.level}`;
function memberCard(id) {
  const op = data.operators[id], support = id === supportId;
  const b = hasFixedSquad ? null : support ? maxedSupport({ id, skillId: supportSkills[id] }, catalogue) : builds[id];
  const skillIndex = b ? op.skills.findIndex(entry => entry.id === b.skillId) : -1;
  return { id, name: op.name, rarity: op.rarity, icon: icon(op), classIcon: classIcon(op), skillIcon: skillIndex >= 0 ? skillIconOf(op, op.skills[skillIndex]) : null, editing: editorOpen && editing === id,
    build: b ? `E${b.elite} Lv${b.level}${skillIndex >= 0 ? ` · S${skillIndex + 1} ${b.skillRank > 7 ? 'M' + (b.skillRank - 7) : 'R' + b.skillRank}` : ''}` : (support ? TEXT.supportHint : '') };
}
function prepMessage(text) {
  const element = document.querySelector('#prep-error');
  if (element) element.textContent = text;
}
function refuse(id, role) {
  const error = joinError({ id, role, chosen, supportId, squadLimit, operators: data.operators });
  if (!error) return false;
  prepMessage(error === 'full' ? (chosen.size >= operatorSlots ? TEXT.full(operatorSlots) : TEXT.stageFull(squadLimit))
    : error === 'no-support-slot' ? TEXT.noSupportSlot(squadLimit)
    : TEXT.sameOperator(data.operators[id].name, data.operators[error.with].name));
  return true;
}
function squadChanged() {
  prepMessage('');
  if (remembersSquad) try { localStorage.setItem(SAVED_SQUAD_KEY, serializeSquad({ chosen, builds, supportId, supportSkills })); }
    catch { /* The squad still works for this visit when storage is unavailable. */ }
  renderPrep();
}
function addOperator(id) {
  if (refuse(id, 'operator')) return renderPrep();
  if (supportId === id) supportId = "";
  chosen.add(id);
  squadChanged();
}
function removeMember(id) {
  chosen.delete(id);
  if (supportId === id) supportId = "";
  squadChanged();
}
function setSupport(id) {
  if (id && refuse(id, 'support')) return renderPrep();
  chosen.delete(id);
  supportId = id;
  pickingSupport = false;
  squadChanged();
}
function setEditor(open, focus) {
  const editor = document.querySelector('#squad-editor'), toggle = document.querySelector('#edit-squad');
  if (!editor) return;
  editorOpen = open;
  // The roster is drawn on first use, so a briefing costs nothing until the squad is edited.
  const roster = editor.querySelector('#roster');
  if (open && !roster.firstChild) roster.innerHTML = rosterHtml(rosterOps, icon);
  if (!open) pickingSupport = false;
  editor.hidden = !open;
  toggle.setAttribute('aria-expanded', String(open));
  toggle.textContent = open ? TEXT.done : TEXT.edit;
  // The picker takes the briefing's place, so the squad stays in view above it.
  document.querySelector('.step-squad').classList.toggle('editing-squad', open);
  const revision = prepRevision + 1;
  // The selected operator may still be loading; focus its controls once drawn.
  void renderPrep().then(() => {
    if (!open || !focus || revision !== prepRevision) return;
    const target = document.querySelector(focus);
    target?.focus({ preventScroll: true });
    (target?.closest('.roster-panel, .detail-panel') ?? editor).scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  });
}
const saveAccount = () => {
  try { localStorage.setItem(ACCOUNT_KEY, accountText(account)); accountUnsaved = false; }
  catch { accountUnsaved = !!account; }
};
/** An account came in, left, or changed its level choice: every operator starts again from its new build. */
function accountChanged(next) {
  account = next;
  saveAccount();
  for (const op of ops) {
    const skillId = builds[op.id].skillId, build = startBuild(op);
    // A skill already chosen for the squad stays chosen where the new level has it.
    if (chosen.has(op.id) && skillId !== build.skillId && availableSkills(op, build.elite, build.level).some(s => s.id === skillId)) {
      build.skillId = skillId;
      build.skillRank = account?.levels === 'account' && account.operators[op.id] ? accountSkillRank(op, account.operators[op.id], skillId) : skillRankCap(op, skillId, build.elite);
    }
    builds[op.id] = build;
  }
  squadChanged();
}
function drawAccount(error) {
  const dialog = document.querySelector('#account-dialog'), focus = document.activeElement?.id || document.activeElement?.dataset?.levels;
  dialog.innerHTML = accountHtml({ account, total: ops.length, error, unsaved: accountUnsaved });
  document.querySelector('#account-open').textContent = account ? TEXT.account.opened(Object.keys(account.operators).length) : TEXT.account.open;
  if (dialog.open && focus) (document.getElementById(focus) ?? dialog.querySelector(`[data-levels="${CSS.escape(focus)}"]`) ?? dialog.querySelector('#account-choose')).focus();
}
async function importAccount(read) {
  try {
    const record = accountRecord(await read(), data.operators);
    // Owned operators are what an account is imported for, so the list opens on them.
    rosterFilter.owned = true;
    accountChanged({ ...record, levels: account?.levels ?? 'account' });
    drawAccount();
  } catch (error) { drawAccount(error.code ?? 'damaged'); }
}
function bindAccount() {
  const dialog = document.querySelector('#account-dialog');
  document.querySelector('#account-open').onclick = () => { drawAccount(); dialog.showModal(); };
  dialog.onclick = event => {
    const button = event.target.closest('button');
    if (event.target === dialog || button?.id === 'account-close') return dialog.close();
    if (button?.id === 'account-choose') dialog.querySelector('#account-file').click();
    if (button?.id === 'account-read') void importAccount(async () => parseExport(dialog.querySelector('#account-text').value));
    if (button?.id === 'account-remove') { rosterFilter.owned = false; accountChanged(null); drawAccount(); }
    if (button?.dataset.levels) { accountChanged({ ...account, levels: button.dataset.levels }); drawAccount(); }
  };
  const take = file => file && importAccount(async () => readExport(new Uint8Array(await file.arrayBuffer())));
  dialog.onchange = event => { if (event.target.id === 'account-file') void take(event.target.files[0]); };
  dialog.ondragover = event => { event.preventDefault(); dialog.classList.add('dropping'); };
  dialog.ondragleave = () => dialog.classList.remove('dropping');
  dialog.ondrop = event => { event.preventDefault(); dialog.classList.remove('dropping'); void take(event.dataTransfer.files[0]); };
  drawAccount();
}
/** Links between a stage and its harder modes (Normal, Challenge, Adverse, Strategic Simulation), like the toggle on the game's stage
 * page. Nothing when the stage has no other mode. */
function modeSwitch() {
  const modes = missions.modes(activeStage);
  if (modes.length < 2) return '';
  return `<nav class="stage-modes" aria-label="Difficulty">${modes.map(({ stage, label }) => stage === activeStage
    ? `<span class="stage-mode" aria-current="page">${escape(label)}</span>`
    : stage.availability === 'blocked'
      ? `<span class="stage-mode unavailable" title="Not available in the simulator yet">${escape(label)}</span>`
      : `<a class="stage-mode" href="${escape(stageHref(stage))}">${escape(label)}</a>`).join('')}</nav>`;
}
/** The stage's page with a set of Strategic Simulation conditions. */
const strategicHref = keys => stageHref(activeStage) + (keys.length ? `&ss=${strategicParam(keys)}` : '');
/** Strategic Simulation: the stage's condition, and its four optional conditions, at most one per level, as on the
 * game's stage page. Each is a link to the stage with that choice; a set the simulator has not built is shown greyed
 * out with the reason. */
function strategicPicker() {
  const s = activeStage.strategic;
  if (!s) return '';
  const chosen = data.stage.strategicChosen ?? [];
  const row = level => s.options.filter(o => o.level === level).map(o => {
    const on = chosen.includes(o.key), next = on ? chosen.filter(k => k !== o.key) : [...chosen.filter(k => Number(k[10]) !== level), o.key];
    const set = next.length ? s.sets[strategicSetKey(next)] : { bundle: true };
    if (!on && !set.bundle) return `<span class="strategic-option unavailable" title="${escape('Not available in the simulator yet: ' + set.reason)}">${escape(o.text)}</span>`;
    return `<a class="strategic-option" href="${escape(strategicHref(next))}"${on ? ' aria-current="true"' : ''}>${escape(o.text)}</a>`;
  }).join('');
  const cond = s.condition;
  return `<section class="strategic" aria-label="Strategic Simulation conditions"><p class="strategic-condition"><b>Condition</b> <span>${escape(cond.text)}</span></p>
  ${[1, 2].map(level => `<div class="strategic-level" role="group" aria-label="Optional condition, level ${level}"><span class="strategic-level-name">Lv. ${level}</span>${row(level)}</div>`).join('')}
  <p class="help">Optional conditions: at most one per level.</p></section>`;
}
const flowState = { home: parseStep(location.hash) ?? { step: requested || operatorSnapshot ? 'squad' : 'episode' } };
let flow;
// A battle left by Back, a reload or a closed tab can still be replayed.
addEventListener('pagehide', () => { if (workspace) keepRun(); });
// Back during a battle must not change the step under it; leaving the battle lands on the squad.
addEventListener('hashchange', () => { if (!workspace) flow?.route(); });
const previewLibrary = createStageLibraryLoader(fetch), previewed = new Map();
/** A stage's data for the operation step; reading it early also warms the cache for opening the stage. */
function previewStage(entry) {
  if (entry === activeStage && !chosenStrategic.length) return Promise.resolve(data.stage);
  if (!entry.bundle) return Promise.resolve(null);
  if (!previewed.has(entry.id)) previewed.set(entry.id, previewLibrary.load(entry).catch(error => { previewed.delete(entry.id); throw error; }));
  return previewed.get(entry.id);
}
function prep() {
  const stage = data.stage, picture = stagePicture(missions, activeStage);
  app.innerHTML = `<div class="frame"><header class="topline"><div class="wordmark">ARKPEDIA</div><span class="app-name">Stage simulator</span><span class="fan-label">Fan-made, unofficial</span>${release ? `<span class="release-label">${escape(release.label)}</span>
  <p class="release-notice">${escape(release.notice)} <a href="${escape(release.feedback.url)}" target="_blank" rel="noreferrer">${escape(release.feedback.text)}</a></p>` : ''}</header>
  <div class="mission-layout">${stepBarHtml()}${stageSelectHtml()}<div class="step-squad" hidden>
  <section class="mission-brief"><div class="brief-hero"${picture ? ` style="--picture:url('${escape(picture)}')"` : ''}><div class="brief-title"><p class="eyebrow">${escape(groupName(missions.group(activeStage)))}</p><h1 tabindex="-1"><span>${escape(stage.code)}</span> ${escape(stage.name)}</h1>${modeSwitch()}</div>
  <p class="mission-description">${escape(stage.description)}</p><div class="operation-facts"><span><b>${stage.geometry.waves.length}</b> wave${stage.geometry.waves.length === 1 ? '' : 's'}</span><span><b>${stage.battle.initial_dp}</b> starting DP</span><span><b>${stage.battle.max_life}</b> life</span></div></div>
  <div class="brief-map"><div class="map-surface" id="board">${briefingMap(stage)}</div><div class="legend"><span class="spawn">Enemy entry</span><span class="goal">Defence objective</span><span>High ground</span></div></div>
  <div class="brief-notes">${strategicPicker()}${fieldNotes(stage)}
  ${excludedOperators.size ? `<p class="notice">Unavailable operators: ${[...excludedOperators].map(id => escape(data.operators[id]?.name ?? id)).join(', ')}.</p>` : ''}
  ${stage.rules?.deploymentExcludedProfessionMask ? `<p class="notice">Cannot deploy: ${Object.keys(PROFESSION_BITS).filter(profession => stageCardDeploymentBlocked(stage.rules, { profession })).map(profession => escape(classNames[profession] ?? profession)).join(', ')}.</p>` : ''}
  <details class="field-manual"><summary>Battle controls</summary><p>Tap an operator, choose a tile, then choose a facing direction. Select a deployed operator to use a ready skill or retreat. Use the play button to start the clock.</p></details></div></section>
  <section class="squad-section" aria-label="${hasFixedSquad ? TEXT.stageSquad : TEXT.squad}"><div class="squad-heading"><h2>${hasFixedSquad ? TEXT.stageSquad : TEXT.squad}</h2><span class="squad-count" id="squad-count"></span>${hasFixedSquad ? '' : `<div class="squad-actions"><button type="button" id="clear-squad">${TEXT.clear}</button><button type="button" id="edit-squad" aria-expanded="false" aria-controls="squad-editor">${TEXT.edit}</button></div>`}</div>
  ${!hasFixedSquad && squadLimit < 13 ? `<p class="help">${escape(TEXT.limitNote(squadLimit))}</p>` : ''}
  <div id="squad-strip" class="squad-board"></div>
  <p class="error" id="prep-error" role="status" aria-live="polite"></p>
  ${hasFixedSquad ? '' : `<section class="squad-editor" id="squad-editor" aria-label="${TEXT.edit}" hidden>${editorHtml({ query: rosterQuery, classNames,
    classIcons: Object.fromEntries(CLASS_ORDER.map(profession => [profession, imageAsset(`class-icons/${classNames[profession]}.webp`)])) })}</section>`}</section></div></div>
  <footer>Combat engine from Stronghold Protocol · GPL-3.0-or-later, without any warranty. Unofficial fan simulator.<div class="links">${release ? `<a href="${SITE_BASE}/legal/LICENSE.txt" target="_blank">Licence</a><a href="${SITE_BASE}/legal/THIRD-PARTY-NOTICES.txt" target="_blank">Third-party notices</a><a href="${SITE_BASE}/legal/NOTICE.txt" target="_blank">Credits</a>` : ''}<a href="https://github.com/arkpedia/arkpedia-stage-simulator" target="_blank" rel="noreferrer">Simulator source</a><a href="https://github.com/arkpedia/arkpedia-sd-assets" target="_blank" rel="noreferrer">Chibi assets &amp; credits</a></div></footer></div>`;
  rosterOrdered = '';
  flow = stageFlow(app, { directory: missions, active: activeStage, href: stageHref, state: flowState, loadStage: previewStage, everything: !release,
    onStep: (step, name) => { document.title = `${step === 'squad' ? `${data.stage.code} ${data.stage.name}` : name} · Arkpedia stage simulator`; },
    memberCount: () => hasFixedSquad ? TEXT.stageSquad : TEXT.count(chosen.size, operatorSlots) + (supportId ? ' ' + TEXT.withSupport : '') });
  document.querySelector("#start").addEventListener("click", () => start());
  const replaySaved = document.createElement('button');
  replaySaved.id = 'replay-saved'; replaySaved.className = 'flow-replay'; replaySaved.textContent = REPLAY.saved;
  replaySaved.onclick = () => { const saved = savedRun(); if (saved) void start(saved); };
  (document.querySelector('.squad-actions') ?? document.querySelector('.squad-heading')).append(replaySaved);
  replaySaved.hidden = !savedRun();
  if (data.stage.mode) {
    const defaults = stageModeDefaults(data.stage), controls = document.createElement('fieldset');
    controls.id = 'mode-rules';
    controls.innerHTML = `<legend>Individual-stage rules</legend><p class="help">Use the values for your run. Collectibles, squad bonuses and progression are not applied automatically.</p><div class="build-form">${STAGE_MODE_FIELDS.map(f => `<label>${f.label}<input type="number" data-mode-rule="${f.key}" min="${f.min}" max="${f.key === 'initialDp' ? data.stage.battle.max_dp : f.max}" step="${f.step}" value="${defaults[f.key]}" required></label>`).join('')}</div>`;
    document.querySelector('.field-manual').before(controls);
  }
  if (hasFixedSquad) return renderPrep();
  const section = document.querySelector('.squad-section'), roster = document.querySelector('#roster');
  document.querySelector('#edit-squad').onclick = () => setEditor(!editorOpen);
  document.querySelector('#clear-squad').onclick = () => { chosen.clear(); supportId = ""; squadChanged(); };
  document.querySelector('#squad-strip').onclick = (event) => {
    const hit = event.target.closest('[data-remove], [data-edit], [data-add-slot], [data-add-support]');
    if (!hit) return;
    if (hit.dataset.remove) return removeMember(hit.dataset.remove);
    if (hit.dataset.edit) { editing = hit.dataset.edit; pickingSupport = false; return setEditor(true, '#toggle'); }
    pickingSupport = 'addSupport' in hit.dataset;
    setEditor(true, '#roster-search');
  };
  roster.onclick = (event) => {
    const quick = event.target.closest('.roster-quick'), item = event.target.closest('.roster-item');
    if (quick) {
      const id = quick.dataset.quick;
      if (pickingSupport) setSupport(supportId === id ? "" : id);
      else if (chosen.has(id) || supportId === id) removeMember(id);
      else addOperator(id);
    } else if (item) {
      editing = item.dataset.id;
      renderPrep();
      // In one column the operator's panel is below the list, so go to it.
      if (matchMedia('(max-width: 860px)').matches) setEditor(true, '#toggle');
    }
    else if (event.target.closest('#show-unowned')) { rosterFilter.owned = false; filterRoster(); document.querySelector('#roster-search').focus(); }
    else if (event.target.closest('#reset-filters')) {
      rosterQuery = document.querySelector('#roster-search').value = '';
      for (const set of [rosterFilter.professions, rosterFilter.branches, rosterFilter.rarities, rosterFilter.positions]) set.clear();
      rosterFilter.inSquad = rosterFilter.owned = false;
      filterRoster();
      document.querySelector('#roster-search').focus();
    }
  };
  section.querySelector('.roster-tools').onclick = (event) => {
    const chip = event.target.closest('.filter-chip');
    if (!chip) return;
    const toggle = (set, value) => set.has(value) ? set.delete(value) : set.add(value);
    if ('allClasses' in chip.dataset) rosterFilter.professions.clear();
    else if (chip.dataset.profession) toggle(rosterFilter.professions, chip.dataset.profession);
    else if (chip.dataset.branch) toggle(rosterFilter.branches, chip.dataset.branch);
    else if (chip.dataset.rarity) toggle(rosterFilter.rarities, Number(chip.dataset.rarity));
    else if (chip.dataset.position) toggle(rosterFilter.positions, chip.dataset.position);
    else if ('owned' in chip.dataset) {
      // Without an account there is nothing to show, so the filter offers the import instead.
      if (!account) return document.querySelector('#account-open').click();
      rosterFilter.owned = !rosterFilter.owned;
    } else rosterFilter.inSquad = !rosterFilter.inSquad;
    // A branch filter goes when its class does.
    for (const id of rosterFilter.branches) if (!rosterFilter.professions.has(branches[id]?.profession)) rosterFilter.branches.delete(id);
    filterRoster();
  };
  section.querySelector('.detail-panel').onclick = (event) => {
    const choice = event.target.closest('.skill-choice');
    const select = choice && document.querySelector(choice.parentElement.dataset.skillTarget);
    if (!select || select.value === choice.dataset.skill) return;
    select.value = choice.dataset.skill;
    select.dispatchEvent(new Event('change', { bubbles: true }));
  };
  document.querySelector('#pick-cancel').onclick = () => { pickingSupport = false; renderPrep(); };
  section.onkeydown = (event) => { if (event.key === 'Escape' && pickingSupport) { pickingSupport = false; renderPrep(); } };
  document.querySelector("#support").addEventListener("change", e => setSupport(e.target.value));
  const search = document.querySelector("#roster-search");
  search.addEventListener("input", (e) => {
    rosterQuery = e.target.value;
    filterRoster();
    roster.scrollTop = 0;
  });
  const sort = document.querySelector('#roster-sort');
  sort.value = rosterSort;
  sort.onchange = () => { rosterSort = sort.value; filterRoster(); roster.scrollTop = 0; };
  search.onkeydown = event => {
    const first = roster.querySelector('.roster-cell:not([hidden])');
    if (event.key === 'Enter' && rosterQuery.trim() && first) {
      event.preventDefault();
      const id = editing = first.dataset.cell;
      if (pickingSupport) setSupport(id); else if (chosen.has(id) || supportId === id) renderPrep(); else addOperator(id);
      // The next name can be typed straight away.
      search.select();
    } else if (event.key === 'Escape' && rosterQuery) { event.stopPropagation(); search.value = rosterQuery = ''; filterRoster(); }
    else if (event.key === 'ArrowDown' && first) { event.preventDefault(); first.firstElementChild.focus(); }
  };
  // Arrow keys walk the roster; a letter typed on it goes to the search.
  roster.onkeydown = event => {
    if (event.metaKey || event.ctrlKey || event.altKey) return;
    const move = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[event.key], item = event.target.closest('.roster-item, .roster-quick');
    if (move && item) {
      event.preventDefault();
      const items = [...roster.querySelectorAll('.roster-item:not([hidden])')], to = neighbour(items, item.parentElement.firstElementChild, move);
      (to ?? (event.key === 'ArrowUp' ? search : null))?.focus();
    } else if (event.key.length === 1 && /[\p{L}\p{N}]/u.test(event.key)) { search.focus(); search.select(); }
  };
  bindAccount();
  // Operator review snapshots open directly on the supplied roster.
  setEditor(editorOpen || operatorSnapshot);
}
function filterRoster() {
  const list = document.querySelector('#roster');
  if (!list.firstChild) return;
  const filter = { text: rosterQuery, professions: [...rosterFilter.professions], branches: [...rosterFilter.branches], rarities: [...rosterFilter.rarities], positions: [...rosterFilter.positions] };
  const labels = op => `${classNames[op.profession] ?? op.profession} ${branchName(op)}`;
  const cells = new Map([...list.querySelectorAll('.roster-cell')].map(cell => [cell.dataset.cell, cell]));
  // Cells move only when the order itself changes, so adding someone never reshuffles the list.
  const ordered = sortRoster(ops, { sort: rosterSort, score: searchText(rosterQuery) ? op => searchScore(op, rosterQuery, labels(op)) : undefined, build: op => builds[op.id] });
  const key = ordered.map(op => op.id).join();
  if (key !== rosterOrdered) {
    const focused = list.contains(document.activeElement) ? document.activeElement : null, top = list.scrollTop;
    list.prepend(...ordered.map(op => cells.get(op.id)));
    rosterOrdered = key; list.scrollTop = top; focused?.focus({ preventScroll: true });
  }
  let count = 0, unowned = 0;
  for (const op of ordered) {
    const cell = cells.get(op.id);
    const matches = (!rosterFilter.inSquad || chosen.has(op.id) || supportId === op.id) && rosterMatches(op, { ...filter, className: labels(op) });
    const shown = matches && (!rosterFilter.owned || owned(op.id) || pickingSupport);
    if (matches && !shown) unowned++;
    cell.hidden = cell.firstElementChild.hidden = !shown;
    cell.classList.toggle('first-match', shown && !count && !!searchText(rosterQuery));
    if (shown) count++;
  }
  const empty = list.querySelector('.roster-empty');
  empty.hidden = !!count;
  empty.firstElementChild.textContent = unowned ? TEXT.noOwned(unowned) : TEXT.noMatches;
  empty.querySelector('#show-unowned').hidden = !unowned;
  document.querySelector('#roster-count').innerHTML = TEXT.shown(count);
  drawBranches();
  const on = { profession: rosterFilter.professions, branch: rosterFilter.branches, position: rosterFilter.positions };
  for (const chip of document.querySelectorAll('.roster-tools .filter-chip')) {
    const [kind, value] = Object.entries(chip.dataset)[0];
    chip.setAttribute('aria-pressed', String(kind === 'allClasses' ? !rosterFilter.professions.size : kind === 'rarity' ? rosterFilter.rarities.has(Number(value))
      : kind === 'owned' ? rosterFilter.owned : kind === 'inSquad' ? rosterFilter.inSquad : on[kind].has(value)));
  }
}
/** The branches of the chosen classes. Redrawn only when the classes change, so a pressed chip keeps its focus. */
function drawBranches() {
  const row = document.querySelector('#branch-row'), key = [...rosterFilter.professions].sort().join();
  if (row.dataset.classes === key) return;
  row.dataset.classes = key;
  const present = new Set(ops.map(op => op.subProfessionId));
  row.innerHTML = branchChipsHtml(Object.entries(branches).filter(([id, b]) => rosterFilter.professions.has(b.profession) && present.has(id))
    .sort((a, b) => a[1].name < b[1].name ? -1 : 1).map(([id, b]) => ({ id, name: b.name, icon: branchIcon(id) })));
  row.hidden = !rosterFilter.professions.size;
}
const sameLevels = (a, b) => ['elite', 'level', 'potential', 'trust', 'skillRank'].every(key => a[key] === b[key]);
/** The two builds an operator can jump to, with the skill now chosen where the level has it. Owned operators only: anyone else already starts at the highest level. */
function levelPresets(op, skillId) {
  const entry = account?.operators[op.id];
  if (!entry) return null;
  const mine = accountBuild(op, entry), max = defaultBuild(op);
  if (skillId && availableSkills(op, mine.elite, mine.level).some(s => s.id === skillId)) Object.assign(mine, { skillId, skillRank: accountSkillRank(op, entry, skillId) });
  if (skillId) Object.assign(max, { skillId, skillRank: skillRankCap(op, skillId, max.elite) });
  return { account: mine, max };
}
let prepRevision = 0;
async function renderPrep() {
  const revision = ++prepRevision;
  const ids = [...chosen, ...(supportId ? [supportId] : [])];
  const strip = document.querySelector('#squad-strip');
  const held = strip.contains(document.activeElement) ? document.activeElement.dataset : null;
  strip.innerHTML = boardHtml(squadSlots({ chosen: [...chosen].filter(id => data.operators[id]), supportId, squadLimit, fixed: hasFixedSquad }), memberCard, { fixed: hasFixedSquad });
  if (held) (strip.querySelector(held.edit ? `[data-edit="${held.edit}"]` : 'addSupport' in held ? '[data-add-support]' : '[data-add-slot]')
    ?? strip.querySelector('[data-add-slot], [data-edit]') ?? document.querySelector('#edit-squad'))?.focus({ preventScroll: true });
  document.querySelector('#squad-count').textContent = hasFixedSquad ? '' : TEXT.count(chosen.size, operatorSlots) + (supportId ? ' ' + TEXT.withSupport : '');
  const startButton = document.querySelector('#start');
  const overLimit = !hasFixedSquad && ids.length > squadLimit;
  const limitError = TEXT.stageFull(squadLimit);
  const prepError = document.querySelector('#prep-error');
  if (overLimit) prepError.textContent = limitError;
  else if (prepError.textContent === limitError) prepError.textContent = '';
  startButton.disabled = loading || overLimit || (!hasFixedSquad && !chosen.size);
  if (!hasFixedSquad) document.querySelector('#clear-squad').disabled = !ids.length;
  flow.refresh();
  if (!document.querySelector('#squad-editor') || document.querySelector('#squad-editor').hidden) return;
  const focusId = document.activeElement?.id;
  for (const cell of document.querySelectorAll('#roster .roster-cell')) {
    const id = cell.dataset.cell;
    rosterState(cell, { name: data.operators[id].name, chosen: chosen.has(id), support: supportId === id, editing: editing === id, picking: pickingSupport, build: levelLabel(builds[id]), owned: owned(id) });
  }
  filterRoster();
  document.querySelector('#squad-editor').classList.toggle('picking-support', pickingSupport);
  document.querySelector('#pick-banner').hidden = !pickingSupport;
  const support = document.querySelector("#support");
  support.innerHTML =
    `<option value="">${TEXT.noSupport}</option>` +
    rosterOps
      .filter((o) => !chosen.has(o.id))
      .map(
        (o) => {
          const supportBuild = maxedSupport({ id: o.id, skillId: supportSkills[o.id] }, catalogue);
          const skillIndex = o.skills.findIndex((entry) => entry.id === supportBuild.skillId);
          return `<option value="${o.id}" ${supportId === o.id ? "selected" : ""}>${escape(o.name)} · E${supportBuild.elite} Lv${supportBuild.level} / ${skillIndex >= 0 ? `S${skillIndex + 1} ${rankLabel(supportBuild.skillRank)}` : "No skill"} / Pot${supportBuild.potential} / trust ${supportBuild.trust}%</option>`;
        },
      )
      .join("");
  const supportBuildElement = document.querySelector("#support-build");
  const supportOp = data.operators[supportId];
  supportBuildElement.innerHTML = (supportOp ? skillPickerHtml(skillChoices(supportOp, supportSkills[supportId], supportOp.skills), '#support-skill') : '') + (supportOp?.skills.length > 1
    ? `<label class="support sr-only">${TEXT.supportSkill}<select id="support-skill">${supportOp.skills.map((entry, index) => `<option value="${entry.id}" ${entry.id === supportSkills[supportId] ? "selected" : ""}>S${index + 1} · ${escape(operatorText.skillName(supportId, entry.id, entry.levels[0].name))} · ${rankLabel(skillRankCap(supportOp, entry.id, supportOp.phases.length - 1))}</option>`).join("")}</select></label>` : "");
  supportBuildElement.querySelector("#support-skill")?.addEventListener("change", (e) => {
    supportSkills[supportId] = e.target.value;
    squadChanged();
  });
  if (data.operators[editing].summaryOnly) {
    document.querySelector('#build').textContent = 'Loading operator…';
    try { await operatorLibrary.ensureOperators([editing]); }
    catch (error) {
      if (revision !== prepRevision || !document.querySelector('#build')) return;
      document.querySelector('#prep-error').textContent = `Could not load ${data.operators[editing].name}. Check your connection and retry.`;
      document.querySelector('#build').innerHTML = '<button id="retry-operator">Retry loading operator</button>';
      document.querySelector('#retry-operator').onclick = renderPrep;
      return;
    }
    if (revision !== prepRevision || !document.querySelector('#build')) return;
    const loadError = `Could not load ${data.operators[editing].name}. Check your connection and retry.`;
    if (document.querySelector('#prep-error').textContent === loadError) document.querySelector('#prep-error').textContent = '';
  }
  const op = data.operators[editing], b = builds[editing], isSupport = supportId === editing,
    available = availableSkills(op, b.elite, b.level),
    skill = op.skills.find(entry => entry.id === b.skillId)?.levels[b.skillRank - 1],
    mine = account?.operators[op.id], presets = levelPresets(op, b.skillId);
  document.querySelector("#build").innerHTML =
    `${buildHeadingHtml(op, { icon: icon(op), art: artwork(op), className: classNames[op.profession], branch: branchName(op), chosen: chosen.has(editing), support: isSupport, canSupport: true, owned: owned(op.id), presets: presets && Object.fromEntries(Object.entries(presets).map(([id, build]) => [id, sameLevels(build, b)])) })}${op.sourceChannel === 'cn' && !operatorText.has(op.id) ? `<p class="help">CN source · ${escape(op.sourceName)} · Original Chinese skill text</p>` : ''}${isSupport ? '' : `${skillPickerHtml(skillChoices(op, b.skillId, available), '#skillId')}<div class="build-form">
 <label>Elite<select id="elite" ${op.phases.length === 1 ? "disabled" : ""}>${op.phases.map((p, elite) => `<option value="${elite}" ${b.elite === elite ? "selected" : ""}>E${elite}</option>`).join("")}</select></label>
 <label>Level<input id="level" type="number" min="1" max="${op.phases[b.elite].maxLevel}" value="${b.level}"></label>
 <label class="sr-only">Skill<select id="skillId" ${available.length < 2 ? "disabled" : ""}>${available.length ? available.map((entry) => `<option value="${entry.id}" ${entry.id === b.skillId ? "selected" : ""}>S${op.skills.indexOf(entry) + 1} · ${escape(operatorText.skillName(op.id, entry.id, entry.levels[0].name))}</option>`).join("") : '<option value="">No skill</option>'}</select></label>
 <label>Skill rank<select id="skillRank" ${skill ? "" : "disabled"}>${skill ? Array.from({ length: skillRankCap(op, b.skillId, b.elite) }, (_, i) => `<option value="${i + 1}" ${i + 1 === b.skillRank ? "selected" : ""}>${rankLabel(i + 1)}</option>`).join("") : '<option value="">No skill</option>'}</select></label>
 <label>Potential<input id="potential" type="number" min="1" max="${catalogue[op.id].maxPotential}" value="${b.potential}"></label>
 <label>Trust %<input id="trust" type="number" min="0" max="200" value="${b.trust}"></label></div><p class="help" style="margin-top:12px">${skill ? `${escape(operatorText.skillName(op.id, b.skillId, skill.name))} · ${skill.skillType === "MANUAL" ? "Manual activation" : skill.skillType === "AUTO" ? "Auto activation" : "Passive"}` : "This operator has no skills."}</p>`}`;
  document.querySelector("#toggle").onclick = () => chosen.has(editing) ? removeMember(editing) : addOperator(editing);
  document.querySelector("#as-support").onclick = () => setSupport(isSupport ? "" : editing);
  for (const button of document.querySelectorAll('#build [data-preset]')) button.onclick = () => { builds[op.id] = presets[button.dataset.preset]; squadChanged(); };
  for (const field of isSupport ? [] : ["elite", "level", "skillId", "skillRank", "potential", "trust"])
    document.querySelector("#" + field).onchange = (e) => {
      const previous = { ...b },
        value = field === "skillId" ? e.target.value : Number(e.target.value);
      b[field] = value;
      if (field === "elite") {
        b.level = Math.min(b.level, op.phases[value]?.maxLevel ?? 1);
      }
      if (["elite", "level", "skillId"].includes(field) && op.skills.length) {
        const unlocked = availableSkills(op, b.elite, b.level);
        if (!unlocked.some((entry) => entry.id === b.skillId)) b.skillId = unlocked[0]?.id ?? null;
        // Another skill of an owned operator has its own rank, not the last one's.
        const rank = field === "skillId" && mine && sameLevels(presets.account, previous) ? accountSkillRank(op, mine, b.skillId, b.elite) : b.skillRank ?? 1;
        b.skillRank = b.skillId ? Math.min(rank, skillRankCap(op, b.skillId, b.elite)) : null;
      }
      try {
        recordFor(b, data);
        squadChanged();
      } catch (err) {
        Object.assign(b, previous);
        document.querySelector("#prep-error").textContent = err.message;
        renderPrep();
      }
    };
  startButton.disabled = loading || overLimit || (!hasFixedSquad && !chosen.size);
  if (focusId && document.activeElement?.id !== focusId) document.getElementById(focusId)?.focus({ preventScroll: true });
}
let rendererModule;
async function loadRenderer() {
  async function script(src) {
    await new Promise((resolve, reject) => {
      const element = document.createElement('script');
      element.src = src; element.onload = resolve;
      element.onerror = () => { element.remove(); reject(Error('Cannot load battlefield graphics. Retry to reconnect.')); };
      document.head.append(element);
    });
  }
  rendererModule ??= (async () => {
    if (!globalThis.PIXI) await script(`${SITE_BASE}/vendor/pixi.min.js`);
    if (!globalThis.PIXI.spine) await script(`${SITE_BASE}/vendor/pixi-spine.js`);
    return (await import('./renderer.js')).StageRenderer;
  })().catch(error => { rendererModule = null; throw error; });
  return rendererModule;
}
function needsRotation() {
  return requiresLandscape({ width: window.innerWidth, height: window.innerHeight });
}
// The last run of a stage stays in this browser, with the squad it was played with. Contracts and optional conditions
// change the stage, so each choice has its own.
const RUN_KEY = 'arkpedia.simulator.run';
const runStage = () => [activeStage.id, data.stage.contractsChosen?.ids ?? [], data.stage.strategicChosen ?? []];
function savedRun() {
  try {
    const saved = JSON.parse(localStorage.getItem(RUN_KEY));
    return JSON.stringify(saved?.stage) === JSON.stringify(runStage()) && saved.selection?.operators?.every(build => data.operators[build.id]) ? saved : null;
  } catch { return null; }
}
/** Keeps the run on screen for later; one without a command, or one still being replayed, is not worth it. */
function keepRun() {
  if (!battleRun?.log.length || battleRun.following) return;
  const run = battleRun.record();
  // A replay left without doing anything new is only the beginning of the run it came from, which is worth more.
  if (earlierRun?.seed === run.seed && run.end <= earlierRun.end && run.log.every((entry, i) => JSON.stringify(entry) === JSON.stringify(earlierRun.log[i]))) return;
  earlierRun = { ...run, result: runResult() };
  try { localStorage.setItem(RUN_KEY, JSON.stringify({ stage: runStage(), selection, run: earlierRun })); } catch { /* It can still be replayed in this visit. */ }
}
const runResult = () => [battle.killed, battle.leakedCount, battle.life];
/** Enters the battle; `saved` is an earlier run to play again. */
async function start(saved = null) {
  if (loading) return;
  if (needsRotation()) {
    app.inert = true;
    orientationGate.hidden = false;
    orientationGate.querySelector("h2").focus();
    return;
  }
  loading = true;
  const lobby = document.querySelector('.mission-layout');
  lobby.inert = true;
  const startButton = document.querySelector('#start');
  const startLabel = startButton.innerHTML;
  startButton.disabled = true;
  startButton.textContent = 'Opening…';
  const status = document.querySelector("#prep-error");
  status.textContent = "Preparing battlefield…";
  try {
    const [StageRenderer] = await Promise.all([loadRenderer(), loadBattleRuntime()]);
    selection = saved ? saved.selection : {
      operators: [...chosen].map((id) => builds[id]),
      support: supportId
        ? { id: supportId, skillId: supportSkills[supportId] }
        : null,
    };
    if (data.stage.mode && !saved) selection.modeRules = validateStageModeRules(data.stage, Object.fromEntries(
      [...document.querySelectorAll('[data-mode-rule]')].map(input => [input.dataset.modeRule, input.value === '' ? NaN : Number(input.value)])));
    const battleIds = await operatorLibrary.prepareBattle(selection);
    const [operators, enemies, devices] = await Promise.all([prepareRegularOperatorRuntime(battleIds), prepareRegularEnemyRuntime(data.enemies), prepareRegularDeviceRuntime(data.stage)]);
    operatorRuntime = operators; enemyRuntime = enemies.runtime; deviceRuntime = devices;
    data.enemies = enemies.records;
    const follow = saved && parseRun(saved.run);
    if (saved && !follow) throw Error(REPLAY.unreadable);
    earlierRun = follow && { ...follow, result: saved.run.result };
    openRun({ seed: follow?.seed ?? Date.now(), follow: earlierRun });
    seeking = replayNotice = null;
    selected = null;
    selectedToken = null;
    pending = null;
    inspectingDeployed = false;
    speed = 1;
    showRoutes = false;
    workspace = document.createElement("section");
    workspace.className = "workspace";
    workspace.setAttribute("aria-label", "Battle workspace");
    workspace.innerHTML = `<div class="battle-content"><div class="board battle-board" id="battle-board">
      <header class="battle-header">
        <button id="settings" aria-label="Battle settings" aria-expanded="false" aria-controls="battle-settings">⚙</button>
        <div class="battle-settings" id="battle-settings" hidden><p>${escape(data.stage.code)} · ${escape(data.stage.name)}</p><button id="restart">Restart</button><button id="replay-earlier" hidden>${REPLAY.earlier}</button><button id="stage-effects" aria-pressed="true" hidden>Stage effects: on</button><button id="exit">Back to squad</button></div>
        <p class="battle-brand"><b>ARKPEDIA</b><span>Fan-made, unofficial</span></p>
        <div class="battle-controls"><button id="replay" aria-label="${REPLAY.open}" title="${REPLAY.open}"><span aria-hidden="true">↺</span></button><button id="routes" aria-pressed="false">Paths</button><button id="damage" aria-expanded="false" aria-controls="damage-panel">Damage</button><button id="speed" aria-label="Battle speed">1×</button><button id="pause" aria-label="Start"><span aria-hidden="true">▶</span></button></div>
      </header>
      ${battleReadouts()}<span class="simulation-label"><b class="brand-short">ARKPEDIA fan-made · </b>${escape(data.stage.code)} · <span id="battle-time" aria-label="Battle time"></span><span id="objective-clock" hidden></span><span id="stage-note" hidden></span></span><span class="pause-label" id="paused-label" hidden>Paused</span>
      <aside class="command" id="command" aria-label="Selected operator" hidden></aside>
      <div class="field-command" id="field-command" aria-label="Operator actions" hidden></div>
      <button class="facing-cancel" id="facing-cancel" hidden><span aria-hidden="true">×</span>Cancel</button>
      <span class="loading-note" id="loading-note" role="status" hidden></span>
      <span class="aim-hint" id="aim-hint" hidden>Drag back to centre to cancel</span>
      <div class="token-strip" id="token-strip" aria-label="Deployable tokens" hidden></div>
      <div class="deployment-wrap"><button id="shelf-left" aria-label="Scroll operators left">‹</button><div class="deployment" id="deployment"></div><button id="shelf-right" aria-label="Scroll operators right">›</button><div class="shelf-track" aria-hidden="true"><span></span></div></div>
      <p class="status-note" id="battle-message" role="status" aria-live="polite"></p>
      </div></div>`;
    workspace.append(orientationGate);
    document.body.append(workspace);
    const board = workspace.querySelector("#battle-board");
    damagePanel = createDamagePanel(board, Object.fromEntries(ops.map(op => [op.id, op.name])));
    workspace.querySelector('#damage').onclick = event => {
      damagePanel.toggle(event.currentTarget);
      damagePanel.update(metrics.read());
    };
    const sizes = densities(devicePixelRatio);
    density = Math.min(density, sizes.length - 1);
    shelfMeasured = null;
    renderer = new StageRenderer(board, data, (row, col) => {
      if (suppressTileClick) { suppressTileClick = false; return; }
      if (closeBattleSettings()) return;
      pick(row, col);
    }, { density: sizes[density] });
    frameCare = new FrameCare(sizes, size => { density = sizes.indexOf(size); renderer?.setDensity(size); }, density);
    workCare = new WorkCare(light => { if (renderer) renderer.light = light; });
    renderer.enemyName = operatorText.enemyName;
    workspace.querySelector("#battle-settings p").after(renderer.artStatus);
    // Only a stage that has fires, rain or the like offers to switch them off.
    renderer.onStageEffects = effects => {
      const button = workspace?.querySelector('#stage-effects');
      if (!effects || !button) return;
      const show = () => { button.textContent = `Stage effects: ${effects.shown ? 'on' : 'off'}`; button.setAttribute('aria-pressed', String(effects.shown)); };
      button.hidden = false; show();
      button.onclick = () => { effects.shown = !effects.shown; show(); };
    };
    const loadingRenderer = renderer;
    const modelsReady = operatorLibrary.ensureModels(battleIds).then(() => {
      if (!loadingRenderer.destroyed) return loadingRenderer.preload(battleIds, () => {});
    });
    // Story battles stream chibis behind visible markers. Archived reviews
    // inspect native animations immediately after deployment.
    const note = workspace.querySelector('#loading-note'), say = text => { note.textContent = text; note.hidden = !text; };
    say('Loading stage artwork…');
    void renderer.artReady.then(() => { say('Loading units…'); return modelsReady; }).catch(() => {}).then(() => say(''));
    if (operatorReview) await modelsReady;
    else void modelsReady.catch((error) => console.error('chibi preload failed', error));
    renderer.controls.inert = false;
    const picker = document.createElement("div");
    picker.className = "facing-picker";
    picker.hidden = true;
    picker.innerHTML = `<svg aria-hidden="true" viewBox="-100 -100 200 200"><path class="facing-frame" d="M0 -92L92 0L0 92L-92 0Z"/>${[
      ["UP", "M0 -88L42 -42L0 -22L-42 -42Z"],
      ["RIGHT", "M88 0L42 42L22 0L42 -42Z"],
      ["DOWN", "M0 88L-42 42L0 22L42 42Z"],
      ["LEFT", "M-88 0L-42 -42L-22 0L-42 42Z"],
    ]
      .map(([dir, path]) => `<path data-cone="${dir}" d="${path}"/>`)
      .join("")}</svg>
    ${[
      ["UP", "↑"],
      ["RIGHT", "→"],
      ["DOWN", "↓"],
      ["LEFT", "←"],
    ]
      .map(
        ([dir, glyph]) =>
          `<button data-facing="${dir}" aria-label="Deploy facing ${dir.toLowerCase()}">${glyph}</button>`,
      )
      .join("")}
    <button class="facing-handle" aria-label="Drag from here to choose deployment direction"><span aria-hidden="true">◇</span></button>`;
    board.append(picker);
    for (const button of picker.querySelectorAll("[data-facing]")) {
      button.onfocus = () => {
        if (pending) {
          pending.dir = button.dataset.facing;
          drawHud();
        }
      };
      button.onclick = () => confirmFacing(button.dataset.facing);
    }
    const handle = picker.querySelector(".facing-handle");
    // The portrait drop only opens this picker. A NEW gesture from its centre
    // previews facing, and only its release can confirm deployment.
    handle.onpointerdown = (e) => {
      if (!pending || e.button !== 0) return;
      e.preventDefault();
      e.stopPropagation();
      aimPointer = { id: e.pointerId, x: e.clientX, y: e.clientY };
      pending.dir = null;
      handle.setPointerCapture(e.pointerId);
      drawHud();
    };
    handle.onpointermove = (e) => {
      if (!pending || aimPointer?.id !== e.pointerId) return;
      const dir = swipeFacing({ x: e.clientX, y: e.clientY }, aimPointer);
      if (pending.dir !== dir) {
        pending.dir = dir;
        drawHud();
      }
    };
    handle.onpointerup = (e) => {
      if (aimPointer?.id !== e.pointerId) return;
      e.preventDefault();
      e.stopPropagation();
      const dir = swipeFacing({ x: e.clientX, y: e.clientY }, aimPointer);
      aimPointer = null;
      if (handle.hasPointerCapture(e.pointerId))
        handle.releasePointerCapture(e.pointerId);
      if (dir) confirmFacing(dir);
      else {
        if (pending) pending.dir = null;
        drawHud();
      }
    };
    const cancelAim = () => {
      if (!aimPointer) return;
      aimPointer = null;
      if (pending) pending.dir = null;
      drawHud();
    };
    handle.onpointercancel = handle.onlostpointercapture = cancelAim;
    // Click placement remains available outside the picker; it never confirms facing.
    board.onpointerup = (e) => {
      // A tap on the field closes the settings menu first, without also picking a tile (suppress its click too).
      if (!e.target.closest(".battle-settings, #settings") && closeBattleSettings()) {
        suppressTileClick = true;
        setTimeout(() => { suppressTileClick = false; }, 0);
        return;
      }
      if (pending || e.target.closest("button, .command, .battle-settings, .deployment-wrap, .damage-panel")) return;
      const tile = renderer.pickAt(e.clientX, e.clientY);
      if (tile) pick(tile.row, tile.col);
    };
    renderer.onLayout = layoutFacing;
    workspace.querySelector("#settings").onclick = e => {
      const menu = workspace.querySelector("#battle-settings");
      menu.hidden = !menu.hidden;
      e.currentTarget.setAttribute("aria-expanded", String(!menu.hidden));
    };
    workspace.querySelector("#facing-cancel").onclick = () => { cancelPlacement(); drawHud(); };
    workspace.querySelector("#deployment").addEventListener("scroll", updateShelfTrack);
    workspace.querySelector("#routes").onclick = (e) => {
      showRoutes = !showRoutes;
      e.currentTarget.setAttribute("aria-pressed", String(showRoutes));
      e.currentTarget.classList.toggle("active", showRoutes);
      drawHud();
    };
    workspace.querySelector("#pause").onclick = () => {
      if (landscapeRequired) return;
      paused = !paused;
      drawHud();
    };
    workspace.querySelector("#speed").onclick = () => {
      speed = speed === 1 ? 2 : 1;
      drawHud();
    };
    replayBar = createReplayBar({ names: id => data.operators[id]?.name, dt: battle.dt, seek: seekTo,
      play: () => { if (!seeking && !battle.finished) { paused = true; leaveReplay(); drawHud(); workspace.querySelector('#pause').focus(); } },
      close: () => { if (!seeking) seekTo(battleRun.follow.end, false, true); } });
    workspace.querySelector('.deployment-wrap').prepend(replayBar.element);
    workspace.querySelector('#replay').onclick = () => { if (replayBar.element.hidden) openReplay(); };
    workspace.querySelector('#replay-earlier').onclick = () => {
      closeBattleSettings();
      cancelPlacement();
      openRun({ seed: earlierRun.seed, follow: earlierRun });
      showRebuilt();
      replayBar.show(earlierRun);
      drawHud();
    };
    if (battleRun.following) replayBar.show(battleRun.follow);
    workspace.querySelector("#restart").onclick = restart;
    workspace.querySelector("#exit").onclick = exit;
    workspace.querySelector("#shelf-left").onclick = () =>
      workspace
        .querySelector("#deployment")
        .scrollBy({ left: -180, behavior: "smooth" });
    workspace.querySelector("#shelf-right").onclick = () =>
      workspace
        .querySelector("#deployment")
        .scrollBy({ left: 180, behavior: "smooth" });
    viewport = "fullscreen-workspace";
    battle.setViewport(landscapeRequired ? "preview" : viewport);
    paused = true;
    accumulator = 0;
    app.inert = true;
    app.hidden = true;
    // An optional browser fullscreen request may remain pending. The battle
    // workspace is ready now; do not keep preparation locked behind that API.
    if (!needsRotation() && window.matchMedia("(min-width: 761px)").matches && window.self === window.top)
      void requestBattleFullscreen(workspace, battle);
    battle.setViewport(landscapeRequired ? "preview" : viewport);
    syncOrientation();
    renderer.resize();
    last = performance.now();
    drawHud();
    if (!landscapeRequired) {
      animationFrame = requestAnimationFrame(tick);
      workspace.querySelector("#pause").focus();
    }
  } catch (error) {
    cancelAnimationFrame(animationFrame);
    if (workspace) {
      renderer?.destroy(); renderer = null;
      closeOrientationGate();
      landscapeRequired = false;
      workspace.remove(); workspace = null;
      app.hidden = false; app.inert = false;
      battle = battleRun = replayBar = null; metrics?.dispose(); metrics = null; damagePanel = null;
    }
    // Code of a battle that did not arrive (no connection, or a newer release has replaced it) comes only with a new page.
    if (/dynamically imported module|importing a module script/i.test(error.message)) {
      const reload = Object.assign(document.createElement('button'), { type: 'button', textContent: 'Reload the page', onclick: () => location.reload() });
      status.replaceChildren('The battle could not be loaded, or the simulator was updated. Your squad is kept. ', reload);
    } else status.textContent = "Could not start: " + error.message;
    status.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    console.error(error);
  } finally {
    loading = false;
    lobby.inert = false;
    startButton.innerHTML = startLabel;
    if (!workspace) startButton.disabled = false;
  }
}
async function requestBattleFullscreen(openedWorkspace, openedBattle) {
  try { await openedWorkspace.requestFullscreen?.(); } catch {}
  // Leaving or restarting while permission is pending invalidates this result.
  if (workspace !== openedWorkspace || battle !== openedBattle) return;
  if (document.fullscreenElement === openedWorkspace) viewport = "native-fullscreen";
  openedBattle.setViewport(landscapeRequired ? "preview" : viewport);
  syncOrientation(); renderer.resize(); drawHud();
}
function restart() {
  damagePanel.close();
  cancelPlacement();
  replayBar.hide();
  keepRun();
  openRun({ seed: Date.now() });
  showRebuilt();
  workspace.querySelector("#battle-settings").hidden = true;
  workspace.querySelector("#settings").setAttribute('aria-expanded', 'false');
  drawHud();
  workspace.querySelector("#pause").focus();
}
async function exit() {
  cancelAnimationFrame(animationFrame);
  paused = true;
  metrics?.dispose();
  if (!battle.finished) keepRun();
  seeking = null;
  battle?.setViewport("preview");
  viewport = "preview";
  if (document.fullscreenElement)
    await document.exitFullscreen().catch(() => {});
  cancelPlacement();
  renderer.destroy();
  renderer = null;
  closeOrientationGate();
  workspace.remove();
  app.inert = false;
  app.hidden = false;
  workspace = null;
  metrics = null;
  damagePanel = null;
  landscapeRequired = false;
  battle = battleRun = replayBar = null;
  selected = null;
  selectedToken = null;
  pending = null;
  // The squad is what shows now, whatever step the battle was entered from or Back led to meanwhile.
  if (location.hash !== '#squad') history.replaceState(null, '', '#squad');
  inspectingDeployed = false;
  prep();
  document.querySelector("#start").focus();
}
/** Puts a new battle on screen, following a recorded run when there is one. */
function openRun(options) {
  metrics?.dispose();
  battleRun = new BattleRun(seed => new StandardBattle(data, selection, { nativeCombat: true, seed, operatorRuntime, enemyRuntime, deviceRuntime }), options);
  battle = battleRun.battle;
  metrics = createBattleMetrics(battle);
}
/** Clears what was drawn of the battle that a new one replaces, which waits for the player. */
function showRebuilt(underWay) {
  battle.setViewport(landscapeRequired ? "preview" : viewport);
  seeking = null;
  paused = true;
  accumulator = 0;
  selected = selectedToken = pending = null;
  inspectingDeployed = false;
  battleError = "";
  workspace.querySelector("#deployment").innerHTML = "";
  workspace.querySelector(".result")?.remove();
  renderer.clear(underWay);
}
/** Opens the timeline of the run so far, paused where it stands. */
function openReplay() {
  if (landscapeRequired || seeking) return;
  cancelPlacement();
  if (!battle.finished) keepRun();
  replayBar.show(battleRun.review());
  battleRun.follow.result = runResult();
  paused = true;
  workspace.querySelector('.result')?.remove();
  drawHud();
}
/** Skips to a moment of the replayed run. Going back plays it again from the start, without drawing it. */
function seekTo(target, play = !paused, close = false) {
  if (!battleRun.following) return;
  cancelPlacement();
  let zones = seeking?.zones ?? renderer.zones;
  if (target < battleRun.tick) {
    openRun({ seed: battleRun.seed, follow: battleRun.follow });
    battle.setViewport(landscapeRequired ? 'preview' : viewport);
    zones = [];
  }
  paused = true;
  seeking = { target, play: play || seeking?.play, close, zones: [...zones ?? []] };
}
/** A slice of a skip: the ticks that fit in a frame. */
function continueSeek() {
  const until = performance.now() + 12, { target, play, close, zones } = seeking;
  const there = () => !battleRun.following || battleRun.tick >= target || battle.finished || battleRun.atEnd;
  while (!there() && performance.now() < until) {
    battleRun.step();
    // Only an area on the ground outlives its moment; the picture shows everything else as the battle stands.
    for (const event of battle.drainEvents()) { const zone = renderer.zoneOf(event, battle.time); if (zone) zones.push(zone); }
  }
  if (!there()) return replayBar.update(battleRun.tick, target);
  battleRun.catchUp();
  const broken = battleRun.broken;
  showRebuilt({ standing: true, zones: zones.filter(zone => zone.end > battle.time) });
  paused = !play || !!broken;
  followReplay();
  if (close && battleRun.following) leaveReplay('');
  drawHud();
}
/** Notices that the replay has come to its end, or could not go on. */
function followReplay() {
  if (replayBar.element.hidden) return;
  if (battleRun.broken) {
    const { tick, command, reason } = battleRun.broken;
    battleRun.broken = null;
    paused = true;
    leaveReplay(REPLAY.broken(clock(tick * battle.dt), replayBar.what([tick, 0, command]), reason));
  } else if (!battleRun.following) leaveReplay();
  else if (battleRun.atEnd) {
    paused = true;
    const { result } = battleRun.follow;
    if (result && String(result) !== String(runResult())) battleError = REPLAY.changed;
    else if (!battle.finished) battleError = REPLAY.ended;
  }
}
/** The player continues from what is on screen. The longer run it came from can still be opened again. */
function leaveReplay(message = REPLAY.from(clock(battle.time))) {
  battleRun.takeOver();
  replayBar.hide();
  // A replay can stop while Muelsyse's copy is being chosen: the player makes that choice.
  const copying = regularSummonCards(battle).find(card => flowingShapeDeck(card)?.copying && card.unit);
  if (copying && !copyFlow) {
    copyFlow = FlowingShapeCopyInteraction.resume(selectedRegularSummon(battle, copying.key), copyCommands(summonUnitId(copying.unit)));
    selected = summonUnitId(copying.unit);
  }
  battleError = message;
  replayNotice = { message, until: battle.time + 6 };
}
const copyCommands = id => command => battleRun.give({ ...command, id });
// During play, run accepted inputs at the controller's operation phase.
function submitBattleInput(operation) {
  if (seeking) return;
  const current = battle;
  const run = () => {
    if (battle !== current || current.finished) return;
    try { operation(battleRun); }
    catch (error) { battleError = error.message; }
    drawHud();
  };
  current.queuePlayerOperation(run);
  if (paused) current.drainPlayerOperations();
}
function pick(row, col) {
  if (!battle || battle.finished || landscapeRequired || seeking) return;
  if (copyFlow?.active) return;
  if (selectedToken) {
    const card = battle.stage.raw.tokens.find(t => t.unitId === selectedToken);
    if (card?.chooseFacing) {
      const error = battle.tokenPlacementError(selectedToken, row, col);
      if (error) battleError = error;
      else { pending = { kind: 'stage-supply', tokenId: selectedToken, row, col, dir: null }; battleError = ''; }
      drawHud(); return;
    }
    const token = selectedToken;
    submitBattleInput(run => {
      run.give({ do: 'supply', id: token, row, col });
      if (selectedToken === token) { selected = null; selectedToken = null; pending = null; }
      battleError = '';
    });
    drawHud();
    return;
  }
  battleError = "";
  // Lone Trail cw-p: a tap on an empty rail tile, with no card waiting to be placed, steers the Planetary Debris there
  // (Act25SideExtraManager). A card being placed keeps the tap for itself.
  const steering = battle.stageGravity?.steering, waiting = selectedEntry();
  if (steering?.isRail(row, col) && !battle.unitAt(row, col) && !(waiting && !waiting.unit)) {
    submitBattleInput(run => { run.give({ do: 'steer', row, col }); });
    selected = null; pending = null;
    drawHud();
    return;
  }
  // Owned devices can deliberately use the enemy targeting side (Stainless).
  const selectable = battle.units.filter(u => u.side === 'ally' || u.mem.regularSummonCard || u.mem.stageDeviceId || u.mem.stageSupplyId);
  // A firewall boss is an enemy: it stands where it is now, not on the tile it came in on.
  // The last boss is a giant: any tile of its body selects it.
  const inBody = (u) => { const a = u.hitArea; return !!a && Math.abs(col - (u.x + a.dx)) < a.w / 2 && Math.abs(row - (u.y + a.dy)) < a.h / 2 + .5; };
  const standsOn = (u) => u.mem.firewall ? Math.round(u.y) === row && Math.round(u.x) === col || inBody(u) : u.tileR === row && u.tileC === col;
  const occupied = selectable.find(
    (u) => u.alive && (u.deployed || u.mem.firewall) && standsOn(u),
  );
  // A card that goes onto a deployed operator (SilverAsh the Reignfrost's Eye in S3) is placed, not an inspect.
  const onto = selectedEntry();
  if (occupied && onto?.kind === 'summon' && onto.config.targetsAlly && !onto.unit) {
    const error = placementError(selected, row, col);
    if (error) battleError = error;
    else try {
      battleRun.give({ do: 'summon', id: selected, row, col });
      selected = null;
    } catch (e) { battleError = e.message; }
    pending = null;
    drawHud();
    return;
  }
  // A legal placement beats an inspect (an operator onto Nasti's platform).
  if (occupied && onto && !onto.unit && onto.kind !== 'summon' && !placementError(selected, row, col)) {
    pending = { row, col, dir: null };
    drawHud();
    return;
  }
  if (occupied) {
    selected = occupied.mem.stageSupplyId ?? occupied.mem.stageDeviceId ?? occupied.mem.stageManualDevice ?? (occupied.kind === 'token' || occupied.kind === 'device' && occupied.mem.regularSummonCard
      ? summonUnitId(occupied) : occupied.defId);
    pending = null;
    drawHud();
    return;
  }
  const entry = selectedEntry();
  if (entry && !entry.unit) {
    const error = placementError(selected, row, col);
    if (error) battleError = error;
    else if (entry.kind === 'summon' && !entry.config.chooseFacing) {
      try {
        battleRun.give({ do: 'summon', id: selected, row, col });
        selected = null;
      }
      catch (e) { battleError = e.message; }
      pending = null;
    } else pending = { row, col, dir: null };
  } else {
    const unit = selectable.find(
      (u) => u.alive && standsOn(u),
    );
    selected = unit?.mem.stageSupplyId ?? unit?.mem.stageDeviceId ?? unit?.mem.stageManualDevice ?? (unit?.kind === 'token' || unit?.kind === 'device' && unit.mem.regularSummonCard
      ? summonUnitId(unit) : unit?.defId ?? null);
    pending = null;
  }
  drawHud();
}
function summonDetails(entry) {
  const unit = entry.unit, raw = entry.record.stats, stats = unit?.s;
  const slots = unit?.deploymentSlotCost ?? entry.config.deploymentSlotCost;
  const ammunition = ammunitionHud(unit);
  const lifetime = unit?.skill.spec?.formCountdown ? skillHud(unit.skill) : null;
  const hp = unit?.hp ?? raw.maxHp, maxHp = stats?.maxHp ?? raw.maxHp;
  const numbers = [['ATK', stats?.atk ?? raw.atk], ['DEF', stats?.def ?? raw.def],
    ['RES', stats?.res ?? raw.magicResistance], ['Block', stats?.blockCnt ?? raw.blockCnt]];
  const point = unit?.mem.closurPoint;
  const palamute = entry.ownerId === 'char_4215_buddy' && entry.deck?.point?.unit === unit ? entry.deck.point : null;
  const recovery = palamute?.mode === 'rest'
    ? `<p class="sp-readout">Palamute recovering · ${Math.max(0, Math.ceil(palamute.recoverAt - battle.time))}s</p>`
    : palamute?.mode === 'born' ? '<p class="sp-readout">Palamute deploying</p>'
    : point?.mode === 'recharge'
    ? `<p class="sp-readout">Command center recovering · ${Math.max(0, Math.ceil(point.readyAt - battle.time))}s</p>`
    : point?.mode === 'born' ? '<p class="sp-readout">Command center activating</p>'
    : unit?.mem.crabMode && unit.mem.crabMode !== 'active'
    ? `<p class="sp-readout">Reinforcement recovering · ${Math.max(0,Math.ceil(unit.mem.crabReadyAt-battle.time))}s</p>`
    : unit && [0, 'warming'].includes(unit.mem.mitmMode)
      ? `<p class="sp-readout">Cherry-3 recovering · ${Math.max(0,Math.ceil(unit.mem.mitmReadyAt-battle.time))}s</p>` : '';
  const copyDeck = flowingShapeDeck(entry), copyHud = copyDeck && unit ? skillHud(unit.skill) : null;
  const copyDetails = copyHud ? `<section class="operator-skill"><div class="skill-copy"><h3>Copy an operator</h3>
    <div class="skill-tags"><span class="auto">Auto recovery</span><span class="manual">Manual activation</span></div>
    <p class="sp-readout">${escape(copyHud.text)}</p><div class="meter ${copyHud.state}"><span style="width:${copyHud.fraction * 100}%"></span></div>
    <p class="skill-description">Choose an undeployed squad operator, then choose Flowing Shape’s facing. The donor stays in your squad and costs no DP.</p></div></section>` : '';
  return `<p class="operator-build">${escape(data.operators[entry.ownerId].name)} · E${entry.record.arkpedia.elite} · Lv ${entry.record.arkpedia.level}</p>
    <dl class="operator-stats">${numbers.map(([label, value]) => `<div><dt>${label}</dt><dd>${Math.round(value)}</dd></div>`).join('')}</dl>
    <div class="hp-readout"><span>HP</span><strong>${Math.min(Math.ceil(hp), Math.round(maxHp))} / ${Math.round(maxHp)}</strong></div>
    <div class="meter hp"><span style="width:${Math.min(1, Math.max(0, hp / maxHp)) * 100}%"></span></div>
    <p class="sp-readout">${entry.stock} remaining · ${raw.cost} DP · ${slots} deployment slot${slots === 1 ? '' : 's'}</p>
    ${ammunition ? `<p class="sp-readout">${escape(ammunition.text)} collected</p>` : ''}${recovery}${lifetime ? `<p class="sp-readout">${escape(lifetime.text)}</p><div class="meter active"><span style="width:${lifetime.fraction * 100}%"></span></div>` : ''}<p class="skill-description">${entry.ownerId === 'char_003_kalts' ? 'Can be healed only by Kal’tsit. ' : entry.config.healFree ? 'Cannot receive ordinary healing. ' : ''}${entry.config.tacticalPoint ? 'Its tactical point stays in place while the reinforcement recovers. ' : ''}Leaves the field when its summoner is removed.</p>
    ${copyDeck ? copyDetails : unit && skillSourceFor(unit) !== unit
      ? operatorSkillDetails(battle.bench[entry.ownerId].build, skillSourceFor(unit))
      : unit && !unit.skill.noSkill && entry.record.skill ? operatorSkillDetails(battle.bench[entry.ownerId].build, unit,
        operatorText.skillLevel(entry.record.id, entry.record.skill.skillId, battle.bench[entry.ownerId].build.skillRank,
          data.tokens[entry.record.id].skills.find(s => s.id === entry.record.skill.skillId)
            ?.levels[battle.bench[entry.ownerId].build.skillRank - 1])) : ''}`;
}
function operatorDetails(build, unit) {
  const record = recordFor(build, data);
  const ammunition = ammunitionHud(unit);
  const stats = unit?.s;
  const hp = unit?.hp ?? record.stats.maxHp;
  const maxHp = stats?.maxHp ?? record.stats.maxHp;
  const numbers = [
    ["ATK", stats?.atk ?? record.stats.atk],
    ["DEF", stats?.def ?? record.stats.def],
    ["RES", stats?.res ?? record.stats.magicResistance],
    ["Block", stats?.blockCnt ?? record.stats.blockCnt],
  ];
  return `<p class="operator-build">E${build.elite} · Lv ${build.level}${selection.support?.id === build.id ? " · Support" : ""}</p>
    ${stageCardDeploymentBlocked(data.stage.rules, record) ? '<p class="notice">This operator’s class cannot deploy in this stage.</p>' : ''}
    <dl class="operator-stats">${numbers.map(([label, value]) => `<div><dt>${label}</dt><dd>${Math.round(value)}</dd></div>`).join("")}</dl>
    <div class="hp-readout"><span>HP</span><strong>${Math.min(Math.ceil(hp), Math.round(maxHp))} / ${Math.round(maxHp)}</strong></div>
    <div class="meter hp"><span style="width:${Math.min(1, Math.max(0, hp / maxHp)) * 100}%"></span></div>
    ${ammunition ? `<p class="sp-readout">${escape(ammunition.text)}</p>` : ''}${rangeDiagram(record.rangeGrid)}`;
}
function operatorSkillDetails(build, unit, tokenLevel = null) {
  const mana = battle?.operatorServices.marcilBenchMana(battle, build.id);
  const hud = unit ? skillHud(unit.skill) : mana ? { ...mana, state: 'charging' } : null;
  const level = tokenLevel ?? operatorText.skillLevel(build.id, build.skillId, build.skillRank,
    data.operators[build.id].skills.find((entry) => entry.id === build.skillId)?.levels[build.skillRank - 1]);
  const recovery = build.id === 'char_4141_marcil' ? 'Mana' : {
    INCREASE_WITH_TIME: "Auto recovery",
    INCREASE_WHEN_ATTACK: "Offensive recovery",
    INCREASE_WHEN_TAKEN_DAMAGE: "Defensive recovery",
  }[level?.spData.spType] || "Passive";
  return `${level ? `<section class="operator-skill"><img class="skill-icon" src="${skillIcon(build)}" alt=""><div class="skill-copy"><h3>${escape(level.name)} <small>${rankLabel(build.skillRank)}</small></h3>
    <div class="skill-tags">${level.skillType !== "PASSIVE" ? `<span class="${level.spData.spType === "INCREASE_WITH_TIME" ? "auto" : "manual"}">${recovery}</span>` : ""}<span class="${level.skillType === "AUTO" ? "auto" : "manual"}">${level.skillType === "AUTO" ? "Auto activation" : level.skillType === "MANUAL" ? "Manual activation" : "Passive"}</span>${level.duration > 0 ? `<span>${level.duration}s</span>` : ""}</div>
    ${hud || level.skillType !== "PASSIVE" ? `<p class="sp-readout">${hud?.text.replace(/ · (?:Auto|Manual) activation/g, "") || `${level.spData.initSp} / ${level.spData.spCost} SP on deployment`}</p>` : ""}
    ${hud ? `<div class="meter ${hud.state}"><span style="width:${hud.fraction * 100}%"></span></div>` : ""}
    <p class="skill-description">${skillDescription(level)}</p></div></section>` : ""}`;
}
function rangeDiagram(cells) {
  const positions = [[0, 0], ...cells];
  const rows = positions.map(p => p[0]), cols = positions.map(p => p[1]);
  const minR = Math.min(...rows), maxR = Math.max(...rows), minC = Math.min(...cols), maxC = Math.max(...cols);
  const keys = new Set(cells.map(p => p.join(',')));
  let html = '';
  for (let r = maxR; r >= minR; r--) for (let c = minC; c <= maxC; c++)
    html += `<i class="${r === 0 && c === 0 ? 'origin' : keys.has(`${r},${c}`) ? 'in-range' : ''}"></i>`;
  return `<div class="range-preview"><span class="range-grid" style="grid-template-columns:repeat(${maxC-minC+1},8px)" aria-hidden="true">${html}</span><small>Attack range</small></div>`;
}
function operatorTabContent(entry, unit) {
  if (entry.kind !== 'operator') return summonDetails(entry);
  const record = recordFor(entry.build, data);
  if (operatorTab === 'skill') return operatorSkillDetails(entry.build, unit) || '<p>No active skill.</p>';
  if (operatorTab === 'trait') return `<h3>${escape(classNames[record.profession] ?? record.profession)}</h3><p class="skill-description">${skillDescription(operatorText.passage(entry.id, { ...record.trait, description: record.trait?.overrideDescripton || record.trait?.description || data.operators[entry.id].description }))}</p>`;
  return record.talents.filter(t => !t.isHideTalent).map(t => operatorText.passage(entry.id, t)).map(t => `<h3>${escape(t.name)}</h3><p class="skill-description">${skillDescription(t)}</p>`).join('') || '<p>No talent unlocked at this build.</p>';
}
function updateShelfTrack() {
  const shelf = workspace?.querySelector('#deployment');
  if (!shelf) return;
  const track = workspace.querySelector('.shelf-track');
  track.hidden = shelf.scrollWidth <= shelf.clientWidth;
  const thumb = track.querySelector('span');
  thumb.style.width = `${100 * shelf.clientWidth / shelf.scrollWidth}%`;
  thumb.style.left = `${100 * shelf.scrollLeft / shelf.scrollWidth}%`;
  workspace.querySelector('#shelf-left').disabled = shelf.scrollLeft <= 1;
  workspace.querySelector('#shelf-right').disabled = shelf.scrollLeft + shelf.clientWidth >= shelf.scrollWidth - 1;
}
function drawHud() {
  if (!workspace || !battle) return;
  damagePanel.update(metrics.read());
  if (copyFlow && !copyFlow.active) {
    const old = selected;
    cancelPlacement();
    if (selectedEntry(old)?.unit) selected = old;
  }
  // A command of the player's ends the replay it was given in.
  if (!seeking && !replayBar.element.hidden && !battleRun.following && !battleRun.broken) { const chosen = selected; leaveReplay(); selected = chosen; }
  if (replayNotice && battle.time > replayNotice.until) { if (battleError === replayNotice.message) battleError = ''; replayNotice = null; }
  replayBar.update(battleRun.tick);
  workspace.querySelector('#replay').disabled = !battleRun.log.length || !replayBar.element.hidden;
  workspace.querySelector('#replay-earlier').hidden = !earlierRun;
  workspace.querySelector('.replay-play').disabled = battle.finished;
  workspace.classList.toggle('replaying', !replayBar.element.hidden);
  const reading = battleHud(battle, paused);
  const objectiveClock = workspace.querySelector('#objective-clock');
  objectiveClock.hidden = reading.deadline == null;
  objectiveClock.textContent = reading.deadline == null ? '' : ` · ${reading.deadline} left`;
  objectiveClock.setAttribute('aria-label', reading.deadline == null ? '' : `Defeat all enemies: ${reading.deadline} remaining`);
  // The ink event's printing: how long until the stamps drop.
  const chosen = data.stage.contractsChosen, contractNote = chosen ? `${chosen.ids.length} contract${chosen.ids.length === 1 ? '' : 's'}, risk ${chosen.score}` : null;
  const strategicNote = data.stage.strategicChosen?.length ? `Optional conditions ${strategicParam(data.stage.strategicChosen).toUpperCase().replace(',', ', ')}` : null;
  const stageNote = workspace.querySelector('#stage-note'), note = [contractNote, strategicNote, battle.stageInk?.status ?? null].filter(Boolean).join(' · ') || null;
  stageNote.hidden = note == null;
  stageNote.textContent = note == null ? '' : ` · ${note}`;
  for (const [id, value] of Object.entries({
    "enemy-count": reading.enemies,
    "life-count": reading.life,
    "dp-count": reading.dp,
    "dp-rate": reading.recoveryText,
    "battle-time": reading.time,
    "deployment-limit": `Unit Limit: ${reading.slots}`,
  })) workspace.querySelector("#" + id).textContent = value;
  workspace.querySelector("#enemy-reading").title = `Enemies resolved: ${reading.enemies} · ${battle.killed} defeated, ${battle.leakedCount} escaped`;
  // Il Siracusano's Blood Debt (arkpedia-stage-vgctrl.js): the controller's gauge, and Vengeance's countdown while it lasts.
  const debt = battle.stageVgctrl?.unit ? battle.stageVgctrl.status : null, debtPanel = workspace.querySelector("#blood-debt");
  debtPanel.hidden = !debt;
  if (debt) {
    const ratio = debt.active ? debt.remaining / battle.stageVgctrl.c.duration : debt.sp / debt.max;
    debtPanel.classList.toggle("active", debt.active);
    debtPanel.classList.toggle("warning", !debt.active && ratio >= 0.8);
    workspace.querySelector("#blood-debt-label").textContent = debt.active ? `Vengeance · ${Math.ceil(debt.remaining)}s` : `Blood Debt ${debt.sp}/${debt.max}`;
    debtPanel.querySelector(".blood-debt-bar span").style.transform = `scaleX(${Math.max(0, Math.min(1, ratio))})`;
    debtPanel.setAttribute("aria-valuemax", String(debt.max));
    debtPanel.setAttribute("aria-valuenow", String(debt.sp));
    debtPanel.setAttribute("aria-valuetext", debt.active ? `Vengeance, ${Math.ceil(debt.remaining)} seconds left: enemies ATK +20%, DEF +15%` : `${debt.sp} of ${debt.max}`);
    debtPanel.title = debt.active ? "Vengeance: every enemy has ATK +20% and DEF +15%; Blood Debt cannot rise"
      : "Blood Debt: rises 3 a second and when Famiglia fall; at full, Vengeance strengthens every enemy and calls reinforcements. Siracusan Civilians lower it while they live, and raise it by 40 if killed.";
  }
  // Lone Trail's gravity (arkpedia-stage-gravity.js): its direction, and which Gravity Switch holds it.
  const gravity = battle.stageGravity?.status, gravityReading = workspace.querySelector("#gravity-reading");
  gravityReading.hidden = !gravity;
  if (gravity) {
    const down = gravity.gravity === "DOWN", held = gravity.buttons.find(b => b.pressed && b.dir === gravity.locked);
    gravityReading.textContent = `Gravity ${down ? "↓" : "↑"}${held ? " · held" : ""}`;
    gravityReading.classList.toggle("shaking", gravity.shaking);
    gravityReading.title = `Gravity points ${down ? "down" : "up"} the map.${held ? ` The ${down ? "down" : "up"} Gravity Switch is held; the other cannot turn it until it is released.` : ""}`
      + " Operators facing with gravity attack faster (+25 ASPD), facing against it slower; enemies walking with it move faster, against it slower, heavier ones more so."
      + (gravity.steering ? " Tap an empty rail tile to steer the Planetary Debris there; it can be steered again once it has stopped." : "");
    if (gravity.steering) gravityReading.textContent += gravity.steering.target ? " · Debris steering" : gravity.steering.ready ? " · tap a rail to steer" : "";
  }
  // Ave Mujica Fever: shown only once a member has created the battle's gauge.
  const fever = battle._aveMujicaFever, feverReading = workspace.querySelector("#fever-reading");
  feverReading.hidden = !fever;
  if (fever) {
    feverReading.textContent = fever.active ? `FEVER · ${Math.ceil(fever.remaining)}s` : `Fever ${Math.floor(fever.value)}/${fever.need}`;
    feverReading.classList.toggle("active", fever.active); feverReading.classList.toggle("full", fever.full);
    feverReading.title = fever.active ? "Ave Mujica Fever: members keep casting their current skill" : fever.full
      ? "Fever full: an Ave Mujica member's manual skill starts Fever" : "Ave Mujica Fever gauge";
  }
  workspace.querySelector("#deployment-limit").setAttribute("aria-label", `${reading.slots} deployment slots available of ${battle.unitLimit}; ${reading.deployed} deployed`);
  const recovery = workspace.querySelector("#dp-recovery");
  recovery.setAttribute("aria-valuenow", Math.round(reading.recoveryFraction * 100));
  recovery.setAttribute("aria-valuetext", reading.recoveryText);
  recovery.querySelector("span").style.transform = `scaleX(${reading.recoveryFraction})`;
  const pause = workspace.querySelector('#pause');
  const pauseLabel = paused ? battle.time === 0 ? 'Start' : 'Resume' : 'Pause';
  pause.setAttribute('aria-label', pauseLabel);
  pause.title = pauseLabel;
  pause.querySelector('span').textContent = paused ? '▶' : 'Ⅱ';
  workspace.querySelector("#paused-label").hidden = !paused || battle.finished;
  const slowed = !paused && !battle.finished && isFocusActive();
  workspace.querySelector('#battle-board').classList.toggle('slow-motion', slowed);
  const speedButton = workspace.querySelector('#speed');
  speedButton.textContent = `${speed}×`;
  speedButton.classList.toggle('slowed', slowed);
  const speedLabel = slowed
    ? `Battle speed ${speed}× (tactical slow-motion ${FOCUS_SPEED}×)`
    : `Battle speed ${speed}×`;
  speedButton.title = speedLabel;
  speedButton.setAttribute('aria-label', speedLabel);
  const tokenStrip = workspace.querySelector("#token-strip");
  const tokenCards = battle.stage.raw?.tokens ?? [];
  tokenStrip.hidden = tokenCards.length === 0;
  if (tokenCards.length) {
    const signature = tokenCards.map(card => card.unitId).join(",");
    if (tokenStrip.dataset.signature !== signature) {
      tokenStrip.dataset.signature = signature;
      tokenStrip.replaceChildren(...tokenCards.map(card => {
        const button = document.createElement("button");
        button.type = "button"; button.dataset.token = card.unitId;
        button.innerHTML = `<span>${escape(card.name)}</span><b></b>`;
        button.onclick = () => {
          selectedToken = selectedToken === card.unitId ? null : card.unitId;
          selected = null; pending = null; battleError = "";
          drawHud();
        };
        return button;
      }));
    }
    for (const button of tokenStrip.querySelectorAll("button[data-token]")) {
      const card = tokenCards.find(item => item.unitId === button.dataset.token);
      const remaining = battle.mvpStageTokens.get(card.unitId) ?? 0;
      button.querySelector("b").textContent = `×${remaining} · ${card.cost} DP`;
      const cooldown = Math.max(0, (battle.stageTokenReadyAt.get(card.unitId) ?? 0) - battle.time);
      if (cooldown > 0) button.querySelector('b').textContent += ` · ${Math.ceil(cooldown)}s`;
      const active = card.maxActive && battle.allyUnits.filter(u => u.alive && u.mem.stageSupplyToken === card.unitId).length >= card.maxActive;
      if (active) button.querySelector('b').textContent += ' · Deployed';
      // A character card of the ink event is shown only while the Writing Knife's character is in the hand.
      button.hidden = card.behavior === 'ink-card' && remaining <= 0;
      button.disabled = remaining <= 0 || battle.finished || cooldown > 0 || active;
      button.setAttribute("aria-pressed", String(selectedToken === card.unitId));
    }
  }
  const shelf = workspace.querySelector("#deployment");
  const cardIds = [...Object.keys(battle.bench).filter(id => !battle.bench[id].noCard && !battle.bench[id].removedFromDeck), ...regularSummonCards(battle).map(card => card.key)];
  // Append new summon cards without rebuilding existing buttons or losing focus.
  for (const id of cardIds) {
    if ([...shelf.children].some(button => button.dataset.id === id)) continue;
    const entry = selectedEntry(id), button = document.createElement('button');
    button.dataset.id = id; button.setAttribute('aria-pressed', 'false');
    button.innerHTML = `${id === supportId ? '<span class="support-marker" aria-hidden="true">SUP</span>' : ''}<img class="bench-portrait" src="${entry.icon}" alt="" draggable="false">${classImage(entry.record, 'bench-class')}<span class="bench-name">${escape(entry.name)}</span><span class="cost"></span>`;
    shelf.append(button);
      button.onclick = () => {
        if (button.suppressClick) {
          button.suppressClick = false;
          return;
        }
        if (copyFlow?.active) {
          try { pending = copyFlow.choose(button.dataset.id); battleError = ''; }
          catch (e) { battleError = e.message; }
          drawHud(); return;
        }
        selected = selected === button.dataset.id ? null : button.dataset.id;
        selectedToken = null;
        pending = null;
        battleError = "";
        drawHud();
      };
      button.onpointerdown = (e) => {
        // A touch drag may prevent its compatibility click entirely. Clear
        // that old suppression when a new gesture begins, including live ops.
        button.suppressClick = false;
        if (copyFlow?.active) return;
        if (
          e.button !== 0 ||
          battle.finished ||
          battle.deploymentRestrictionError(button.dataset.id) ||
          selectedEntry(button.dataset.id)?.unit?.alive
        )
          return;
        e.preventDefault();
        const wasSelected = selected === button.dataset.id;
        selected = button.dataset.id;
        selectedToken = null;
        pending = null;
        battleError = "";
        dragging = {
          button,
          id: e.pointerId,
          x: e.clientX,
          y: e.clientY,
          moved: false,
          wasSelected,
          over: null,
        };
        button.setPointerCapture(e.pointerId);
        drawHud();
      };
      button.onpointermove = (e) => {
        if (dragging?.id !== e.pointerId) return;
        dragging.moved ||=
          Math.hypot(e.clientX - dragging.x, e.clientY - dragging.y) > 6;
        // The operator may have been placed or put down while the pointer was still held.
        if (!dragging.moved || !selectedEntry()) return;
        const tile = renderer.pickAt(e.clientX, e.clientY);
        dragging.over =
          tile && !placementError(selected, tile.row, tile.col)
            ? tile
            : null;
        showDragGhost(e.clientX, e.clientY);
        drawHud();
      };
      button.onpointerup = (e) => {
        if (dragging?.id !== e.pointerId) return;
        const moved = dragging.moved,
          wasSelected = dragging.wasSelected,
          tile = renderer.pickAt(e.clientX, e.clientY);
        // Let go where the operator may not stand: put the card back, so the battle runs on at its own speed.
        const missed = moved && selectedEntry() && (!tile || placementError(selected, tile.row, tile.col));
        dragging = null;
        workspace.querySelector(".drag-ghost")?.remove();
        button.suppressClick = true;
        if (missed) {
          cancelPlacement();
          // Over the board the player meant a tile, so say why it was refused.
          if (tile) battleError = missed;
          drawHud();
        } else if (!moved && wasSelected) {
          selected = null;
          battleError = "";
          drawHud();
        } else if (moved && tile) pick(tile.row, tile.col);
        else drawHud();
      };
      button.onlostpointercapture = (e) => {
        if (dragging?.id === e.pointerId) {
          cancelPlacement();
          drawHud();
        }
      };
      button.onpointercancel = () => {
        cancelPlacement();
        drawHud();
      };
  }
  // An owner may order the deck (SilverAsh the Reignfrost sorts it by cost). Move buttons only when the order
  // changes, so focus and an in-progress drag are kept.
  const order = battle.regularDeckOrder?.();
  if (order) {
    const current = [...shelf.children].map(button => button.dataset.id);
    const wanted = [...order.filter(id => current.includes(id)), ...current.filter(id => !order.includes(id))];
    if (wanted.some((id, i) => current[i] !== id))
      for (const id of wanted) shelf.append([...shelf.children].find(button => button.dataset.id === id));
  }
  for (const button of shelf.querySelectorAll("button")) {
    const id = button.dataset.id, b = selectedEntry(id);
    // Owner-scoped decks unregister on retirement; their old card has no state.
    if (!b || b.removedFromDeck) {
      if (selected === id) cancelPlacement();
      button.remove();
      continue;
    }
    button.hidden = b.hidden === true;
    if (button.hidden && selected === id) cancelPlacement();
    const alive = b.unit?.alive,
      cool = Number.isFinite(b.readyAt) ? Math.max(0, Math.ceil(b.readyAt - battle.time)) : 0;
    const restriction = battle.deploymentRestrictionError(id);
    const cost = restriction ? restriction : b.kind === 'summon'
      ? !b.owner.alive || !b.owner.deployed ? 'Summoner absent'
        : b.stock <= 0 ? b.config.tacticalPoint ? 'Tactical point set' : b.config.deckMarker ? `${b.record.stats.cost} DP · deck marker` : 'None remaining'
        : cool ? `${cool}s · ${b.stock} left` : `${b.record.stats.cost} DP · ${b.stock} left`
      : alive
      ? "Deployed"
      : cool
        ? cool + "s"
        : battle.cost(id) + " DP";
    button.classList.toggle("active", selected === id);
    button.setAttribute("aria-pressed", String(selected === id));
    button.setAttribute("aria-label", `${b.name}, ${cost}${id === supportId ? ', Support' : ''}`);
    button.title = `${b.name}${id === supportId ? ' · Support' : ''}${restriction ? ' · ' + restriction : ''}`;
    button.querySelector(".cost").textContent = restriction ? 'LOCK'
      : alive ? 'IN'
      : cool ? cool + 's'
      : b.kind === 'summon' && b.stock <= 0 ? b.config.tacticalPoint ? 'SET' : b.config.deckMarker ? b.record.stats.cost : '—'
      : b.kind === 'summon' ? b.record.stats.cost : battle.cost(id);
    const mana = battle?.operatorServices.marcilBenchMana(battle, id);
    let manaFrame = button.querySelector('.mana-charge');
    if (mana && !manaFrame) {
      manaFrame = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      manaFrame.setAttribute('class', 'mana-charge'); manaFrame.setAttribute('viewBox', '0 0 100 100');
      manaFrame.setAttribute('preserveAspectRatio', 'none'); manaFrame.setAttribute('aria-hidden', 'true');
      manaFrame.innerHTML = '<path d="M50 99H1V1H50" pathLength="100"/><path d="M50 99H99V1H50" pathLength="100"/>';
      button.append(manaFrame);
    }
    if (manaFrame) {
      manaFrame.style.display = mana ? '' : 'none';
      if (mana) for (const path of manaFrame.querySelectorAll('path')) path.style.strokeDashoffset = 100 * (1 - mana.fraction);
    }
    if (mana) {
      button.setAttribute('aria-label', `${button.getAttribute('aria-label')}, ${mana.text}`);
      button.title += ` · ${mana.text}`;
    }
    const rarity = b.kind === 'operator' ? data.operators[id].rarity : 1;
    button.dataset.rarity = rarity;
    button.classList.toggle('unavailable', !!alive || cool > 0 || (b.kind === 'summon' ? b.record.stats.cost : battle.cost(id)) > battle.dp || b.kind === 'summon' && (!b.owner.alive || b.stock <= 0));
    button.classList.toggle('deployed', !!alive);
    const copying = !!copyFlow?.active, eligible = copying && copyFlow.donorIds.includes(id);
    button.classList.toggle('copy-eligible', eligible);
    button.classList.toggle('copy-unavailable', copying && !eligible);
    if (copying) {
      button.setAttribute('aria-label', `${b.name}, ${eligible ? 'Copy this operator' : 'Unavailable for copying'}${id === supportId ? ', Support' : ''}`);
      button.querySelector('.cost').textContent = eligible ? 'COPY' : '—';
      button.classList.toggle('unavailable', !eligible);
    }
  }
  // Measuring the shelf makes the browser lay the page out, so only when what is on it or its room has changed.
  const shelfOf = `${workspace.querySelectorAll('#deployment > :not([hidden])').length}|${innerWidth}|${innerHeight}`;
  if (shelfOf !== shelfMeasured) { shelfMeasured = shelfOf; updateShelfTrack(); }
  let b = selectedEntry(), unit = b?.unit;
  if (inspectingDeployed && (!unit?.alive || b.state === 'spent')) {
    selected = null;
    inspectingDeployed = false;
    b = null;
    unit = null;
  } else {
    inspectingDeployed = Boolean(selected && unit?.alive);
  }
  let highlights = [];
  const command = workspace.querySelector('#command'), field = workspace.querySelector('#field-command');
  command.hidden = !b || battle.finished || (b.noCard || b.removedFromDeck) && !b.unit;
  command.classList.toggle('placing', !!dragging || !!pending);
  command.inert = !!dragging || !!pending;
  workspace.querySelector('#battle-board').classList.toggle('aiming', !!pending);
  // A firewall boss shows the tiles of its wall that still stand.
  if (unit?.mem.firewall) highlights = b.spec.range.map(([r, c]) => [b.row + r, b.col + c]).filter(([r, c]) => battle.noDeployTiles?.has(`${r},${c}`)).map(([r, c]) => r * 21 + c);
  // A Waste Heat Vent shows the line it blows down.
  else if (b?.spec?.kind === 'heat-vent') highlights = b.tiles.map(([r, c]) => r * 21 + c);
  // A cart launchpoint shows the line its carts take with nothing to turn them.
  else if (b?.spec?.kind === 'cart-launchpoint') highlights = b.spec.range.map(([r, c]) => (b.row + r) * 21 + b.col + c);
  else if (unit) highlights = [...unit.rangeKeys];
  else if (b) for (let r = 0; r < data.stage.geometry.rows; r++)
    for (let c = 0; c < data.stage.geometry.cols; c++)
      if (!placementError(selected, r, c)) highlights.push(r * 21 + c);
  field.hidden = !unit || battle.finished || !!pending;
  if (b?.kind === 'stage-device' || b?.kind === 'stage-supply') {
    field.hidden = true;
    if (command.dataset.selection !== selected) {
      command.innerHTML = `<button class="inspector-close" aria-label="Close device details">×</button>
        <div class="operator-heading"><h2>${escape(b.name)}</h2></div>
        <div class="command-copy"><p class="device-description"></p><p class="device-status sp-readout"></p>
        <button id="device-activate" class="primary">Activate</button></div>`;
      command.dataset.selection = selected; delete command.dataset.alive;
      command.querySelector('.inspector-close').onclick = () => { cancelPlacement(); drawHud(); };
      command.querySelector('#device-activate').onclick = () => {
        if (seeking) return;
        try {
          const { kind, spec } = selectedEntry();
          battleRun.give(kind === 'stage-supply' ? { do: 'retreatSupply', id: selected } : { do: 'device', id: selected, kind: spec.kind });
          selected = null;
          pending = null;
          battleError = '';
        } catch (e) { battleError = e.message; }
        drawHud();
      };
    }
    command.querySelector('.device-description').textContent = b.spec.description;
    const supply = b.kind === 'stage-supply';
    const status = supply ? b.state === 'spent' ? 'Used' : b.spec.destructible ? `${Math.ceil(b.unit.hp)} HP` : b.spec.kind === 'obstacle' ? `${Math.ceil(b.unit.hp)} HP · Blocks ${b.unit.s.blockCnt} enemies` : b.spec.kind === 'electric-coil' ? (battle.electricCoils.entries.get(b.id)?.linked ? 'Linked · firing every 2.3s' : 'Needs another coil in range') : b.spec.kind === 'jammer' ? 'Drone interference active' : b.spec.kind === 'battery' ? `Supplies SP · Facing ${b.unit.dir.toLowerCase()}` : b.spec.spCost ? `${Math.floor(b.unit.skill.sp)} / ${b.spec.spCost} SP · ${b.unit.skill.ready ? 'Armed' : 'Charging'}` : b.spec.behavior === 'cart-road' ? `Faces ${b.unit.mem.cartRoad.toLowerCase()}` : `Releases in ${Math.max(0, b.unit.mem.stageSupplyReleaseAt - battle.time).toFixed(1)}s` : b.spec.passive ? b.state === 'spent' ? 'Unavailable' : b.state === 'rebooting'
      ? `Rebooting · ${Math.max(0, Math.ceil(b.spec.duration - (battle.time - b.activeAt)))}s`
      : b.spec.statusLabel ? b.spec.statusLabel : b.spec.kind === 'gramophone' ? `${Math.floor(b.sp)} / ${b.spec.spCost} SP · ${b.control === 'neutral' ? 'Neutral' : b.control === 'ally' ? 'Allied control' : 'Enemy control'}${b.switching > 0 ? ' · Switching' : ''}`
      : b.spec.resonator ? b.activated ? 'Activated · deploy an ally here to emit Flux' : `${Math.floor(b.sp)} / ${b.spec.spCost} SP · ${b.state === 'charging' ? 'Charging' : 'Needs Realigned Flux'}`
      : b.spec.kind === 'magic-circuit' ? `Emitting ${b.spec.direction.toLowerCase()}`
      : b.spec.kind === 'flow-generator' ? `Flowing ${b.spec.direction.toLowerCase()}`
      : b.spec.kind === 'turret' ? `${Math.floor(b.sp)} / ${b.spec.spCost} SP · Fires ${b.spec.direction.toLowerCase()}`
      : b.spec.kind === 'electric-coil' ? (b.linked ? 'Linked · firing every 2.3s' : 'Needs another coil in range') : `${b.unit.side === 'ally' ? 'Allied' : 'Enemy'} control · Restores SP nearby`
      : b.spec.kind === 'core-amplifier' || b.spec.kind === 'weakening-node' || b.spec.kind === 'hidden-tunnel' || b.spec.kind === 'firewall' ? b.spec.statusLabel
      : b.state === 'spent' ? 'Used' : b.state === 'active'
      ? b.spec.permanent ? 'Active · permanent' : `Active · ${Math.max(0, Math.ceil((b.spec.duration || b.spec.finish) - (battle.time - b.activeAt)))}s`
      : `${Math.floor(b.sp)} / ${b.spec.spCost} SP`;
    command.querySelector('.device-status').textContent = status;
    const retreat = supply ? b.spec.retreatable !== false : b.spec.retreatable;
    const button = command.querySelector('#device-activate'), error = retreat ? b.unit.alive ? null : 'Used' : b.spec.passive ? 'Passive device' : b.spec.kind === 'loader' ? battle.stageBombLoaders.error(selected) : b.spec.kind === 'core-amplifier' ? battle.stageRevenant.error(selected) : b.spec.kind === 'weakening-node' ? battle.stageWeakeningNodes.error(selected) : b.spec.kind === 'hidden-tunnel' ? battle.stageMainline16.error(selected) : b.spec.kind === 'firewall' ? battle.stageMainline17.error(selected) : b.spec.kind === 'sword-bearer' ? battle.stageSwordBearer.error(selected) : b.spec.kind === 'cart-launchpoint' ? battle.stageCarts.error(selected) : battle.manualStageDevices.error(selected);
    button.hidden = !retreat && !!b.spec.passive;
    button.disabled = !!error; button.title = error ?? 'Activate device';
    button.textContent = b.state === 'spent' ? 'Used' : retreat ? 'Retreat' : b.spec.dpCost ? `Activate · ${b.spec.dpCost} DP` : b.spec.actionLabel ?? 'Activate';
  } else if (b) {
    const skillUnit = skillSourceFor(unit);
    const hud = skillUnit ? skillHud(skillUnit.skill) : null;
    const canActivate = !!((hud?.canActivate || hud?.canCancel)
      && (skillUnit.canAct || skillUnit.skill?.spec.allowAbnormalCast || (hud?.canCancel && skillUnit.skill?.spec.cancelWhileOwnSleep?.()))
      && !skillUnit.skill.silenceBlocked);
    if (command.dataset.selection !== selected || command.dataset.alive !== String(!!unit)) {
      operatorTab = 'skill';
      command.innerHTML = `<div class="operator-portrait"><img src="${b.art}" alt="${escape(b.name)} ${b.kind === 'operator' ? 'base artwork' : 'original avatar'}" draggable="false"></div>
        <button class="inspector-close" aria-label="Close operator details">×</button>
        <div class="operator-heading">${classImage(b.record)}<h2>${escape(b.name)}</h2></div>
        ${!unit ? '<button type="button" class="operator-details" aria-expanded="false">Details</button>' : ''}
        <div class="command-stats"></div>
        <div class="operator-tabs" role="tablist" aria-label="Operator information">${['skill','trait','talent'].map(tab => `<button role="tab" id="operator-tab-${tab}" aria-controls="operator-tabpanel" data-tab="${tab}" aria-selected="${tab === operatorTab}" tabindex="${tab === operatorTab ? 0 : -1}">${tab[0].toUpperCase()+tab.slice(1)}</button>`).join('')}</div>
        <div class="command-copy" id="operator-tabpanel" role="tabpanel" aria-labelledby="operator-tab-skill" tabindex="0"></div>`;
      command.dataset.selection = selected;
      command.dataset.alive = String(!!unit);
      command.classList.remove('expanded');
      const details = command.querySelector('.operator-details');
      if (details) details.onclick = () => {
        const expanded = command.classList.toggle('expanded');
        details.setAttribute('aria-expanded', String(expanded));
        details.textContent = expanded ? 'Hide details' : 'Details';
      };
      command.querySelector('.inspector-close').onclick = () => { cancelPlacement(); drawHud(); };
      command.querySelector('.operator-tabs').hidden = b.kind !== 'operator';
      const selectTab = tab => {
        operatorTab = tab.dataset.tab;
        for (const button of command.querySelectorAll('[role="tab"]')) {
          button.setAttribute('aria-selected', String(button === tab)); button.tabIndex = button === tab ? 0 : -1;
        }
        command.querySelector('.command-copy').setAttribute('aria-labelledby', tab.id);
        command.querySelector('.command-copy').scrollTop = 0;
        drawHud();
      };
      for (const tab of command.querySelectorAll('[role="tab"]')) {
        tab.onclick = () => selectTab(tab);
        tab.onkeydown = e => {
          const tabs = [...command.querySelectorAll('[role="tab"]')];
          const step = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
          if (!step && e.key !== 'Home' && e.key !== 'End') return;
          e.preventDefault(); e.stopPropagation();
          const next = e.key === 'Home' ? tabs[0] : e.key === 'End' ? tabs.at(-1) : tabs[(tabs.indexOf(tab)+step+tabs.length)%tabs.length];
          selectTab(next); next.focus();
        };
      }
      field.innerHTML = unit ? `<svg class="field-frame" aria-hidden="true" viewBox="-100 -100 200 200"><path d="M0 -95L95 0L0 95L-95 0Z"/></svg><button id="retreat" aria-label="Retreat ${escape(b.name)}" title="${unit.s.flags.noRetreat ? 'Cannot retreat' : 'Retreat'}"${unit.s.flags.noRetreat ? ' disabled' : ''}><svg aria-hidden="true" viewBox="0 0 32 32"><circle cx="19" cy="5" r="3"/><path d="M7 12l6-3 5 3 5 3h6M18 12l-5 7 7 3 3 7M13 19l-5 9M4 5h7M4 5l3-3M4 5l3 3"/></svg></button>${!skillUnit.skill.noSkill && skillUnit.skill.kind !== "passive" ? `<button id="skill" aria-label="Activate skill"><img src="${skillIcon(b.kind === 'operator' ? b.build : battle.bench[b.ownerId].build)}" alt=""><span class="field-sp"></span></button>` : ''}${unit.mem?.regularSecondaryAction ? `<button id="secondary" aria-label="${escape(unit.mem.regularSecondaryAction.label)}"><span class="secondary-label">${escape(unit.mem.regularSecondaryAction.label)}</span><span class="field-sp"></span></button>` : ''}` : '';
      field.querySelector('#retreat')?.addEventListener('click', () => {
        const id = selected, life = unit.deploySeq;
        submitBattleInput(run => {
          if (!unit.alive || unit.deploySeq !== life) return;
          run.give({ do: b.kind === 'token' ? 'retreatSummon' : 'retreat', id });
          if (selected === id) { copyFlow?.cancel(); copyFlow = null; selected = pending = null; }
          battleError = '';
          // The button that was pressed is gone; the keyboard goes on from the operator's card.
          setTimeout(() => { if (document.activeElement === document.body) workspace?.querySelector(`#deployment [data-id="${CSS.escape(id)}"]`)?.focus({ preventScroll: true }); }, 250);
        });
      });
      field.querySelector('#secondary')?.addEventListener('click', () => {
        const id = selected, life = unit.deploySeq;
        submitBattleInput(run => {
          if (unit.alive && unit.deploySeq === life && run.give({ do: 'secondary', id }) && selected === id) {
            selected = pending = null; battleError = '';
          }
        });
      });
      field.querySelector('#skill')?.addEventListener('click', () => {
        if (flowingShapeDeck(b) && skillUnit === unit) {
          if (seeking) return;
          if (copyFlow?.active) cancelPlacement();
          else { copyFlow = FlowingShapeCopyInteraction.open(b, copyCommands(summonUnitId(unit))); pending = null; }
          drawHud(); return;
        }
        const id = selected, life = skillUnit.deploySeq;
        const target = skillUnit === unit && b.kind === 'token' ? summonUnitId(unit) : skillUnit.defId;
        submitBattleInput(run => {
          if (skillUnit.alive && skillUnit.deploySeq === life && run.give({ do: 'skill', id: target }) && selected === id) {
            if (!operatorReview) selected = null;
            pending = null;
            battleError = '';
          }
        });
      });
    }
    command.querySelector('.command-stats').innerHTML = b.kind === 'operator' ? operatorDetails(b.build, unit) : '';
    const copy = operatorTabContent(b, skillUnit);
    const panel = command.querySelector('.command-copy');
    if (panel.innerHTML !== copy) {
      const scroll = panel.scrollTop;
      panel.innerHTML = copy;
      panel.scrollTop = scroll;
    }
    const secondaryButton = field.querySelector('#secondary'), secondary = unit?.mem?.regularSecondaryAction;
    if (secondaryButton && secondary) {
      const ready = unit.canAct && !unit.skill.silenceBlocked && secondary.available();
      secondaryButton.disabled = !ready; secondaryButton.classList.toggle('ready', ready);
      const label = `${secondary.label} · ${secondary.cost()} DP`;
      secondaryButton.setAttribute('aria-label', label); secondaryButton.title = label;
      secondaryButton.querySelector('.field-sp').textContent = `${secondary.cost()} DP`;
    }
    const skillButton = field.querySelector('#skill');
    if (skillButton) {
      const copySkill = !!flowingShapeDeck(b) && skillUnit === unit;
      skillButton.disabled = !canActivate && !(copySkill && copyFlow?.active);
      skillButton.classList.toggle('ready', !!hud?.canActivate);
      const label = copySkill && copyFlow?.active ? 'Cancel copy selection' : copySkill && hud?.canActivate
        ? 'Copy an undeployed squad operator' : hud?.canCancel ? hud.cancelText ?? 'Stop skill' : hud?.canActivate ? 'Skill ready · Activate' : hud?.text ?? 'Skill unavailable';
      skillButton.setAttribute('aria-label', label); skillButton.title = label;
      if (copySkill) {
        skillButton.querySelector('img')?.remove();
        if (!skillButton.querySelector('.copy-symbol')) {
          const symbol = document.createElement('span'); symbol.className = 'copy-symbol';
          symbol.textContent = 'COPY'; symbol.setAttribute('aria-hidden', 'true'); skillButton.prepend(symbol);
        }
      }
      skillButton.querySelector('.field-sp').textContent = hud?.statusText ?? (hud?.canActivate ? 'READY' : hud?.text.match(/^\d+ \/ \d+ SP/)?.[0] ?? (hud?.state === 'overloaded' ? 'OVERLOAD' : hud?.state === 'active' ? 'ACTIVE' : 'PASSIVE'));
    }
  }
  const hover = dragging?.over ? { ...dragging.over, dir: "RIGHT" } : null;
  const preview = pending || hover;
  const range = pending?.kind === 'stage-supply' ? absoluteRangeKeys(battle.stage.raw.tokens.find(t => t.unitId === pending.tokenId).range,
    pending.row, pending.col, pending.dir ?? 'RIGHT') : pending?.kind === 'copy' ? absoluteRangeKeys(copyFlow?.rangeGrid ?? [], pending.row, pending.col, pending.dir ?? 'RIGHT') : unit
    ? highlights
    : preview?.dir
      ? absoluteRangeKeys(
          b.record.rangeGrid,
          preview.row,
          preview.col,
          preview.dir,
        )
      : [];
  renderer.highlight({
    available: b && !unit && !pending ? highlights : [],
    range,
    chosen: preview,
    operator: preview && pending?.kind !== 'copy' && pending?.kind !== 'stage-supply' ? b.record.id ?? selected : null,
    routes: showRoutes,
  });
  layoutFacing();
  workspace.querySelector("#battle-message").textContent =
    battleError ||
    (copyFlow?.active && !pending ? 'Choose an undeployed operator to copy.'
      : pending ? 'Choose a facing arrow to confirm.'
      : selected && !unit ? 'Choose a highlighted tile.'
      : paused && battle.time === 0 ? 'Choose an operator or press Play to start.'
      : '');
  if (battle.finished) paused = true;
  // Looking back at a finished battle, the result waits until the replay is closed.
  if (battle.finished && replayBar.element.hidden && !workspace.querySelector(".result")) {
    keepRun();
    const result = document.createElement("div");
    result.className = "result";
    result.innerHTML = `<div class="panel"><p class="eyebrow">Operation ${battle.reason === "cleared" ? "complete" : "ended"}</p><h2>${battle.reason === "cleared" ? "Stage cleared" : battle.reason === "defeated" ? "Defence breached" : battle.reason === "deadline" ? "Time expired" : "Simulation stopped"}</h2><p class="help">${battle.killed} enemies defeated · ${battle.leakedCount} escaped${battle.reason === "deadline" ? ` · ${Math.max(0, battle.total - battle.killed - battle.leakedCount)} remaining` : ""}</p><button class="primary" id="again">Try again</button><button id="back">Back to squad</button></div>`;
    workspace.querySelector("#battle-board").append(result);
    for (const text of stageOutcomeSummaries(battle.result().stageOutcomes)) {
      const summary = document.createElement('p');
      summary.className = 'help stage-outcomes';
      summary.textContent = text;
      result.querySelector('.panel').append(summary);
    }
    const next = battle.reason === 'cleared' && missions.next(activeStage);
    if (next) {
      const link = document.createElement('a');
      link.className = 'next-mission'; link.href = stageHref(next);
      link.textContent = 'Next stage · ' + next.code + ' →';
      link.onclick = event => {
        if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
        // Supplied squads apply only for that battle. A player arriving with
        // a custom squad can use it again after a fixed-squad mission.
        queueStorySquad(next.id, hasFixedSquad ? incomingSquad : selection);
      };
      result.querySelector('#again').before(link);
      result.querySelector('#again').classList.remove('primary');
    }
    result.querySelector("#again").onclick = restart;
    result.querySelector("#back").onclick = exit;
    const again = document.createElement('button');
    again.id = 'replay-result'; again.textContent = REPLAY.result;
    again.disabled = !battleRun.log.length;
    again.onclick = () => { openReplay(); seekTo(0, true); };
    result.querySelector('.panel').append(again);
    const damage = document.createElement('button');
    damage.textContent = 'View damage';
    damage.setAttribute('aria-expanded', 'false');
    damage.setAttribute('aria-controls', 'damage-panel');
    damage.onclick = () => { damagePanel.toggle(damage); damagePanel.update(metrics.read()); };
    result.querySelector('.panel').append(damage);
    result.querySelector('.next-mission, #again').focus();
  }
}
function cancelPlacement() {
  copyFlow?.cancel();
  copyFlow = null;
  const gesture = dragging;
  dragging = null;
  if (gesture?.button) {
    gesture.button.suppressClick = true;
    if (gesture.button.hasPointerCapture(gesture.id))
      gesture.button.releasePointerCapture(gesture.id);
  }
  battleError = "";
  const aim = aimPointer;
  aimPointer = null;
  const handle = workspace?.querySelector(".facing-handle");
  if (aim && handle?.hasPointerCapture(aim.id))
    handle.releasePointerCapture(aim.id);
  selected = null;
  selectedToken = null;
  pending = null;
  inspectingDeployed = false;
  workspace?.querySelector(".drag-ghost")?.remove();
}
function showDragGhost(x, y) {
  let ghost = workspace.querySelector(".drag-ghost");
  if (!ghost) {
    ghost = document.createElement("div");
    ghost.className = "drag-ghost";
    const entry = selectedEntry();
    ghost.innerHTML = `<img src="${entry.icon}" alt=""><span>${escape(entry.name)}</span>`;
    workspace.append(ghost);
  }
  ghost.classList.toggle("valid", !!dragging.over);
  // Over a tile it may stand on, the operator's own model stands there instead.
  ghost.hidden = !!dragging.over && renderer.preloaded.has(`operator/${selected}/default/front`);
  ghost.style.left = `${x}px`;
  ghost.style.top = `${y}px`;
}
function confirmFacing(dir) {
  if (!pending || landscapeRequired) return;
  const placement = pending, id = selected, flow = copyFlow, summon = selectedEntry()?.kind === 'summon';
  submitBattleInput(run => {
    if (placement.kind === 'copy') {
      if (!flow?.confirm(dir)) throw Error('Copy selection was interrupted.');
      if (copyFlow === flow) copyFlow = null;
    } else run.give({ do: placement.kind === 'stage-supply' ? 'supply' : summon ? 'summon' : 'deploy',
      id: placement.kind === 'stage-supply' ? placement.tokenId : id, row: placement.row, col: placement.col, dir });
    if (pending === placement) { selected = null; selectedToken = null; pending = null; }
    battleError = '';
  });
}
function layoutFacing() {
  if (!workspace || !battle) return;
  const picker = workspace.querySelector('.facing-picker');
  picker.hidden = !pending || battle.finished;
  picker.querySelector('.facing-handle').setAttribute('aria-label', pending?.kind === 'copy'
    ? 'Drag from here to choose the copy’s direction' : 'Drag from here to choose deployment direction');
  for (const button of picker.querySelectorAll('[data-facing]')) button.setAttribute('aria-label',
    `${pending?.kind === 'copy' ? 'Copy' : 'Deploy'} facing ${button.dataset.facing.toLowerCase()}`);
  const cancel = workspace.querySelector('#facing-cancel'), hint = workspace.querySelector('#aim-hint');
  cancel.hidden = !pending || battle.finished;
  hint.hidden = !aimPointer;
  const entry = selectedEntry(), unit = entry?.unit, board = renderer.host;
  const locate = (row, col) => renderer.projection.project(col, row, renderer.heightAt(row, col));
  const field = workspace.querySelector('#field-command');
  if (unit && !field.hidden) {
    const p = locate(unit.tileR, unit.tileC), size = Math.min(150, Math.max(85, p.s * 1.35));
    field.style.left = `${p.x}px`; field.style.top = `${p.y}px`;
    field.style.width = field.style.height = `${size*2}px`;
    // Anchor actions to the unit, but keep their hit targets above the shelf and inside the board.
    for (const [id, dx, dy] of [['retreat', -size*.55, -size*.55], ['skill', size*.5, size*.5], ['secondary', size*.55, -size*.55]]) {
      const button = field.querySelector('#'+id);
      if (!button) continue;
      const shelfTop = workspace.querySelector('.deployment-wrap').offsetTop;
      button.style.left = `${Math.max(30, Math.min(board.clientWidth-40, p.x+dx))-p.x+size}px`;
      button.style.top = `${Math.max(75, Math.min(shelfTop-42, p.y+dy))-p.y+size}px`;
    }
  }
  if (!pending) return;
  const p = locate(pending.row, pending.col);
  const radius = Math.max(85, Math.min(210, board.clientHeight*.32, p.s*2.15));
  picker.style.left = `${p.x}px`; picker.style.top = `${p.y}px`;
  picker.style.width = picker.style.height = `${radius*2}px`;
  const shelfTop = workspace.querySelector('.deployment-wrap').offsetTop;
  for (const [dir, dx, dy] of [['UP', 0, -.68], ['RIGHT', .68, 0], ['DOWN', 0, .68], ['LEFT', -.68, 0]]) {
    const button = picker.querySelector(`[data-facing="${dir}"]`);
    button.style.left = `${Math.max(24,Math.min(board.clientWidth-24,p.x+radius*dx))-p.x+radius}px`;
    button.style.top = `${Math.max(76,Math.min(shelfTop-26,p.y+radius*dy))-p.y+radius}px`;
  }
  cancel.style.left = `${Math.max(8, Math.min(board.clientWidth-72,p.x-radius*.8-60))}px`;
  cancel.style.top = `${Math.max(80, Math.min(workspace.querySelector('.deployment-wrap').offsetTop-64,p.y-radius*.65-30))}px`;
  // Under the diamond, clear of the Cancel button and of the arrows.
  hint.style.left = `${Math.max(8,Math.min(board.clientWidth-190,p.x-90))}px`;
  hint.style.top = `${Math.max(80,Math.min(shelfTop-36,p.y+radius+4))}px`;
  for (const el of picker.querySelectorAll('[data-facing], [data-cone]')) {
    const active = (el.dataset.facing || el.dataset.cone) === pending.dir;
    el.classList.toggle('active', active);
    if (el.tagName === 'BUTTON') el.setAttribute('aria-pressed', String(active));
  }
}
function closeOrientationGate() {
  orientationGate.hidden = true;
  if (orientationGate.parentNode !== document.body) document.body.append(orientationGate);
}
orientationGate.querySelector("#portrait-exit").onclick = () => {
  if (workspace) { void exit(); return; }
  closeOrientationGate();
  app.inert = false;
  document.querySelector("#start").focus();
};
function syncOrientation() {
  const required = needsRotation();
  if (!workspace) {
    // A portrait briefing defers the renderer and combat downloads until rotation.
    if (!orientationGate.hidden && !required) {
      closeOrientationGate();
      app.inert = false;
      void start();
    }
    return;
  }
  if (required === landscapeRequired) return;
  landscapeRequired = required;
  // Rotation cancels any unconfirmed action. Returning to landscape resumes at
  // the same tick, with the player in control of when to restart the clock.
  paused = true;
  accumulator = 0;
  cancelPlacement();
  workspace.querySelector(".battle-content").inert = required;
  orientationGate.hidden = !required;
  renderer.controls.inert = required;
  battle.setViewport(required ? "preview" : viewport);
  if (required) {
    cancelAnimationFrame(animationFrame);
    orientationGate.querySelector("h2").focus();
    return;
  }
  last = performance.now();
  renderer.resize();
  drawHud();
  animationFrame = requestAnimationFrame(tick);
  (workspace.querySelector(".result .next-mission, .result #again") ?? workspace.querySelector("#pause")).focus();
}
window.addEventListener("resize", syncOrientation);
document.addEventListener("fullscreenchange", () => {
  if (
    workspace &&
    viewport === "native-fullscreen" &&
    document.fullscreenElement !== workspace
  ) {
    viewport = "fullscreen-workspace";
    battle.setViewport(landscapeRequired ? "preview" : viewport);
    paused = true;
    cancelPlacement();
    drawHud();
    renderer.resize();
  }
});
document.addEventListener("visibilitychange", () => {
  if (document.hidden && battle) {
    paused = true;
    accumulator = 0;
    cancelPlacement();
    drawHud();
  }
});
// Space and Enter command the battle, also after a click has left the focus on some button. Only who walks the buttons with Tab presses them so.
let walking = false;
addEventListener('pointerdown', () => { walking = false; }, true);
addEventListener('keydown', event => { if (event.key === 'Tab') walking = true; }, true);
document.addEventListener("keydown", (e) => {
  if (!workspace && orientationGate.hidden && e.key === "/" && !/^(INPUT|TEXTAREA|SELECT)$/.test(e.target?.tagName || "")) {
    // The search of the step on screen; on the squad step that opens the picker.
    if (flowState.step === 'squad' && !hasFixedSquad) { e.preventDefault(); setEditor(true, '#roster-search'); }
    else if (flowState.step !== 'squad') { e.preventDefault(); document.querySelector("#stage-search")?.focus(); }
  }

  if (
    !workspace ||
    landscapeRequired ||
    ["INPUT", "SELECT", "TEXTAREA"].includes(e.target.tagName)
  )
    return;
  if (walking && ['Space', 'Enter', 'NumpadEnter'].includes(e.code) && e.target.closest?.('button') && !e.target.closest('.facing-picker, .tile-controls, #pause')) return;
  if (e.code === "Space") {
    e.preventDefault();
    paused = !paused;
    drawHud();
  }
  if (
    pending &&
    ["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Enter"].includes(e.key)
  ) {
    e.preventDefault();
    if (e.key === "Enter") {
      if (pending.dir) confirmFacing(pending.dir);
    } else {
      pending.dir = {
        ArrowUp: "UP",
        ArrowDown: "DOWN",
        ArrowLeft: "LEFT",
        ArrowRight: "RIGHT",
      }[e.key];
      drawHud();
    }
    return;
  }
  if (e.key === "Escape") {
    if (closeBattleSettings({ focus: true })) return;
    cancelPlacement();
    drawHud();
  }
});
/** Closes the battle settings menu; true when it was open. */
function closeBattleSettings({ focus = false } = {}) {
  const menu = workspace?.querySelector("#battle-settings"), toggle = workspace?.querySelector("#settings");
  if (!menu || menu.hidden) return false;
  menu.hidden = true;
  toggle?.setAttribute("aria-expanded", "false");
  if (focus) toggle?.focus();
  return true;
}
function isFocusActive() {
  return isBattleFocused({
    battle,
    selectedEntry: selectedEntry(),
    selectedToken,
    pending,
    dragging,
    copyActive: Boolean(copyFlow?.active),
    landscapeRequired,
  });
}
// A hand on the battle brings a paused one back to full rate.
for (const type of ['pointerdown', 'pointermove', 'keydown', 'wheel', 'focusin']) addEventListener(type, () => { touched = performance.now(); }, { capture: true, passive: true });
let failure = '';
/** One picture after another. What goes wrong in one of them is reported, but never ends the battle. */
function tick(now) {
  if (!workspace || !renderer || landscapeRequired) return;
  try { picture(now); } catch (error) {
    if (failure !== String(error)) { failure = String(error); console.error('A picture of the battle failed', error); }
  }
  animationFrame = requestAnimationFrame(tick);
}
function picture(now) {
  const still = !battle || paused || battle.finished;
  if (!still) touched = now;
  if (!seeking && !isDue(now, last, { still, touched })) return;
  const began = performance.now();
  if (!still && !seeking) frameCare.frame((now - last) / 1000);
  const real = Math.min(0.1, (now - last) / 1000);
  last = now;
  let dt = 0,
    events = [];
  // A skip keeps the picture it started from until it is there.
  if (seeking) {
    continueSeek();
    return;
  }
  if (battle && !paused && !landscapeRequired && !battle.finished) {
    const rate = effectiveBattleSpeed({ baseSpeed: speed, paused: false, focused: isFocusActive() });
    accumulator += real * rate;
    while (accumulator >= battle.dt && !battle.finished) {
      battleRun.step();
      accumulator -= battle.dt;
      dt += battle.dt;
      if (battleRun.atEnd) break;
    }
    if (dt > 0) followReplay();
    if (dt > 0 && inspectingDeployed && selected) {
      const b = selectedEntry();
      if (!b?.unit?.alive || b.state === 'spent') {
        selected = null;
        inspectingDeployed = false;
        drawHud();
      }
    }
    events = battle.drainEvents();
  }
  renderer?.render(battle, dt, events, real);
  if (!still) workCare.work(performance.now() - began);
  if (now - lastHud > 180) {
    drawHud();
    lastHud = now;
  }
}
try {
  prep();
} catch (e) {
  app.innerHTML = `<div class="frame"><h1>Cannot open the stage viewer</h1><p class="notice">${escape(e.message)}</p></div>`;
  console.error(e);
}
