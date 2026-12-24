#!/usr/bin/env python3
# SPDX-License-Identifier: GPL-3.0-or-later
"""Read from the client's scenes how far from the map each level's camera stands: data/arkpedia-stage-views.json.

Newer levels give the place themselves: `camera_offset`, [columns, rows, height] from their first tile. The others name one
of four views (`_mapSettings.cameraView`); where a view stands, from the middle of the map, is kept in the camera that part
of the scenes still carry: 30 degrees from straight down, 40 degrees high.

Usage: export-stage-views.py --bundles <dir of unpacked official bundles> --version <client version> --out <file>
"""
import argparse, json, sys
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'local-extract'))
import aklz4  # noqa: F401  Registers the attributed LZ4AK decoder.
import UnityPy

def read(path):
    view, place, cameras = None, None, []
    for o in UnityPy.load(str(path)).objects:
        if o.type.name == 'MonoBehaviour':
            try: tree = o.read_typetree()
            except Exception: continue
            if '_mapSettings' in tree: view = tree['_mapSettings']['cameraView']
            for value in tree.get('_values', []) if '_objects' in tree else []:
                if value['key'] == 'camera_offset': place = [float(n) for n in value['value'].split(',')]
        elif o.type.name == 'Camera':
            camera = o.read(check_read=False); parts = [getattr(c, 'component', c).deref() for c in camera.m_GameObject.read().m_Component]
            t = next(c for c in parts if 'Transform' in c.type.name).read(); p, r = t.m_LocalPosition, t.m_LocalRotation
            # The battle camera; scenes also hold cameras for shadows and pictures.
            if abs(o.read_typetree()['field of view'] - 40) < .01 and abs(r.x + .2588) < .001 and p.z: cameras.append((round(p.y, 3), round(p.z, 3)))
    return path.stem, view, place, cameras

if __name__ == '__main__':
    a = argparse.ArgumentParser(); a.add_argument('--bundles', type=Path, required=True); a.add_argument('--version', required=True); a.add_argument('--out', type=Path, required=True); a = a.parse_args()
    files = sorted(p for kind in ('main', 'hard', 'training') for p in (a.bundles / 'scenes/obt' / kind).glob('level_*/level_*.ab') if p.stem == p.parent.name)
    with ProcessPoolExecutor(5) as pool: found = list(pool.map(read, files, chunksize=4))
    places = {}
    for level, view, _, cameras in found:
        if view is None: raise SystemExit(f'No view: {level}')
        for place in cameras: places.setdefault(view, set()).add(place)
    if sorted(places) != [0, 1, 2, 3] or any(len(p) != 1 for p in places.values()): raise SystemExit(f'The scenes disagree about where a view stands: {places}')
    a.out.write_text(json.dumps({'note': "Where the client's battle camera stands, from the middle of the map: [rows, height] of each view. Every level's own place from its first tile, [columns, rows, height], or else its view. Written by tools/arkpedia/export-stage-views.py.",
        'version': a.version, 'views': [list(next(iter(places[v]))) for v in range(4)], 'levels': {level: place or view for level, view, place, _ in found}}, separators=(',', ':')).replace('"level_', '\n"level_') + '\n')
    print(len(found), places)
