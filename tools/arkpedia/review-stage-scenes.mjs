// SPDX-License-Identifier: GPL-3.0-or-later
// Draws the board of many stages, with what moves on it, in one page and puts them on contact sheets, each beside the game's own preview where there is one.
// Usage: ARKPEDIA_REVIEW_CHROME=<chrome> node tools/arkpedia/review-stage-scenes.mjs --only 5-10,1-7 [--previews <dir>] [--out <dir>] [--sheet 12]
// Without --only every stage with a pinned scene is drawn and only its errors are reported, unless --sheets asks for the pictures too.
import puppeteer from 'puppeteer-core';
import { mkdir, readFile, readdir } from 'node:fs/promises';
import { resolve } from 'node:path';
const arg = name => { const i = process.argv.indexOf(name); return i > 0 ? process.argv[i + 1] : undefined; };
const origin = process.env.ARKPEDIA_REVIEW_ORIGIN ?? 'http://127.0.0.1:3187', executablePath = process.env.ARKPEDIA_REVIEW_CHROME;
if (!executablePath) throw Error('Set ARKPEDIA_REVIEW_CHROME to the Chrome executable.');
const pins = JSON.parse(await readFile(new URL('../../data/arkpedia-scene-art.json', import.meta.url)));
const ids = arg('--only')?.split(',') ?? Object.keys(pins.stages), pictures = !!arg('--only') || process.argv.includes('--sheets'), per = Number(arg('--sheet') ?? 12);
const out = resolve(arg('--out') ?? '.cache/arkpedia/stage-scenes'), previews = arg('--previews'); await mkdir(out, { recursive: true });
const known = previews ? await readdir(previews) : [];
const preview = async slug => { const id = slug.replace('_adverse_environment', ''), name = known.find(n => n === `${id}.webp`) ?? known.find(n => n.startsWith(`${id}_`)); return name ? `data:image/webp;base64,${(await readFile(`${previews}/${name}`)).toString('base64')}` : null; };
const browser = await puppeteer.launch({ executablePath, headless: true, args: ['--use-angle=metal', '--mute-audio'] });
const failed = {}, took = [];
async function sheet(group, n) {
  const page = await browser.newPage(); await page.setViewport({ width: 1280, height: 720 });
  try {
    await page.goto(`${origin}/arkpedia/?stage=0-1#squad`, { waitUntil: 'domcontentloaded' }); await page.waitForSelector('#start:not(:disabled)', { timeout: 60000 });
    await page.evaluate(async () => { document.body.innerHTML = '<div id="field" style="position:fixed;inset:0;width:960px;height:540px"></div><div id="sheet" style="display:grid;grid-template-columns:repeat(4,1fr);gap:4px;background:#222;color:#fff;font:14px sans-serif;width:1600px"></div>';
      for (const src of ['/vendor/pixi.min.js', '/vendor/pixi-spine.js']) await new Promise((done, no) => document.head.append(Object.assign(document.createElement('script'), { src, onload: done, onerror: () => no(Error(`Cannot load ${src}`)) }))); });
    for (const id of group) {
      const result = await page.evaluate(async (id, before, pictures) => {
        const { StageRenderer } = await import('/arkpedia/renderer.js'), { createStageLibraryLoader } = await import('/shared/arkpedia/stage-library.js');
        const get = window.got ??= { index: await (await fetch('/data/arkpedia-library.json')).json(), common: (await (await fetch('/data/arkpedia-operators.json')).json()).common, load: createStageLibraryLoader(fetch.bind(window)).load };
        const stage = await get.load(get.index.stages.find(s => s.id === id)), field = document.querySelector('#field'), start = performance.now(), warned = [], { warn, error: grave } = console;
        console.warn = console.error = (...a) => warned.push(a.map(String).join(' ').slice(0, 300));
        const board = new StageRenderer(field, { ...get.common, stage, }, () => {});
        try {
          await board.artReady; const ms = performance.now() - start, status = board.artStatus.textContent; await board.gatesReady;
          board.three.render(board.scene, board.camera); const { triangles, calls } = board.three.info.render, moving = board.stageEffects; let frame = 0, parts = 0;
          if (moving) {
            moving.update(1 / 60, 1 / 60);
            for (const end = performance.now() + 15000; !moving.art.idle; await new Promise(done => setTimeout(done, 20))) if (performance.now() > end) throw Error('The stage effects did not arrive');
            // What one frame of them costs, over two seconds of battle.
            moving.update(1 / 60, 1 / 60); const from = performance.now(); for (let i = 0; i < 120; i++) moving.update(1 / 60, 1 / 60); frame = (performance.now() - from) / 120;
            for (const effect of moving.art.running) for (const n of effect.nodes) parts += n.list.length;
            const named = [...(moving.level.map ?? []).map(m => m[0]), moving.level.screen].filter(Boolean); if (new Set(named).size !== moving.started.size) warned.push(`only ${moving.started.size} of ${named.length} effects`);
          }
          if (pictures) { const cell = document.createElement('div'), image = new Image(); canvas = document.createElement('canvas'), c = canvas.getContext('2d'); canvas.width = field.clientWidth; canvas.height = field.clientHeight;
            board.three.render(board.scene, board.camera); c.drawImage(board.three.domElement, 0, 0, canvas.width, canvas.height); board.pixi.renderer.render(board.pixi.stage); c.drawImage(board.pixi.view, 0, 0, canvas.width, canvas.height); image.src = canvas.toDataURL('image/webp', .85); image.style.width = '100%'; await image.decode(); cell.append(id, image);
            const old = document.createElement('div'); old.append(before ? 'game preview' : 'no preview'); if (before) { const i = new Image(); i.src = before; i.style.width = '100%'; await i.decode(); old.append(i); } document.querySelector('#sheet').append(cell, old); }
          return { ms, triangles, calls, frame, parts, wrong: [status, ...warned].filter(Boolean) };
        } finally { console.warn = warn; console.error = grave; try { board.destroy(); } catch {} field.replaceChildren(); }
      }, id, pictures ? await preview(id) : null, pictures).catch(error => ({ wrong: [error.message.slice(0, 300)] }));
      if (result.wrong.length) failed[id] = result.wrong; if (result.ms) took.push({ id, ...result });
    }
    if (pictures) { await page.evaluate(() => document.querySelector('#field').remove()); await page.setViewport({ width: 1600, height: 900 }); await (await page.$('#sheet')).screenshot({ path: `${out}/sheet-${String(n).padStart(2, '0')}.jpg`, type: 'jpeg', quality: 82 }); }
  } finally { await page.close(); }
}
const groups = []; for (let i = 0; i < ids.length; i += per) groups.push([groups.length, ids.slice(i, i + per)]);
try { await Promise.all([0, 1, 2].map(async () => { for (let next; (next = groups.shift());) await sheet(next[1], next[0]).catch(error => { failed[next[1].join()] = [error.message]; }); })); } finally { await browser.close(); }
const most = key => took.reduce((a, b) => b[key] > a[key] ? b : a, took[0]);
if (took.length) console.log(`${took.length} boards; slowest ${most('ms').id} ${Math.round(most('ms').ms)} ms; most triangles ${most('triangles').id} ${most('triangles').triangles}; most calls ${most('calls').id} ${most('calls').calls}; slowest effects ${most('frame').id} ${most('frame').frame.toFixed(2)} ms a frame; most particles ${most('parts').id} ${most('parts').parts}`);
console.log(Object.keys(failed).length ? JSON.stringify(failed, null, 1) : 'No errors.');
