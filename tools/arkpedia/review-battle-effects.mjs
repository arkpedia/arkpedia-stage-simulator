// SPDX-License-Identifier: GPL-3.0-or-later
// Stages the skills whose effects matter most on 5-10 and photographs them. Diagnostic placements, not a playable clear.
// With --sweep every operator is deployed instead, each skill cast among enemies, and nothing drawn may throw.
// Usage: ARKPEDIA_REVIEW_CHROME=<chrome> node tools/arkpedia/review-battle-effects.mjs [--out <dir>] [--only faust,ines] [--phone] [--skip] [--sweep [--skill 3]]
// --skip starts the picture over at each moment, as the replay does when it has skipped there.
import puppeteer from 'puppeteer-core';
import assert from 'node:assert/strict';
import { mkdir, readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { defaultBuild } from '../../shared/arkpedia/loadout.js';

const arg = name => { const i = process.argv.indexOf(name); return i > 0 ? process.argv[i + 1] : undefined; };
const origin = process.env.ARKPEDIA_REVIEW_ORIGIN ?? 'http://127.0.0.1:3187', executablePath = process.env.ARKPEDIA_REVIEW_CHROME;
if (!executablePath) throw Error('Set ARKPEDIA_REVIEW_CHROME to the Chrome executable.');
const out = resolve(arg('--out') ?? '.cache/arkpedia/battle-effects'), phone = process.argv.includes('--phone'), skip = process.argv.includes('--skip');
await mkdir(out, { recursive: true });

// `set` runs in the page with the battle `b` and returns the seconds after it to photograph. `when` waits for a moment.
const HOLD = `const hold = (u, flags) => b.addBuff(u, { key: 'review:hold', flags });
  const put = (id, r, c, d) => { b.addDp('arkpedia', 99); const u = b.deployOperator(id, r, c, d); if (!u) throw Error('Cannot place ' + id + ': ' + b.placementError(id, r, c)); return u; };
  const about = (id, r, c, d) => { b.addDp('arkpedia', 99); const all = []; for (let y = 0; y < 9; y++) for (let x = 0; x < 14; x++) all.push([y, x]);
    const at = all.sort((m, n) => Math.hypot(m[0] - r, m[1] - c) - Math.hypot(n[0] - r, n[1] - c)).find(([y, x]) => !b.placementError(id, y, x)); return put(id, ...at, d); };
  const foe = (id, r, c, flags = { noMove: true }) => { const e = b.spawnEnemy(id, { pos: [r, c], countInTotal: false }); hold(e, flags); return e; };
  const run = s => { for (let t = 0; t < s; t += b.dt) b.step(); };
  const until = (test, limit = 40) => { for (let t = 0; t < limit && !test(); t += b.dt) window.advance(b.dt); if (!test()) throw Error('The moment never came: ' + test + JSON.stringify(b.allyUnits.map(u => [u.defId, u.alive, u.skill.active, u.skill.sp, u.skill.spCost, u.skill.id, u.mem.lemuenController?.mode, u.mem.lemuenController?.phase?.kind, u.mem.lemuenController?.ammo?.current])) + b.enemies.map(e => [e.x, e.y, e.alive])); };
  const cast = u => until(() => { if (!u.skill.active) { u.skill.sp = u.skill.spCost; b.activateOperator(u.defId); } return u.skill.active; });`;
const SCENES = {
  herdbells: { squad: [['char_4170_hdbell', 2]], set: `
    const u = put('char_4170_hdbell', 3, 3, 'RIGHT'); foe('enemy_1045_hammer', 3, 5); foe('enemy_1045_hammer', 3, 7); cast(u);
    until(() => b.projectiles.list.some(p => p.source === u)); return [['beast', .5], ['beast-later', .6]];` },
  roland: { squad: [['char_4240_roland', 2]], set: `
    const u = put('char_4240_roland', 4, 3, 'RIGHT'); foe('enemy_1045_hammer', 3, 5); foe('enemy_1045_hammer', 3, 6); window.advance(1);
    b.addDp('arkpedia', 99); window.deploySummon(b, 'summon:char_4240_roland', 3, 3, 'RIGHT'); window.advance(1); cast(u);
    until(() => b.projectiles.list.some(p => p.source === u)); return [['shot', .1], ['shot-later', .5]];` },
  toledo: { squad: [['char_393_toledo', 2]], set: `
    const u = put('char_393_toledo', 4, 3, 'RIGHT'); foe('enemy_1045_hammer', 3, 5); foe('enemy_1045_hammer', 3, 4); window.advance(1); cast(u); return [['legend', .4], ['legend-later', 1.5]];` },
  homebound: { squad: [['char_4232_hbound', 2]], set: `
    const u = put('char_4232_hbound', 4, 3, 'RIGHT'); foe('enemy_1045_hammer', 3, 5); foe('enemy_1045_hammer', 3, 4); window.advance(1); u.skill.setSpTotal(u.skill.spCost); b.activateOperator(u.defId);
    until(() => b.projectiles.list.some(p => p.source === u)); return [['throw', .1], ['field', 1.2]];` },
  caleido: { squad: [['char_4169_caledo', 2], ['char_4245_alga', 2], ['char_4241_renatu', 2]], set: `
    const u = put('char_4169_caledo', 3, 3, 'RIGHT'), o = about('char_4245_alga', 4, 4, 'RIGHT'), r = about('char_4241_renatu', 4, 3, 'RIGHT'); foe('enemy_1045_hammer', 3, 3.8, { noMove: true }); foe('enemy_1045_hammer', 3, 4, { noMove: true });
    window.advance(1); cast(u); cast(o); cast(r); return [['fight', 3], ['fight-later', 4]];` },
  'talulah-1': { squad: [['char_4247_oxi', 1]], set: `
    const u = about('char_4247_oxi', 3, 3, 'RIGHT'), n = u.tileC; foe('enemy_1045_hammer', u.tileR, n + 1); foe('enemy_1045_hammer', u.tileR, n + 1.2); window.advance(5.5); u.skill.setSpTotal(u.skill.spCost);
    until(() => b.enemies.some(e => e.buffs.some(x => (x.status ?? x.key) === 'fear')), 8); return [['blow', .05], ['blow-later', .3]];` },
  'talulah-2': { squad: [['char_4247_oxi', 2]], set: `
    const u = about('char_4247_oxi', 3, 3, 'RIGHT'), e = foe('enemy_1045_hammer', u.tileR, u.tileC + 1); u.skill.setSpTotal(u.skill.spCost * 5); window.advance(1);
    b.dealDamage(e, u, { amount: 900, type: 'phys', isAttack: true, applyWay: 'melee' }); return [['guard', .15], ['answer', .3], ['answer-later', .3]];` },
  'talulah-3': { squad: [['char_4247_oxi', 3]], set: `
    const u = about('char_4247_oxi', 3, 3, 'RIGHT'); const e = foe('enemy_1045_hammer', u.tileR, u.tileC + 5); foe('enemy_1045_hammer', u.tileR + 1, u.tileC + 5); b.dealDamage(u, e, { amount: 1000, type: 'element', element: 'burn' }); cast(u);
    until(() => b.projectiles.list.some(p => p.source === u)); return [['wave', .5], ['wave-later', 1], ['burst', .8], ['late', 19]];` },
  'clementia-2': { squad: [['char_4231_clemnt', 2]], set: `
    const u = put('char_4231_clemnt', 3, 3, 'RIGHT'); foe('enemy_1045_hammer', 3, 4); foe('enemy_1045_hammer', 3, 5.2); window.advance(.5); cast(u);
    until(() => b.projectiles.list.some(p => p.source === u)); return [['pod', .6], ['pod-later', .6], ['pool', .8], ['fight', 1.5]];` },
  'clementia-3': { squad: [['char_4231_clemnt', 3]], set: `
    const u = put('char_4231_clemnt', 3, 3, 'RIGHT'), e = foe('enemy_1045_hammer', 3, 7); foe('enemy_1045_hammer', 3, 4.2); window.advance(.5); cast(u);
    b.dealDamage(u, e, { amount: 1000, type: 'element', element: 'erosion' }); return [['sea', .6], ['sea-later', .8], ['sea-last', 1.2]];` },
  territoria: { squad: [['char_4246_dminon', 1]], set: `
    const u = put('char_4246_dminon', 3, 3, 'RIGHT'); window.u = u; foe('enemy_1045_hammer', 3, 4); foe('enemy_1045_hammer', 3, 5); window.advance(1.2); cast(u); return [['kingdom', .8], ['kingdom-later', 1]];`, after: `
    b.retreat(window.u); return [['collapse', .15], ['collapse-later', .3]];` },
  'territoria-3': { squad: [['char_4246_dminon', 3], ['char_136_hsguma', 1]], set: `
    const u = put('char_4246_dminon', 3, 3, 'RIGHT'), g = about('char_136_hsguma', 3, 4, 'RIGHT'); foe('enemy_1045_hammer', 3, 5); const far = foe('enemy_1045_hammer', 3, 8); window.advance(1); cast(u); window.advance(.3);
    b.dealDamage(far, g, { amount: 100, type: 'phys', isAttack: true, applyWay: 'ranged' }); return [['spread', .1], ['spread-later', 1]];` },
  'toska-1': { squad: [['char_4244_tocka', 1], ['char_136_hsguma', 1]], set: `
    const g = about('char_136_hsguma', 3, 4, 'RIGHT'), u = about('char_4244_tocka', 3, 3, 'RIGHT'); window.g = g; window.e = foe('enemy_1045_hammer', 3, 5.4); u.skill.setSpTotal(u.skill.spCost); until(() => g.buffs.some(x => x.key === 'tocka:guard'), 8); return [['held', .2], ['snow', .7]];`, after: `
    if (g.buffs.some(x => x.key === 'tocka:guard')) b.dealDamage(e, g, { amount: 100, type: 'phys', isAttack: true, applyWay: 'melee' }); return [['shield', .15], ['shield-later', .5]];` },
  'toska-3': { squad: [['char_4244_tocka', 3], ['char_136_hsguma', 1], ['char_103_angel', 3]], set: `
    const g = about('char_136_hsguma', 3, 4, 'RIGHT'), u = about('char_4244_tocka', 3, 3, 'RIGHT'), a = about('char_103_angel', 4, 4, 'RIGHT'); foe('enemy_1045_hammer', 3, 5); foe('enemy_1045_hammer', 3, 5.3); window.advance(1); cast(u); return [['spring', 1.2]];`, after: `
    const a = b.allyUnits.find(x => x.defId === 'char_103_angel'); until(() => { if (!a.skill.active) { a.skill.setSpTotal(a.skill.spCost); b.activateOperator(a.defId); } return a.skill.active; }); return [['bloom', .15], ['bloom-later', 1]];` },
  'morpheus-1': { squad: [['char_4152_morphs', 1]], set: `
    const u = about('char_4152_morphs', 3, 3, 'RIGHT'); foe('enemy_1045_hammer', u.tileR, u.tileC + 2); foe('enemy_1045_hammer', u.tileR, u.tileC + 1.4); u.mem.morphs.rise(null); u.mem.morphs.rise(null); return [['rise', .15], ['kaltons', 1.5]];`, after: `
    const u = b.allyUnits.find(x => x.defId === 'char_4152_morphs'); u.skill.setSpTotal(u.skill.spCost); b.activateOperator(u.defId); return [['stars', .5], ['stars-later', .4]];` },
  'morpheus-2': { squad: [['char_4152_morphs', 2]], set: `
    const u = about('char_4152_morphs', 3, 3, 'RIGHT'), e = foe('enemy_1045_hammer', u.tileR, u.tileC + 2); window.e = e; foe('enemy_1045_hammer', u.tileR, u.tileC + 1.4); window.advance(.5); cast(u); b.applyStatus(e, 'sleep', { source: u, duration: 4 }); return [['nightmare', .5], ['nightmare-later', .6]];`, after: `
    b.dealDamage(b.allyUnits.find(x => x.defId === 'char_4152_morphs'), e, { amount: e.s.maxHp * .5, type: 'true' }); return [['wake', .12], ['wake-later', .2]];` },
  'morpheus-3': { squad: [['char_4152_morphs', 3]], set: `
    const u = about('char_4152_morphs', 3, 3, 'RIGHT'); foe('enemy_1045_hammer', u.tileR, u.tileC + 2); foe('enemy_1045_hammer', u.tileR, u.tileC + 1.4); window.advance(.5); cast(u); return [['four', .4], ['four-later', 1.2]];`, after: `
    const k = b.allyUnits.find(x => x.defId === 'token_10073_morphs_ghost'); b.kill(k, null); return [['bump', .3], ['bump-later', .4]];` },
  faust: { squad: [['char_136_hsguma', 1], ['char_147_shining', 3]], set: `
    const tank = put('char_136_hsguma', 3, 3, 'RIGHT'); hold(tank, { invulnerable: false });
    const f = foe('enemy_1508_faust', 3, 7); window.f = f;
    until(() => b.projectiles.list.some(p => p.source === f)); return [['normal', .12], ['normal-later', .1]];` },
  'faust-cloak': { squad: [['char_136_hsguma', 1]], set: `
    const f = foe('enemy_1508_faust', 3, 7), s = foe('enemy_1508_faust', 3, 4), plain = foe('enemy_1045_hammer', 5, 7), hidden = foe('enemy_1045_hammer', 5, 5, { noMove: true, stealth: true });
    b.removeBuff(s, 'faust_t_invi'); window.f = f; window.advance(1.5); return [['on', .3], ['on-later', .8], ['on-last', .5]];`, after: `
    b.removeBuff(f, 'faust_t_invi'); return [['off', .12]];` },
  'faust-strong': { squad: [['char_136_hsguma', 1]], set: `
    put('char_136_hsguma', 3, 3, 'RIGHT'); const f = foe('enemy_1508_faust', 3, 7);
    until(() => f.profile.attackVisual === 'Skill_1' && f.atkAnim !== 0 && b.projectiles.list.some(p => p.source === f), 60); return [['strong', .12], ['strong-later', .1], ['strong-hit', .22]];` },
  turrets: { squad: [['char_136_hsguma', 1]], set: `
    put('char_136_hsguma', 3, 3, 'RIGHT');
    for (const k of [1, 2, 3, 4, 5, 6, 8]) b.stageTurrets.activate('trap_007_ballis#' + k);
    window.advance(.5);
    until(() => [...b.stageTurrets.entries.values()].some(d => d.cast != null)); window.advance(.2);
    return [['charging', .1], ['fired', 1.2], ['flying', .3]];` },
  'lappland-rest': { squad: [['char_1038_whitw2', 1]], set: `
    const u = about('char_1038_whitw2', 4, 3, 'RIGHT'); window.advance(1.5); window.u = u; return [['wolves', .5]];`, after: `
    foe('enemy_1045_hammer', 3, 5); until(() => b.projectiles.list.some(p => p.visual === 'drone')); return [['leap', .55], ['bite', .2]];` },
  'lappland-1': { squad: [['char_1038_whitw2', 1]], set: `
    const u = about('char_1038_whitw2', 4, 3, 'RIGHT'); window.advance(1.5); for (const c of [5, 9]) foe('enemy_1045_hammer', 3, c); cast(u); until(() => u.mem.lapplandController.slots.some(s => s.lock)); return [['lock', .15], ['lock-later', .3], ['lock-last', 1]];` },
  'lappland-2': { squad: [['char_1038_whitw2', 2]], set: `
    const u = about('char_1038_whitw2', 4, 3, 'RIGHT'); window.advance(1.5); for (const c of [4, 5, 6]) foe('enemy_1045_hammer', 3, c); cast(u); until(() => u.mem.lapplandController.slots.some(s => s.lock)); return [['pack', .15], ['pack-later', .3], ['pack-last', 1]];` },
  'lappland-3': { squad: [['char_1038_whitw2', 3]], set: `
    const u = about('char_1038_whitw2', 4, 3, 'RIGHT'); window.advance(1.5); foe('enemy_1045_hammer', 2, 7); foe('enemy_1045_hammer', 5, 8); cast(u); until(() => u.mem.lapplandController.s3.drones.length); return [['out', .3], ['run', .8], ['chase', .6], ['bite', 1.5]];` },
  'goldenglow-3': { squad: [['char_377_gdglow', 3]], set: `
    const u = about('char_377_gdglow', 4, 3, 'RIGHT'); window.advance(1.5); for (const c of [6, 9]) foe('enemy_1045_hammer', 3, c); window.advance(.2); cast(u);
    until(() => u.mem.gdglowSlots.some(s => s.lock)); return [['sent', .7], ['sent-later', .15], ['sent-last', 2]];` },
  'kjera-2': { squad: [['char_4013_kjera', 2]], set: `
    const u = about('char_4013_kjera', 4, 3, 'RIGHT'); window.advance(1.5); cast(u); window.advance(.8); window.u = u; return [['home', .3]];`, after: `
    foe('enemy_1045_hammer', 3, 5); until(() => u.mem.kjeraDrones.some(Boolean)); return [['sent', .8], ['sent-later', .2]];` },
  'rockrock-2': { squad: [['char_4040_rockr', 2]], set: `
    const u = about('char_4040_rockr', 4, 3, 'RIGHT'); window.advance(1.5); foe('enemy_1045_hammer', 3, 5); cast(u); until(() => u.mem.rockDrone); return [['sent', .8], ['overload', 12]];` },
  'click-2': { squad: [['char_328_cammou', 2]], set: `
    const u = about('char_328_cammou', 4, 3, 'RIGHT'); window.advance(1.5); foe('enemy_1045_hammer', 3, 5); cast(u); until(() => u.mem.clickDrone); return [['sent', .15], ['sent-later', .4]];` },
  'timeslot-2': { squad: [['char_4236_tmslot', 2]], set: `
    const u = about('char_4236_tmslot', 4, 3, 'RIGHT'); window.advance(1.5); foe('enemy_1045_hammer', 3, 5); cast(u); until(() => u.mem.tmslot.slots.some(s => s.target)); return [['sent', .75], ['sent-later', .15]];` },
  'drones-rest': { squad: [['char_377_gdglow', 3], ['char_4013_kjera', 2], ['char_4040_rockr', 2], ['char_328_cammou', 2], ['char_4054_malist', 2]], set: `
    ['char_377_gdglow', 'char_4013_kjera', 'char_4040_rockr', 'char_328_cammou', 'char_4054_malist'].forEach((id, i) => about(id, 3, 2 + i, 'RIGHT')); window.advance(2); return [['still', .5]];` },
  'splash-dusk': { squad: [['char_2015_dusk', 1]], set: `
    const u = about('char_2015_dusk', 4, 3, 'RIGHT'); window.advance(1.5); foe('enemy_1045_hammer', 3, 5); foe('enemy_1045_hammer', 3, 6); until(() => [...b.enemies].some(e => e.hp < e.s.maxHp)); return [['hit', .02], ['hit-later', .15]];` },
  'splash-rosmontis': { squad: [['char_391_rosmon', 3]], set: `
    const u = about('char_391_rosmon', 4, 3, 'RIGHT'); window.advance(1.5); foe('enemy_1045_hammer', 3, 5); foe('enemy_1045_hammer', 3, 6); cast(u); until(() => [...b.enemies].some(e => e.hp < e.s.maxHp)); return [['hit', .02], ['hit-later', .15]];` },
  'splash-lava': { squad: [['char_1011_lava2', 1]], set: `
    const u = about('char_1011_lava2', 4, 3, 'RIGHT'); window.advance(1.5); foe('enemy_1045_hammer', 3, 5); foe('enemy_1045_hammer', 3, 6); until(() => [...b.enemies].some(e => e.hp < e.s.maxHp)); return [['hit', .02], ['hit-later', .15]];` },
  'worn-operators': { squad: [['char_1041_angel2', 1], ['char_1039_thorn2', 1], ['char_1046_sbell2', 1], ['char_1001_amiya2', 1], ['char_4214_cairn', 1], ['char_4136_phonor', 1], ['char_2015_dusk', 1], ['char_4019_ncdeer', 1]], set: `
    ['char_1041_angel2', 'char_1039_thorn2', 'char_1046_sbell2', 'char_1001_amiya2', 'char_4214_cairn', 'char_4136_phonor', 'char_2015_dusk', 'char_4019_ncdeer'].forEach((id, i) => about(id, 2 + i % 3, 1 + i, 'RIGHT')); window.advance(2.5); return [['still', .5], ['still-later', 1]];` },
  'worn-ways': { squad: [['char_1041_angel2', 1], ['char_1039_thorn2', 1], ['char_4136_phonor', 1], ['char_2015_dusk', 1]], set: `
    about('char_1041_angel2', 3, 2, 'LEFT'); about('char_1039_thorn2', 3, 4, 'UP'); about('char_4136_phonor', 2, 3, 'LEFT'); about('char_2015_dusk', 2, 5, 'UP'); window.advance(2.5); return [['still', .5]];` },
  'worn-dcolle': { stage: '13-16', squad: [['char_010_chen', 1]], set: `const ids = ['enemy_1366_dcolle']; ids.forEach((id, i) => foe(id, 3, 4 + 2 * i)); window.advance(2.5); return [['still', .5]];` },
  'worn-lrdead': { stage: '14-18', squad: [['char_010_chen', 1]], set: `const ids = ['enemy_1553_lrdead']; ids.forEach((id, i) => foe(id, 3, 4 + 2 * i)); window.advance(2.5); return [['still', .5]];` },
  'worn-mpwrj': { stage: '15-14', squad: [['char_010_chen', 1]], set: `const ids = ['enemy_10075_mpwrj_2']; ids.forEach((id, i) => foe(id, 3, 4 + 2 * i)); window.advance(2.5); return [['still', .5]];` },
  'worn-mirbst': { stage: '16-12', squad: [['char_010_chen', 1]], set: `const ids = ['enemy_1571_mirbst']; ids.forEach((id, i) => foe(id, 3, 4 + 2 * i)); window.advance(2.5); return [['still', .5]];` },
  'worn-uacomd': { stage: '16-7', squad: [['char_010_chen', 1]], set: `const ids = ['enemy_10125_uacomd']; ids.forEach((id, i) => foe(id, 3, 4 + 2 * i)); window.advance(2.5); return [['still', .5]];` },
  'worn-skills': { squad: [['char_4191_tippi', 2], ['char_4222_taraxa', 2], ['char_1023_ghost2', 3], ['char_4088_hodrer', 3]], set: `
    const all = ['char_4191_tippi', 'char_4222_taraxa', 'char_1023_ghost2', 'char_4088_hodrer'].map((id, i) => about(id, 3, 2 + i, 'RIGHT')); window.advance(3); foe('enemy_1045_hammer', 3, 7); for (const u of all) u.skill.sp = u.skill.spCost; window.advance(1); for (const u of all.slice(1)) if (!b.activateOperator(u.defId)) throw Error('No skill: ' + u.defId); return [['cast', 1], ['cast-later', 1.5]];` },
  'ines-shots': { squad: [['char_4087_ines', 1], ['char_136_hsguma', 1]], set: `
    const u = put('char_4087_ines', 3, 3, 'RIGHT'); foe('enemy_1045_hammer', 3, 5);
    let hit = 0; b.on('damaged', h => { if (h.source === u) hit++; }); until(() => hit); return [['hit', 0], ['hit-later', .12]];` },
  'haruka-summons': { squad: [['char_4202_haruka', 3], ['char_2023_ling', 3], ['char_136_hsguma', 1]], set: `
    const h = about('char_4202_haruka', 3, 3, 'RIGHT'); about('char_2023_ling', 3, 3, 'RIGHT'); about('char_136_hsguma', 2, 4, 'RIGHT');
    b.addDp('arkpedia', 99); window.deploySummon(b, 'summon:char_2023_ling', 3, 5, 'RIGHT'); window.advance(1); cast(h); window.advance(8);
    const has = u => u.buffs.some(x => x.key.startsWith('haruka:bubble')), of = kind => b.allyUnits.filter(u => u.alive && u.kind === kind);
    if (!b.alliesInGrid(h).some(u => u.kind === 'token') || of('token').some(has) || !of('op').every(has)) throw Error('Bubbles on ' + b.allyUnits.filter(has).map(u => u.defId)); return [['bubbles', 0]];` },
  'haruka-sizes': { squad: [['char_4202_haruka', 3], ['char_017_huang', 1], ['char_1038_whitw2', 1], ['char_136_hsguma', 1]], set: `
    const all = ['char_017_huang', 'char_136_hsguma', 'char_1038_whitw2'].map((id, i) => about(id, 3, 3 + i, 'RIGHT')), h = about('char_4202_haruka', 4, 4, 'RIGHT'); window.advance(1.5); cast(h);
    foe('enemy_1508_faust', 3, 8); until(() => all.filter(u => u.buffs.some(x => x.key.startsWith('haruka:bubble'))).length > 1, 60); return [['same', .6], ['same-later', .8]];` },
  haruka: { squad: [['char_4202_haruka', 2], ['char_136_hsguma', 1]], set: `
    const tank = put('char_136_hsguma', 3, 3, 'RIGHT'), h = put('char_4202_haruka', 4, 3, 'RIGHT'); window.advance(1.5);
    cast(h); window.advance(1);
    foe('enemy_1508_faust', 3, 7); until(() => tank.buffs.some(x => x.key.startsWith('haruka:bubble')), 60);
    window.tank = tank; return [['bubble', .6], ['bubble-later', .5]];`, after: `
    until(() => !tank.buffs.some(x => x.key.startsWith('haruka:bubble')), 60); return [['burst', .06], ['burst-later', .15]];` },
  ines: { squad: [['char_4087_ines', 3], ['char_136_hsguma', 1]], set: `
    put('char_4087_ines', 3, 3, 'RIGHT'); foe('enemy_1508_faust', 3, 5); foe('enemy_1508_faust', 5, 7);
    until(() => b.inesState?.sentry); return [['sentry', .8], ['sentry-later', 1]];` },
  lemuen: { squad: [['char_4193_lemuen', 3]], set: `
    const u = put('char_4193_lemuen', 4, 4, 'RIGHT'); window.u = u; for (const [r, c] of [[3, 6], [4, 7], [2, 7], [5, 6]]) { const e = foe('enemy_1045_hammer', r, c, { noMove: true, disarm: true }); }
    window.advance(4); cast(u);
    until(() => u.mem.lemuenController.bombardment?.marks.length >= 3, 30); return [['locks', .3]];`, after: `
    until(() => u.mem.lemuenController.bombardment?.emitted.length, 60); return [['release', .15], ['falling', .12], ['impact', .2], ['impact-later', .25]];` },
  aim: { squad: [['char_4193_lemuen', 2]], set: `
    const u = put('char_4193_lemuen', 4, 4, 'RIGHT'); foe('enemy_1045_hammer', 4, 7, { noMove: true, disarm: true }).def.rank = 'ELITE';
    window.advance(4); cast(u);
    for (const e of b.enemies) e.hp = e.s.maxHp;
    until(() => u.mem.lemuenController.aiming?.state, 60); return [['aiming', .3], ['aiming-later', .6]];` },
  shots: { squad: [['char_124_kroos', 1], ['char_103_angel', 3], ['char_002_amiya', 1], ['char_010_chen', 2], ['char_017_huang', 1], ['char_213_mostma', 3], ['char_2012_typhon', 3]], set: `
    const all = []; for (const id of Object.keys(b.bench)) { b.addDp('arkpedia', 99); let u = null; for (let c = 3; c < 7 && !u; c++) for (let r = 1; r < 7 && !u; r++) if (!b.placementError(id, r, c)) u = put(id, r, c, 'RIGHT'); if (u) all.push(u); }
    for (const [r, c] of [[3, 7], [4, 7], [2, 7]]) foe('enemy_1045_hammer', r, c, { noMove: true, disarm: true });
    window.advance(1); return [['one', .3], ['two', .13], ['three', .13], ['four', .4], ['five', .13]];`, after: `
    for (const u of b.allyUnits) if (u.skill) { u.skill.sp = u.skill.spCost; b.activateOperator(u.defId); } return [['skill-one', .9], ['skill-two', .2], ['skill-three', .3], ['skill-four', .9]];` },
  conditions: { squad: [['char_136_hsguma', 1], ['char_208_melan', 1]], set: `
    const tank = put('char_136_hsguma', 3, 3, 'RIGHT'); b.addBuff(tank, { key: 'review:shield', shield: 9e5 });
    ['stun', 'freeze', 'sleep', 'cold', 'silence', 'bind', 'levitate', 'fear', 'fragile', 'sluggish', 'stealth', 'invulnerable'].forEach((status, i) =>
      b.addBuff(foe('enemy_1045_hammer', [2, 3, 4][i % 3], 5 + Math.floor(i / 3)), { key: 'review:' + status, status, flags: { [status]: true } }));
    window.advance(.6); return [['one', .3], ['two', .5]];` },
  strikes: { squad: [['char_010_chen', 3], ['char_017_huang', 2], ['char_172_svrash', 3], ['char_350_surtr', 3], ['char_112_siege', 2], ['char_1012_skadi2', 3], ['char_003_kalts', 3]], set: `
    // Each with an enemy right in front of it.
    const g = stage.data.stage.geometry, taken = new Set();
    for (const id of Object.keys(b.bench)) for (let c = 2; c < g.cols - 2 && !b.bench[id].unit; c++) for (let r = g.rows - 1; r >= 0 && !b.bench[id].unit; r--) {
      b.addDp('arkpedia', 99);
      if (taken.has(r + ',' + c) || b.placementError(id, r, c)) continue;
      put(id, r, c, 'RIGHT'); foe('enemy_1045_hammer', r, c + .7); taken.add(r + ',' + c).add(r + ',' + (c + 1));
    }
    if (b.allyUnits.length < 5) throw Error('Only placed ' + b.allyUnits.length);
    window.advance(1); return [['one', .3], ['two', .2], ['three', .2]];`, after: `
    for (const u of b.allyUnits) if (u.skill) { u.skill.sp = u.skill.spCost; b.activateOperator(u.defId); } return [['skill-one', .3], ['skill-two', .4], ['skill-three', .6], ['skill-four', .8]];` },
  shield: { squad: [['char_4230_mcnist', 2], ['char_136_hsguma', 1]], set: `
    const near = id => { for (const c of [4, 5, 6, 2, 1]) for (const r of [3, 4, 5, 2]) if (!b.placementError(id, r, c)) return put(id, r, c, 'RIGHT'); };
    const tank = put('char_136_hsguma', 3, 3, 'RIGHT'), u = near('char_4230_mcnist'); window.advance(1); cast(u);
    b.addBuff(tank, { key: 'review:hits', shieldHits: 3 }); foe('enemy_1508_faust', 3, 7);
    if (!(u.s.shield > 0)) throw Error('No barrier on Mechanist'); return [['up', .3], ['later', 3]];` },
};
// One stage for each kind of device the story places.
for (const id of ['7-10', '6-12', '1-7', '3-6', '9-10', '13-10', '15-3', '16-15', '12-10', '14-18'])
  SCENES[`devices-${id}`] = { stage: id, squad: [['char_123_fang', 1]], set: 'window.advance(6); return [["board", 0]];' };
// Enemies that are objects, which the client draws without a body.
for (const [id, enemy] of [['13-10', 'enemy_1370_bmbcar2'], ['9-15', 'enemy_1177_dufrbl'], ['14-2', 'enemy_1420_lrmm'], ['14-21', 'enemy_1432_lrccon'], ['15-10', 'enemy_10082_mpweak'], ['17-10', 'enemy_10211_murad']])
  SCENES[`object-${id}`] = { stage: id, squad: [['char_123_fang', 1]], set: `window.advance(1); const g = stage.data.stage.geometry;
    foe('${enemy}', Math.floor(g.rows / 2), Math.floor(g.cols / 2)); window.advance(.5); return [['board', .1]];` };
const library = JSON.parse(await readFile(new URL('../../data/arkpedia-operators.json', import.meta.url)));
/** The operator at its highest level with skill `n` at mastery 3, as the squad screen would store it. */
async function build([id, n]) {
  const op = JSON.parse(await readFile(new URL(`../../data/arkpedia-stage-library/objects/${library.operators[id]}.json`, import.meta.url)));
  return { ...defaultBuild(op), skillId: (op.skills[n - 1] ?? op.skills.at(-1))?.id ?? null };
}
const wanted = arg('--only')?.split(',') ?? Object.keys(SCENES);
const browser = await puppeteer.launch({ executablePath, headless: true, args: ['--enable-unsafe-swiftshader'] });
async function open(squad, stage = '5-10') {
  const context = await browser.createBrowserContext(), page = await context.newPage(), errors = [];
  page.on('pageerror', e => errors.push(e.stack ?? e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await page.setViewport(phone ? { width: 844, height: 390, isMobile: true, hasTouch: true, deviceScaleFactor: 2 } : { width: 1440, height: 900 });
  await page.evaluateOnNewDocument(squad => { localStorage.setItem('arkpedia.simulator.squad', squad); Element.prototype.requestFullscreen = async () => {}; },
    JSON.stringify({ operators: await Promise.all(squad.map(build)), support: null }));
  await page.goto(`${origin}/arkpedia/?stage=${stage}#squad`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('#start:not(:disabled)', { timeout: 60000 });
  await page.evaluate(async () => {
    const { StandardBattle } = await import('/sim/arkpedia.js'), old = StandardBattle.prototype.setViewport;
    StandardBattle.prototype.setViewport = function (...a) { window.b = this; return old.apply(this, a); };
  });
  await page.click('#start');
  await page.waitForFunction(() => window.b && document.querySelector('#pause'), { timeout: 20000 }).catch(async () => { throw Error('No battle: ' + await page.evaluate(() => document.querySelector('#prep-error')?.textContent) + errors); });
  await page.evaluate(async () => {
    const { StageRenderer } = await import('/arkpedia/renderer.js'), render = StageRenderer.prototype.render;
    window.stage = await new Promise(done => { StageRenderer.prototype.render = function (...a) { StageRenderer.prototype.render = render; done(this); return render.apply(this, a); }; });
    // The app stays paused; the script advances battle and picture together, as its own frame loop does.
    // What the replay does when it has skipped to a moment: the picture starts over from the battle as it stands.
    window.arrive = () => { stage.clear({ standing: true, zones: stage.zones }); stage.render(b, 0, [], 0); };
    window.advance = seconds => { for (let t = 0; t < seconds - 1e-9; t += b.dt) { b.step(); stage.render(b, b.dt, b.drainEvents(), b.dt); } };
  });
  return { context, page, errors };
}
const battleErrors = page => page.evaluate(() => b.errors.map(e => String(e.stack ?? e.message ?? e)));
async function shoot(name) {
  const scene = SCENES[name], { context, page, errors } = await open(scene.squad, scene.stage);
  await page.waitForFunction(ids => ids.every(id => [...stage.preloaded.keys()].some(k => k.includes(id))), { timeout: 60000 }, scene.squad.map(s => s[0]));
  await page.waitForFunction(() => stage.battleEffects.art.idle, { timeout: 30000 });
  await page.evaluate(async () => { await stage.artReady; window.deploySummon = (await import('/sim/content/arkpedia-summon-deck.js')).deployRegularSummon; });
  for (const step of [scene.set, scene.after]) {
    if (!step) continue;
    const moments = await page.evaluate((hold, code) => { try { return new Function('b', hold + code)(b); } catch (e) { throw Error(e.stack); } }, HOLD, step);
    await page.waitForFunction(() => b.units.filter(u => u.alive).every(u => u.kind === 'device' || stage.views.get(u.id)?.actor.constructor.name !== 'FallbackActor' || stage.views.get(u.id).actor.modelled), { timeout: 15000 }).catch(async () => errors.push('still a placeholder: ' + await page.evaluate(() => [...new Set(b.units.filter(u => u.alive && u.kind !== 'device' && stage.views.get(u.id)?.actor.constructor.name === 'FallbackActor' && !stage.views.get(u.id).actor.modelled).map(u => u.kind + ' ' + u.defId + ' ' + u.def?.name))].join(', '))));
    for (const [label, seconds] of moments) {
      await page.evaluate(s => { try { window.advance(s); } catch (e) { throw Error(e.stack); } }, seconds);
      await page.screenshot({ path: `${out}/${name}-${label}${phone ? '-phone' : ''}.png` });
      if (!skip) continue;
      await page.evaluate(() => window.arrive());
      await page.screenshot({ path: `${out}/${name}-${label}-skipped${phone ? '-phone' : ''}.png` });
    }
  }
  errors.push(...await battleErrors(page));
  await context.close();
  return errors;
}
/** Twenty battle seconds of a group of operators among enemies. Returns what its effects did, for the summary. */
async function sweep(ids) {
  const { context, page, errors } = await open(ids.map(id => [id, Number(arg('--skill') ?? 3)]));
  await page.waitForFunction(() => stage.battleEffects.art.idle, { timeout: 30000 });
  const seen = await page.evaluate((hold, ids, skip) => {
    const { foe, until } = new Function('b', `${hold} return { foe, until };`)(b), g = stage.data.stage.geometry, tiles = [];
    const effects = stage.battleEffects, launch = effects.launch, art = effects.art, play = art.play, seen = { placed: 0, original: 0, notHere: 0, shots: 0, strong: 0, cast: 0, ms: 0, frames: 0, slowest: 0, unplaced: [] };
    // Only the drawing calls are left out: every effect is still computed.
    stage.pixi.renderer.render = () => {}; stage.three.render = () => {};
    effects.launch = function (shot, style) { seen.shots++; if (style.strong) seen.strong++; return launch.call(this, shot, style); };
    art.play = function (...a) { const effect = play.apply(this, a); if (effect) seen.original++; else if (a[0]) seen.notHere++; return effect; };
    const update = effects.update;
    effects.update = function (...a) { const t = performance.now(); update.apply(this, a); const ms = performance.now() - t; seen.ms += ms; seen.frames++; seen.slowest = Math.max(seen.slowest, ms); };
    for (const [r, c] of [[3, 5], [3, 6], [4, 6], [5, 6], [2, 6]]) foe('enemy_1045_hammer', r, c);
    for (let r = 0; r < g.rows; r++) for (let c = 1; c < 8; c++) tiles.push([r, c]);
    for (const id of ids) {
      b.addDp('arkpedia', 99);
      const spot = tiles.find(([r, c]) => !b.placementError(id, r, c));
      if (spot && b.deployOperator(id, ...spot, 'RIGHT')) { seen.placed++; tiles.splice(tiles.indexOf(spot), 1); } else seen.unplaced.push(id);
    }
    for (let t = 0; t < 20; t += .5) {
      for (const id of ids) { const u = b.bench[id]?.unit; if (u?.alive && !u.skill.active && t % 6 === 3) { u.skill.sp = u.skill.spCost; if (b.activateOperator(id)) seen.cast++; } }
      window.advance(.5);
      if (skip && t % 5 === 2) window.arrive();
    }
    return seen;
  }, HOLD, ids, skip);
  errors.push(...await battleErrors(page));
  await context.close();
  return { errors, seen };
}
try {
  const failed = {}, refused = [];
  if (process.argv.includes('--sweep')) {
    const ids = arg('--only')?.split(',') ?? Object.keys(library.roster), groups = [], total = {};
    for (let i = 0; i < ids.length; i += 7) groups.push(ids.slice(i, i + 7));
    await Promise.all([0, 1, 2].map(async () => { for (let group; (group = groups.shift());) {
      const { errors, seen } = await sweep(group).catch(error => ({ errors: [error.message], seen: {} }));
      // The simulator itself may refuse an operator on a stage (a mechanic not yet reviewed there): the others go alone.
      if (errors[0]?.startsWith('No battle')) { if (group.length > 1) groups.push(...group.map(id => [id])); else refused.push(`${group}: ${errors[0]}`); continue; }
      if (errors.length) failed[group.join()] = [...new Set(errors)];
      for (const [k, v] of Object.entries(seen)) total[k] = k === 'slowest' ? Math.max(total[k] ?? 0, v) : k === 'unplaced' ? [...total[k] ?? [], ...v] : (total[k] ?? 0) + v;
    } }));
    console.log(JSON.stringify({ operators: ids.length, ...total, msPerFrame: total.ms / total.frames, refused }));
  }
  // Two pages at once: each draws with software WebGL.
  const queue = process.argv.includes('--sweep') ? [] : [...wanted];
  await Promise.all([0, 1].map(async () => { for (let name; (name = queue.shift());) { const e = await shoot(name).catch(error => [error.stack ?? error.message]); if (e.length) failed[name] = e; } }));
  assert.deepEqual(failed, {});
  if (!process.argv.includes('--sweep')) console.log(`Photographed ${wanted.join(', ')} in ${out}`);
} finally {
  // Chrome sometimes keeps its connection open after the last battle; the review is done either way.
  await Promise.race([browser.close(), new Promise(done => setTimeout(done, 3000))]);
  browser.process()?.kill();
}
process.exit();
