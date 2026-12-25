#!/usr/bin/env python3
# SPDX-License-Identifier: GPL-3.0-or-later
"""Prepare the original models of operators of a later CN client (cn-release.py) for arkpedia-sd-assets.

Reads the evidence of extract-cn-operator.py --release, and writes one receipt per bundle for that repository's
scripts/import-original-models.mjs: front and back of each operator, and of each token of theirs.
"""
import argparse, hashlib, json, os, subprocess, sys
from pathlib import Path
ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / 'tools/local-extract'))
import aklz4  # noqa: F401
import UnityPy
from extract import write_enemy_spine
p = argparse.ArgumentParser()
p.add_argument('--release', required=True); p.add_argument('--bundles', type=Path, required=True); p.add_argument('--out', type=Path, required=True)
a = p.parse_args(); a.out = a.out.resolve()
sha = lambda b, k='sha256': hashlib.new(k, b).hexdigest()
release = json.loads((ROOT / f'data/arkpedia-cn-release-{a.release}.json').read_bytes())
SCRIPT = """import {readFile} from 'node:fs/promises';import {parseSkel} from './tools/assets/skel.mjs';import {atlasInfo} from './tools/assets/atlas.mjs';import {resolveRoles} from './tools/assets/anim-roles.mjs';
const p=parseSkel(await readFile(process.argv[1]),atlasInfo(await readFile(process.argv[2],'utf8')).regions,{});
console.log(JSON.stringify({...p,roles:resolveRoles(Object.keys(p.durations),{skillIndices:[...Array(+process.argv[3]).keys()]})}));"""
for row in release['bundles']:
    owners, skills = {}, {}
    for i in release['operators']:
        e = json.loads((ROOT / f'data/arkpedia-native-operators/{i}.json').read_bytes())
        if row['path'] == f'chararts/{i}.ab': owners[i] = e['officialSkeletonBindings'][i]; skills[i] = len(e['tables']['character']['skills'])
        for t, s in e.get('tokenSources', {}).items():
            if s['bundle'] == row['path']: owners[t] = e['officialSkeletonBindings'][t]; skills[t] = 1
    if not owners: continue
    raw = (a.bundles / row['file']).read_bytes(); assert sha(raw) == row['sha256']
    objects = {o.path_id: o for o in UnityPy.load(raw).objects}; models = {}
    for i, faces in owners.items():
        facings = {}
        for face, b in faces.items():
            files = {}; name = f"{i}/{face.lower()}"
            assert write_enemy_spine(objects, objects[int(b['skeletonDataAssetPathId'])].read_typetree(), name, a.out, files, print) >= 3, name
            relative = f'spine/enemy/{name}'; folder = a.out / relative; found = files[relative]
            skel, atlas = [next(f for f in found if f.endswith(x)) for x in ('.skel', '.atlas')]
            info = json.loads(subprocess.check_output([os.environ.get('ARKPEDIA_SOURCE_NODE', 'node'), '--input-type=module', '-e', SCRIPT, str(folder / skel), str(folder / atlas), str(skills[i])], cwd=ROOT))
            assert not info['missingRegions'] and sha((folder / skel).read_bytes()) == b['sha256'], name
            facings[face] = {'directory': relative, 'originalPathIds': {k: v for k, v in b.items() if k.endswith('PathId')}, 'spineVersion': info['version'],
                'durations': info['durations'], 'hits': info['hits'], 'bounds': info['bounds'], 'animationRoles': info['roles'],
                'files': {f: {'bytes': (folder / f).stat().st_size, 'sha256': sha((folder / f).read_bytes())} for f in found}}
            print(name, json.dumps(info['roles']))
        if 'Single' in facings: models[i] = {'kind': 'operator', **facings['Single']}  # One body for both ways of facing.
        else: models[i] = {'kind': 'operator', 'facings': {k.lower(): v for k, v in facings.items()}}
    target = a.out / (row['path'].replace('/', '_') + '.json')
    target.write_text(json.dumps({'sourceBundle': {'client': 'cn', 'path': row['file'], 'bytes': row['bytes'], 'md5': row['md5'], 'sha256': row['sha256'], 'resourceVersion': release['resourceVersion'],
        'url': f"https://ak.hycdn.cn/assetbundle/official/Android/assets/{release['resourceVersion']}/" + row['file'].replace('/', '_').replace('.ab', '.dat'),
        'transforms': ['Original skeleton bytes retained', 'Original split or embedded alpha preserved; premultiplied RGB clamped to alpha', 'Atlas page dimensions and PMA header normalized; native regions retained']},
        'models': models}, ensure_ascii=False, indent=1) + '\n')
