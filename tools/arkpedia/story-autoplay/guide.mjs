#!/usr/bin/env node
// SPDX-License-Identifier: GPL-3.0-or-later
// Write a clear guide for stages the auto-player cleared: replay the stored plan, then one HTML page per stage with
// the squad (builds, skills, modules), every action in order with its time and DP, and a map snapshot after each
// deployment (operators with their facing, enemies where they stand at that moment).
//
// Usage: node tools/arkpedia/story-autoplay/guide.mjs --account <backup.json> --results <sweep.json>
//          [--stages 0-1,1-7] [--out .cache/story-autoplay/guide]
// Only results carrying a `plan` (run-story.mjs stores one) can be replayed.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createSession, prepareStage, play } from './autoplay.mjs';

const args = Object.fromEntries(process.argv.slice(2).reduce((acc, a, i, all) => {
  if (a.startsWith('--')) acc.push([a.slice(2), all[i + 1] && !all[i + 1].startsWith('--') ? all[i + 1] : true]);
  return acc;
}, []));
if (!args.account || !args.results) throw Error('--account and --results are required');
const out = args.out ?? '.cache/story-autoplay/guide';
const results = JSON.parse(readFileSync(args.results, 'utf8'));
const manifest = JSON.parse(readFileSync(new URL('../../../data/arkpedia-library.json', import.meta.url)));
const entries = new Map(manifest.stages.map(e => [e.id, e]));
const wanted = args.stages ? String(args.stages).split(',') : Object.keys(results);
const stages = wanted.filter(id => results[id]?.reason === 'cleared' && results[id].plan);
const session = await createSession(args.account);
const ops = session.library.data.operators;
mkdirSync(out, { recursive: true });

