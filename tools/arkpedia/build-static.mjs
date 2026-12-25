#!/usr/bin/env node
// SPDX-License-Identifier: GPL-3.0-or-later
// The stage simulator as plain files any static host or CDN can serve: no Node server. The battle already runs in the
// browser (server/index.js only serves files), so the build:
//  - bundles public/arkpedia/app.js with esbuild, code-split: what a stage loads lazily (the renderer, each stage
//    device's runtime) stays a separate chunk. Hashed names, so hosts may cache code for good (dist/_headers);
//  - resolves the server's URL aliases (/sim/, /shared/, /js/, /vendor/) and the generated /data.js stand-in
//    (server/index.js DATA_SHIM_JS) at build time;
//  - leaves data JSON outside the bundle, at the same /data/ paths, and copies only what the browser reads;
//  - with --assets <template>, points pinned art at another host (data/arkpedia-asset-delivery.json), e.g.
//    https://assets.arkpedia.net/{repository}/{commit}/{path}.
//  - with --release story-alpha, ships only that release's stages (shared/arkpedia/release-scope.js) and labels the page.
//  - with --base /stage-simulator, puts everything under that path of the host, with the page at the path itself.
// Usage: node tools/arkpedia/build-static.mjs [--out dist] [--base <path>] [--release <name>] [--assets <template>] [--no-minify] [--code-only]
// Hosting note: the full stage library is ~21,500 content-addressed files, over Cloudflare Pages' 20,000-file limit;
// a release build is far below it. Serve a full dist/ from R2 (or Workers static assets on a paid plan).
import { build } from 'esbuild';
import { existsSync, readFileSync } from 'node:fs';
import { cp, mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import pathModule, { dirname, join, relative, resolve, sep, win32 } from 'node:path';
import { fileURLToPath } from 'node:url';
import { libraryObjects, releaseLibrary } from '../../shared/arkpedia/release-scope.js';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const DATA = join(ROOT, 'data') + sep;
/** URL prefixes server/index.js maps onto the checkout. */
const ALIASES = { '/sim/': 'server/sim/', '/shared/': 'shared/', '/js/': 'public/js/', '/vendor/': 'public/vendor/' };
/** Data the browser fetches by URL rather than imports (the imported files come from the bundle's metafile). */
// (arkpedia-mvp.json is only operator-library.js's fallback for snapshot QA and older deployments: not shipped.)
const FETCHED = ['arkpedia-library.json', 'arkpedia-stages.json', 'arkpedia-stage-art.json', 'arkpedia-operators.json', 'arkpedia-operator-text.json',
  'arkpedia-lappland-alter-prefabs.json', 'arkpedia-asset-delivery.json'];
/** Loaded as classic scripts (app.js script()), not imported. */
const SCRIPTS = ['pixi.min.js', 'pixi-spine.js'];
export const LEGAL = ['LICENSE', 'NOTICE.md', 'THIRD-PARTY-NOTICES.md'];

async function dataShim() {
  const source = await readFile(join(ROOT, 'server/index.js'), 'utf8'), m = source.match(/export const DATA_SHIM_JS = `([\s\S]*?)`;/);
  if (!m) throw Error('server/index.js has no DATA_SHIM_JS');
  return m[1];
}

const paths = (shim, base) => ({
  name: 'arkpedia-paths',
  setup(b) {
    b.onResolve({ filter: /^\/(sim|shared|js|vendor)\// }, args => {
      const prefix = Object.keys(ALIASES).find(p => args.path.startsWith(p));
      return { path: join(ROOT, ALIASES[prefix], args.path.slice(prefix.length)) };
    });
    // The sim's content modules import server/data.js; in a browser that is the stand-in over /sim/simdata.js.
    b.onResolve({ filter: /(^|\/)data\.js$/ }, args => {
      const target = args.path === '/data.js' ? join(ROOT, 'server/data.js') : resolve(args.resolveDir, args.path);
      return target === join(ROOT, 'server/data.js') ? { path: 'data.js', namespace: 'arkpedia-shim' } : undefined;
    });
    b.onLoad({ filter: /.*/, namespace: 'arkpedia-shim' }, () => ({ contents: shim, resolveDir: join(ROOT, 'server'), loader: 'js' }));
    // server/sim/simdata.js imports its Node loader only under IS_NODE; anything else importing it is an error.
    b.onResolve({ filter: /nodeData\.js$/i }, args => args.importer === join(ROOT, 'server/sim/simdata.js') ? { path: 'nodeData.js', namespace: 'arkpedia-node-only' }
      : { errors: [{ text: `Node-only module in the browser bundle (from ${args.importer})` }] });
    b.onLoad({ filter: /.*/, namespace: 'arkpedia-node-only' }, () => ({ contents: "throw Error('Node only');", loader: 'js' }));
    // Data stays JSON at its own URL: smaller to parse than the same object as JS, and cached apart from code.
    b.onResolve({ filter: /\.json$/ }, args => {
      const target = resolve(args.resolveDir, args.path);
      if (target.startsWith(DATA)) return { path: base + '/data/' + relative(DATA, target).split(sep).join('/'), external: true };
    });
  },
});

/** A browser address written without SITE_BASE (shared/arkpedia/site-paths.js): it would miss a site under a path. */
const ROOTED = /['"`=(]\/(?:data|vendor|arkpedia)\//;
const VIRTUAL_SCHEME = /^[a-z][a-z0-9+.-]+:/i;
const WINDOWS_DRIVE = /^[a-z]:[\\/]/i;
const isImport = line => /\bfrom\s*['"]|\bimport\s*\(?\s*['"]/.test(line);
export const rootedAddresses = source => source.split('\n').flatMap((line, i) =>
  ROOTED.test(line) && !isImport(line) && !/^\s*(?:\/\/|\*|\/\*)/.test(line) && !/PAGE_URL = /.test(line) ? [i + 1] : []);

/** Rewrites source-map entries relative to `root`, including cross-drive Windows paths, and rejects leaked host folders. */
export function normalizeSourceMap(map, mapFile, { root = ROOT, pathApi = pathModule } = {}) {
  const mapDir = pathApi.dirname(pathApi.resolve(mapFile));
  const local = root.replace(/[\\/]+$/, '').split(pathApi.sep).join('/');
  const sources = (map.sources ?? []).map(source => {
    if (/^file:/i.test(source)) {
      const target = pathApi === win32
        ? decodeURIComponent(new URL(source).pathname).replace(/^\/([a-z]:)/i, '$1').replace(/\//g, '\\')
        : fileURLToPath(source);
      return pathApi.relative(root, target).split(pathApi.sep).join('/');
    }
    if (VIRTUAL_SCHEME.test(source) && !WINDOWS_DRIVE.test(source)) return source;
    return pathApi.relative(root, pathApi.resolve(mapDir, source)).split(pathApi.sep).join('/');
  });
  const text = JSON.stringify({ ...map, sources });
  if (sources.some(source => source.startsWith('..') || pathApi.isAbsolute(source) || WINDOWS_DRIVE.test(source)) || text.includes(local)) {
    throw Error(`A source map names a folder of this computer: ${mapFile}`);
  }
  return text;
}

/** Builds the site into `out`. `codeOnly` stops after the bundle (tests); warnings fail the build. */
export async function buildStatic({ out = join(ROOT, 'dist'), base = '', assets, release, minify = true, codeOnly = false, log = console.log } = {}) {
if (base && !/^(\/[a-z0-9][a-z0-9-]*)+$/.test(base)) throw Error('--base must be a path like /stage-simulator, without a slash at the end');
// SITE holds the site's files; only the host's own files (_headers, the root redirect) go beside it.
const OUT = resolve(out), SITE = join(OUT, base), ASSETS = assets;
const copyData = async file => {
  await mkdir(dirname(join(SITE, 'data', file)), { recursive: true });
  await cp(join(DATA, file), join(SITE, 'data', file));
};
await rm(OUT, { recursive: true, force: true });
const result = await build({
  entryPoints: [join(ROOT, 'public/arkpedia/app.js')], bundle: true, splitting: true, format: 'esm', platform: 'browser', target: 'es2022',
  supported: { 'import-attributes': true }, outdir: join(SITE, 'arkpedia'), entryNames: '[name]-[hash]', chunkNames: 'chunks/[name]-[hash]',
  minify, sourcemap: 'linked', metafile: true, logLevel: 'silent', plugins: [paths(await dataShim(), base)],
  define: { ARKPEDIA_SITE_BASE: JSON.stringify(base) },
});
// A warning here is a real defect (a duplicate object key silently drops the first definition).
if (result.warnings.length) throw Error('Bundle warnings:' + result.warnings.map(w => `
${w.location?.file}:${w.location?.line} ${w.text}`).join(''));
const imported = new Set(Object.values(result.metafile.outputs).flatMap(o => o.imports).filter(i => i.external && i.path.startsWith(`${base}/data/`)).map(i => i.path.slice(base.length + 6)));
const rooted = (await Promise.all(Object.keys(result.metafile.inputs).filter(f => /^(?:public|shared)\/arkpedia\//.test(f))
  .map(async f => rootedAddresses(await readFile(join(ROOT, f), 'utf8')).map(line => `${f}:${line}`)))).flat();
if (rooted.length) throw Error(`Addresses without SITE_BASE (shared/arkpedia/site-paths.js): ${rooted.join(', ')}`);
// A source map names its files as seen from itself. Built outside the checkout that would publish the builder's folders.
for (const file of Object.keys(result.metafile.outputs).filter(f => f.endsWith('.map'))) {
  const path = resolve(file), map = JSON.parse(await readFile(path, 'utf8'));
  await writeFile(path, normalizeSourceMap(map, file));
}
if (codeOnly) return { result, imported, out: OUT };

// The page, pointed at the hashed entry.
const entry = Object.entries(result.metafile.outputs).find(([, o]) => o.entryPoint?.endsWith('public/arkpedia/app.js'))[0];
let html = await readFile(join(ROOT, 'public/arkpedia/index.html'), 'utf8');
const tag = '<script type="module" src="/arkpedia/app.js"></script>';
if (!html.includes(tag)) throw Error('index.html no longer loads /arkpedia/app.js');
html = html.replace(tag, `<script type="module" src="/arkpedia/${relative(join(SITE, 'arkpedia'), resolve(entry)).split(sep).join('/')}"></script>`)
  .replaceAll('="/arkpedia/', `="${base}/arkpedia/`);
const page = base ? `${base}/` : '/arkpedia/';
await writeFile(join(OUT, page, 'index.html'), html);
await writeFile(join(OUT, 'index.html'), `<!doctype html><meta charset="utf-8"><meta http-equiv="refresh" content="0;url=${page}"><a href="${page}">Stage simulator</a>\n`);
for (const css of (await readdir(join(ROOT, 'public/arkpedia'))).filter(f => f.endsWith('.css'))) await cp(join(ROOT, 'public/arkpedia', css), join(SITE, 'arkpedia', css));
// The texts that the GPL and the licences of its parts ask to go along with every copy.
for (const text of LEGAL) await cp(join(ROOT, text), join(SITE, 'legal', text.replace(/\.md$/, '') + '.txt'));
await mkdir(join(SITE, 'vendor'), { recursive: true });
for (const s of SCRIPTS) await cp(join(ROOT, 'public/vendor', s), join(SITE, 'vendor', s));

// Data: every JSON the bundle imports, the fetched files, each stage's own file, and the content-addressed stage library.
const stages = JSON.parse(await readFile(join(DATA, 'arkpedia-stages.json'), 'utf8'));
const files = new Set([...imported, ...FETCHED, ...(stages.stages ?? stages).map(s => s.data).filter(Boolean)]);
if (release) {
  // The per-stage files and their index only serve deployments without a stage library.
  for (const s of [{ data: 'arkpedia-stages.json' }, ...(stages.stages ?? stages)]) if (s.data && !imported.has(s.data)) files.delete(s.data);
}
for (const file of files) await copyData(file);
if (release) {
  const library = releaseLibrary(JSON.parse(await readFile(join(DATA, 'arkpedia-library.json'), 'utf8')), release);
  const object = hash => join('arkpedia-stage-library/objects', `${hash}.json`);
  const objects = libraryObjects(library.stages, [await readFile(join(DATA, 'arkpedia-operators.json'), 'utf8')],
    hash => existsSync(join(DATA, object(hash))), hash => readFileSync(join(DATA, object(hash)), 'utf8'));
  for (const hash of objects) await copyData(object(hash));
  await writeFile(join(SITE, 'data/arkpedia-library.json'), JSON.stringify(library) + '\n');
  log(`${release}: ${library.stages.length} stages, ${objects.size} library objects`);
} else await cp(join(DATA, 'arkpedia-stage-library'), join(SITE, 'data/arkpedia-stage-library'), { recursive: true });
if (ASSETS) {
  if (!/^https:\/\/[^/]+\/.*\{repository\}.*\{commit\}.*\{path\}$/.test(ASSETS)) throw Error('--assets must be an https template with {repository}, {commit} and {path}');
  const delivery = JSON.parse(await readFile(join(DATA, 'arkpedia-asset-delivery.json'), 'utf8'));
  await writeFile(join(SITE, 'data/arkpedia-asset-delivery.json'), JSON.stringify({ ...delivery, template: ASSETS }, null, 2) + '\n');
}

// Cache rules in the _headers form Cloudflare and Netlify read: hashed code and content-addressed stage objects never
// change. Everything else keeps those hosts' default, which checks on each visit. The rules must not overlap: Cloudflare
// joins the values of every rule that matches, so a broad no-cache rule would also undo these.
await writeFile(join(OUT, '_headers'), [
  `${base}/arkpedia/chunks/*`, '  Cache-Control: public, max-age=31536000, immutable',
  `${base}/data/arkpedia-stage-library/objects/*`, '  Cache-Control: public, max-age=31536000, immutable',
  `${base}/vendor/*`, '  Cache-Control: public, max-age=86400', '',
].join('\n'));
const code = Object.entries(result.metafile.outputs).filter(([f]) => f.endsWith('.js'));
log(`Built ${relative(ROOT, OUT)}: ${code.length} code files (${(code.reduce((a, [, o]) => a + o.bytes, 0) / 1e6).toFixed(1)} MB), ${files.size} data files + the stage library${ASSETS ? `; art from ${ASSETS}` : ''}`);
return { result, imported, files, out: OUT };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const arg = name => { const i = process.argv.indexOf(name); return i > 0 ? process.argv[i + 1] : undefined; };
  await buildStatic({ out: resolve(ROOT, arg('--out') ?? 'dist'), base: arg('--base'), assets: arg('--assets'), release: arg('--release'), minify: !process.argv.includes('--no-minify'),
    codeOnly: process.argv.includes('--code-only') });
}
