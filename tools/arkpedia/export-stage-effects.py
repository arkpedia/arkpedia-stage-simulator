#!/usr/bin/env python3
# SPDX-License-Identifier: GPL-3.0-or-later
"""Export what moves on and before the client's own story stages: fires, smoke, rain and dust, and the haze of a level.

Inputs are unzipped official Global Android bundles whose checksums match hot_update_list.json. A level names the effects
that hang on its map and the one before its camera; each becomes one JSON file in the format of export-shot-effects.py.
A map effect is in board tiles (x the column, y the row, -z up), a screen effect in the camera's axes (z ahead).
manifest.json lists the effects and, for every level that has any, { map, screen, haze }. Left out: sub-emitters, the
skies export-stage-scenes.py already draws, and the picture of drifting noise in the haze.
Usage: export-stage-effects.py --bundles <dir> --manifest <hot_update_list.json> --index <.idx> --out <dir>
"""
import argparse, collections, hashlib, importlib.util, json, sys
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path
def tool(name):
    """A sibling tool; its file name is no module name."""
    if name in sys.modules: return sys.modules[name]
    spec = importlib.util.spec_from_file_location(name, Path(__file__).with_name(name.replace('_', '-') + '.py')); module = importlib.util.module_from_spec(spec); sys.modules[name] = module; spec.loader.exec_module(module); return module
effects, scenes = tool('export_shot_effects'), tool('export_stage_scenes')
effects.SCRIPTED, effects.TEXTURE_SIZE = True, 512
GROUPS = ['battle/prefabs/effects/map.ab', 'battle/prefabs/effects/screen.ab', *(f'pkgrps/btl_pfb_fx_mapeff_{i}.ab' for i in range(10))]
r3 = effects.r3

def level_of(job):
    """[level, { map, screen, haze }] as the level's own settings say."""
    level, paths = job; env = scenes.UnityPy.load(*paths); found, profile, fog, anchor = {}, None, None, None
    for f in env.files[paths[0]].files.values():
        for o in getattr(f, 'objects', {}).values():
            if o.type.name == 'Transform' and (t := o.read()).m_GameObject.read().m_Name == 'Anchor': anchor = t.m_LocalPosition
            if o.type.name != 'MonoBehaviour': continue
            m = o.read(check_read=False)
            try: kind = m.m_Script.read().m_ClassName
            except (FileNotFoundError, AttributeError): continue
            if kind == 'MapGraphic':
                e = o.read_typetree()['_effectSettings']
                if e['cameraEffect']: found['screen'] = e['cameraEffect'].lower()
                hung = [q for q in e['mapEffects'] if q['key'] and '_background_' not in q['key']]
                if any(q['direction'] for q in hung): raise ValueError(f"{level}: a turned map effect {hung}")
                # [its name, how far to the right, up the board and into the air it is moved]
                if hung: found['map'] = [[q['key'].lower(), *(r3(q['offset'][k]) for k in 'xy'), r3(-q['offset']['z'])] for q in hung]
            elif kind in ('SceneEffectConfig', 'SceneDirectionalFog'):
                go = m.m_GameObject.read()
                if not m.m_Enabled or not scenes.shown(go): continue
                if kind == 'SceneEffectConfig': profile = m._effectProfile.deref().read_typetree() if m._effectProfile.path_id else None
                else: fog = (go, m._distance)
    if fog and profile and profile['dirFog']:
        matrix = scenes.world(scenes.component(fog[0], 'Transform')); c = profile['fogColor']; ahead = matrix[:3, 2] / (matrix[:3, 2] ** 2).sum() ** .5
        found['haze'] = {'from': [r3(matrix[0, 3] - anchor.x), r3(matrix[1, 3] - anchor.y), r3(-matrix[2, 3])], 'way': [r3(ahead[0]), r3(ahead[1]), r3(-ahead[2])],
                         'far': r3(fog[1]), 'color': [r3(c[k]) for k in 'rgba'], **({'whole': 1} if profile['noCenterMask'] else {})}
    return level, found

def main():
    p = argparse.ArgumentParser(description=__doc__)
    for name in ('bundles', 'manifest', 'index', 'out'): p.add_argument(f'--{name}', type=Path, required=True)
    args = p.parse_args(); args.out.mkdir(parents=True, exist_ok=True)
    listing = json.loads(args.manifest.read_text()); known = {r['name']: r['md5'] for r in listing['abInfos']}; names, closure = scenes.bundle_index(args.index)
    def good(name):
        path = args.bundles / (name.replace('.bin', '.ab') if name.startswith('anon/') else name)
        if not path.exists(): return None
        if len(known.get(name, '')) == 32 and hashlib.md5(path.read_bytes()).hexdigest() != known[name]: raise ValueError(f'Bundle checksum mismatch: {name}')
        return str(path)
    cache = {}; check = lambda name: cache.setdefault(name, good(name)) if name not in cache else cache[name]
    jobs = [(m[1], [check(n), *filter(None, map(check, closure(n)))]) for n in names if (m := scenes.SCENE.fullmatch(n)) and check(n)]
    with ProcessPoolExecutor(6) as pool: levels = {level: found for level, found in pool.map(level_of, jobs, chunksize=8) if found}
    wanted = {n for v in levels.values() for n in [*(q[0] for q in v.get('map', [])), v.get('screen')] if n}
    done, failed = {}, {}
    with ProcessPoolExecutor(4) as pool:
        for part, bad, lost in pool.map(effects.export_group, [([check(g), *filter(None, map(check, closure(g)))], wanted, str(args.out)) for g in GROUPS]):
            done.update(part); failed.update(bad)
            for line in lost: print('  lost:', line)
    if failed or wanted - set(done): raise SystemExit(f'Not exported: {failed} {sorted(wanted - set(done))}')
    stamp = lambda path: {'path': path.name, 'bytes': path.stat().st_size, 'sha256': hashlib.sha256(path.read_bytes()).hexdigest()}
    pictures, listed = {}, {}
    for name, effect in sorted(done.items()):
        stops = effect.pop('stops', {})
        effect['textures'] = {k: {**pictures.setdefault(f, stamp(args.out / f)), **({'stops': stops[k]} if k in stops else {})} for k, f in effect['textures'].items()}
        path = args.out / f'{name}.json'; path.write_text(json.dumps(effect, separators=(',', ':')) + '\n'); listed[name] = stamp(path)
    manifest = {'schemaVersion': 1, 'provider': 'official-global-android', 'version': listing['versionId'], 'effects': listed, 'levels': dict(sorted(levels.items()))}
    (args.out / 'manifest.json').write_text(json.dumps(manifest, separators=(',', ':')) + '\n')
    print(len(listed), 'effects,', len(pictures), 'pictures,', sum(v['bytes'] for v in [*pictures.values(), *listed.values()]) // 1024, 'KB;', len(levels), 'levels:', dict(collections.Counter(k for v in levels.values() for k in v)))
if __name__ == '__main__': main()