const esc = s => String(s ?? '').replace(/[&<>"]/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[ch]);
const clock = t => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;
const rank = r => r > 7 ? `M${r - 7}` : `Lv${r}`;
const ARROW = { RIGHT: [1, 0], LEFT: [-1, 0], UP: [0, -1], DOWN: [0, 1] };
const ROLE_COLOR = { blocker: '#c0504d', vanguard: '#d08b2c', medic: '#4f9a5a', ranged: '#3c78b4' };

/** Map snapshot of the battle as SVG: tiles, spawns/goals, operators (number + facing), enemies (dots). */
function snapshot(b, numbers, highlight = null) {
  const { r0, r1, c0, c1 } = b.rect, S = 22, L = 14, W = (c1 - c0 + 1) * S + L, H = (r1 - r0 + 1) * S + L;
  const X = c => L + (c - c0) * S, Y = r => L + (r1 - r) * S;
  const parts = [];
  // Chessboard labels: columns A.. from the left, rows 1.. from the top (tileLabel).
  for (let c = c0; c <= c1; c++) parts.push(`<text x="${X(c) + S / 2}" y="10" text-anchor="middle" font-size="9" fill="#666">${String.fromCharCode(65 + c - c0)}</text>`);
  for (let r = r0; r <= r1; r++) parts.push(`<text x="6" y="${Y(r) + S / 2 + 3}" text-anchor="middle" font-size="9" fill="#666">${r1 - r + 1}</text>`);
  for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) {
    const t = b.grid.tile(r, c), key = String(t.key ?? '');
    const fill = /end/.test(key) ? '#3b6fd1' : /start/.test(key) ? '#c43c3c'
      : t.build === 'MELEE' ? '#9a9a90' : t.build === 'RANGED' ? '#c9c6b8' : t.pass === 'ALL' ? '#6e6e68' : '#2c2c2a';
    parts.push(`<rect x="${X(c)}" y="${Y(r)}" width="${S - 1}" height="${S - 1}" fill="${fill}"/>`);
  }
  for (const [id, n] of numbers) {
    const u = b.bench[id]?.unit;
    if (!u?.alive || !u.deployed) continue;
    const cx = X(u.tileC) + S / 2, cy = Y(u.tileR) + S / 2, [dx, dy] = ARROW[u.dir] ?? [0, 0];
    const mine = highlight === id;
    parts.push(`<line x1="${cx}" y1="${cy}" x2="${cx + dx * S * .55}" y2="${cy + dy * S * .55}" stroke="#fff" stroke-width="3"/>`,
      `<circle cx="${cx}" cy="${cy}" r="${S * .38}" fill="${n.color}" stroke="${mine ? '#ffd84a' : '#111'}" stroke-width="${mine ? 3 : 1}"/>`,
      `<text x="${cx}" y="${cy + 4}" text-anchor="middle" font-size="11" font-weight="700" fill="#fff">${n.n}</text>`);
  }
  for (const e of b.enemies) {
    if (!e.alive || e.hidden || !Number.isFinite(e.x)) continue;
    parts.push(`<circle cx="${X(e.x) + S / 2}" cy="${Y(e.y) + S / 2}" r="4" fill="#ff5a5a" stroke="#300" stroke-width="1"><title>${esc(e.name)}</title></circle>`);
  }
  return `<svg viewBox="0 0 ${W} ${H}" style="max-width:100%;height:auto" width="${W}" height="${H}" role="img">${parts.join('')}</svg>`;
}

/** The tile as the map labels it: column letter from the left, row number from the top. */
const tileLabel = (b, r, c) => `${String.fromCharCode(65 + c - b.rect.c0)}${b.rect.r1 - r + 1}`;

function buildCell(build, stageOps) {
  const op = stageOps[build.id] ?? ops[build.id], skillIndex = op.skills.findIndex(s => s.id === build.skillId);
  const skill = skillIndex >= 0 ? `S${skillIndex + 1} ${esc(op.skills[skillIndex].levels[0].name)} (${rank(build.skillRank)})` : '—';
  const module = build.module ? `${esc(build.module.id.replace(/^uniequip_00(\d)_.*/, (_, n) => ['', '', 'X', 'Y', 'Δ'][n] ?? n))} stage ${build.module.stage}` : '—';
  return { op, skill, module };
}

const indexLine = (id, res, same) => { const entry = entries.get(id);
  return `<li><a href="${id}.html">${esc(entry?.code ?? id)} ${esc(entry?.name ?? '')}</a> ${res.robustSeeds ? `· seeds ${res.robustSeeds} · timing ${res.robustTiming}` : ''}${same ? '' : ' · <b>replay differs</b>'}</li>`; };
const index = new Map();
for (const id of stages) try {
  const res = results[id], entry = entries.get(id);
  const prepared = await prepareStage(session, id, res.plan.map(p => p.build));
  // Stage-supplied operators (fixed squads) live in the stage's own data.
  const stageOps = { ...ops, ...prepared.data.operators, ...(prepared.data.stage?.operators ?? {}) };
  const plan = res.plan.map(p => ({ ...p, op: stageOps[p.id] }));
  const numbers = new Map(plan.map((p, i) => [p.id, { n: i + 1, color: ROLE_COLOR[p.role] ?? '#777' }]));
  const b = prepared.make(1), log = [], shots = new Map();
  let seen = 0;
  const replay = play(b, plan, { devices: res.devices !== false, log, maxTime: 3600, onStep: battle => {
    for (; seen < log.length; seen++) if (log[seen].kind !== 'skill') shots.set(seen, snapshot(battle, numbers, log[seen].id));
  } });
  const squad = plan.map((p, i) => { const c = buildCell(p.build, stageOps); return `<tr><td>${i + 1}</td><td>${esc(c.op.name)}</td>
    <td>E${p.build.elite} Lv${p.build.level} · P${p.build.potential}</td><td>${c.skill}</td><td>${c.module}</td><td>${esc(p.role ?? '')}</td></tr>`; }).join('');
  const steps = log.map((a, i) => {
    const what = a.kind === 'deploy' || a.kind === 'redeploy'
      ? `${a.kind === 'redeploy' ? 'Redeploy' : 'Deploy'} <b>#${numbers.get(a.id)?.n} ${esc(a.name)}</b> on <b>${tileLabel(b, a.r, a.c)}</b>, facing ${a.dir.toLowerCase()}`
      : a.kind === 'skill' ? `Use <b>${esc(a.name)}</b>'s skill` : `Use stage device ${esc(a.id)}`;
    return `<li class="${a.kind}"><span class="t">${clock(a.t)}</span>${a.dp != null ? `<span class="dp">${a.dp} DP</span>` : ''}<span>${what}</span>${shots.has(i) ? `<div class="shot">${shots.get(i)}</div>` : ''}</li>`;
  }).join('');
  const same = replay.reason === 'cleared';
  const html = `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><title>${esc(entry?.code ?? id)} clear guide</title>
<style>body{font:14px/1.45 system-ui,sans-serif;max-width:900px;margin:24px auto;padding:0 16px;color:#1d1d1b}
table{border-collapse:collapse;width:100%;margin:8px 0 20px}td,th{border-bottom:1px solid #ddd;padding:4px 6px;text-align:left}
ol{list-style:none;padding:0}li{padding:6px 0;border-bottom:1px solid #eee}li.skill{color:#555;font-size:13px}
.t{display:inline-block;width:48px;font-variant-numeric:tabular-nums;font-weight:600}.dp{display:inline-block;width:64px;color:#666}
.shot{margin:6px 0 4px 0}.note{background:#f4f1e8;padding:8px 12px;border-radius:6px}</style></head><body>
<h1>${esc(entry?.code ?? id)} ${esc(entry?.name ?? '')}</h1>
<p class="note">Simulated clear: ${res.killed}/${res.total} enemies, ${res.leaked} leaked. ${res.robustSeeds ? `Exact timings with other battle seeds: cleared ${res.robustSeeds}. With up to 0.5 s delay on every action: cleared ${res.robustTiming}${+res.robustTiming.split("/")[0] < +res.robustTiming.split("/")[1] ? " (timing-sensitive: deploy and use skills on time, pausing if needed)" : ""}.` : ''}
${same ? '' : `<b>This replay did not clear (${esc(replay.reason)}): the guide may be out of date.</b>`}
Deploy in this order as soon as you have the DP; times are when the simulator did it. Manual skills are used as soon as they are ready.</p>
<h2>Squad</h2><table><tr><th>#</th><th>Operator</th><th>Build</th><th>Skill</th><th>Module</th><th>Role</th></tr>${squad}</table>
<p>Map: <span style="color:#c43c3c">■</span> spawn, <span style="color:#3b6fd1">■</span> goal, grey: melee tiles, light: ranged tiles; red dots: enemies; the line shows the facing.</p>
<h2>Steps</h2><ol>${steps}</ol></body></html>`;
  writeFileSync(`${out}/${id}.html`, html);
  index.set(id, indexLine(id, res, same));
  console.log(id, replay.reason, `${log.length} actions`);
} catch (error) {
  console.log(id, 'guide failed:', String(error?.message ?? error).slice(0, 160));
}
// The index lists every guide page in the folder, not only the stages written by this run.
for (const [id, res] of Object.entries(results)) {
  const page = `${out}/${id}.html`;
  if (index.has(id) || res?.reason !== 'cleared' || !existsSync(page)) continue;
  index.set(id, indexLine(id, res, !readFileSync(page, 'utf8').includes('This replay did not clear')));
}
const order = new Map(manifest.stages.map((e, i) => [e.id, i]));
const lines = [...index].sort(([a], [b]) => (order.get(a) ?? 1e9) - (order.get(b) ?? 1e9)).map(([, line]) => line);
writeFileSync(`${out}/index.html`, `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><title>Clear guides</title></head>
<body style="font:14px system-ui,sans-serif;max-width:900px;margin:24px auto"><h1>Clear guides</h1><ul>${lines.join('')}</ul></body></html>`);
