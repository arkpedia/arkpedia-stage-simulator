#!/usr/bin/env python3
# SPDX-License-Identifier: GPL-3.0-or-later
"""Export the client's own models of stage devices (turrets, crates, altars) for the battle board.

Inputs are unzipped official Global Android bundles whose checksums match hot_update_list.json. Each device becomes
one JSON file with its geometry, in the pose the client's prefab stands in, and its textures as WebP. Coordinates are
the board's: x is the column, y the row, z the height, one tile is 1, and the device faces +x.
Usage: export-device-models.py --bundles <dir> --manifest <hot_update_list.json> --out <dir> [--only trap_007_ballis]
"""
import argparse, base64, hashlib, json, math, struct, sys
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'local-extract'))
import aklz4  # noqa: F401  (registers the LZ4AK decoder)
import UnityPy
from UnityPy.helpers.MeshHelper import MeshHandler

# The device, and the asset it is built from: a skin prefab, or a model file that stages place as it is.
DEVICES = {
    'trap_007_ballis': 'skin_ballis_default.prefab', 'trap_010_frosts': 'skin_frosts_default.prefab', 'trap_022_frosts_friend': 'skin_frosts_default.prefab',
    'trap_002_emp': 'skin_emp_chbo_a.prefab', 'trap_001_crate': 'skin_crate_chbo_a.prefab', 'trap_020_roadblock': 'skin_roadblock_default.prefab',
    'trap_043_dupilr': 'skin_dupilr_default.prefab', 'trap_005_sensor': 's_map_sensor.fbx',
    'trap_125_bonore': 'trap_125_bonore.fbx', 'trap_126_outset': 'trap_126_outset.fbx', 'trap_127_bldore': 'trap_127_bldore.fbx',
    'trap_159_lrcore': 'trap_159_lrcore.fbx', 'trap_160_lrlgun': 'trap_160_lrlgun.fbx', 'trap_227_mpweak': 'trap_227_mpweak.fbx',
    'trap_270_spawnp': 'trap_270_spawnp.fbx', 'trap_271_fowstn': 'trap_271_fowstn.fbx', 'trap_272_nomstn': 'trap_272_nomstn.fbx',
    'enemy_10082_mpweak': 'enemy_10082_mpweak.fbx',
}
TEXTURE_SIZE = 512

def mul(a, b): return [[sum(a[i][k] * b[k][j] for k in range(4)) for j in range(4)] for i in range(4)]
def trs(p, q, s):
    x, y, z, w = q.x, q.y, q.z, q.w
    r = [[1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w)],
         [2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w)],
         [2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)]]
    return [[r[i][j] * (s.x, s.y, s.z)[j] for j in range(3)] + [(p.x, p.y, p.z)[i]] for i in range(3)] + [[0, 0, 0, 1]]
def apply(m, v, w=1): return [m[i][0] * v[0] + m[i][1] * v[1] + m[i][2] * v[2] + m[i][3] * w for i in range(3)]
IDENTITY = [[float(i == j) for j in range(4)] for i in range(4)]
# A model file has its height along y; the stage has it along -z.
STANDING = [[1, 0, 0, 0], [0, 0, 1, 0], [0, -1, 0, 0], [0, 0, 0, 1]]

def component(pair): return getattr(pair, 'component', pair)
def transform(go): return next(component(c).read() for c in go.m_Component if component(c).type.name == 'Transform')

def world_matrices(root, base):
    """Every active node below `root` with its matrix, by the path id of its Transform."""
    found = {}
    def walk(t, parent):
        go = t.m_GameObject.read()
        m = mul(parent, trs(t.m_LocalPosition, t.m_LocalRotation, t.m_LocalScale))
        found[t.object_reader.path_id] = go, m, bool(go.m_IsActive)
        for child in t.m_Children: walk(child.read(), m)
    walk(root, base)
    return found

def textures_of(material):
    found = {}
    for name, value in material.m_SavedProperties.m_TexEnvs:
        if name in ('_MainTex', '_EmissionMap') and value.m_Texture.path_id: found[name] = value.m_Texture.read()
    return found

def export_device(device, asset, source, out):
    is_prefab = source.endswith('.prefab')
    root = asset.read()
    nodes = world_matrices(transform(root), IDENTITY if is_prefab else STANDING)
    batches, textures = {}, {}
    for go, matrix, active in nodes.values():
        if not active: continue
        parts = {component(c).type.name: component(c).read() for c in go.m_Component if component(c).type.name in ('MeshFilter', 'MeshRenderer', 'SkinnedMeshRenderer')}
        skinned = parts.get('SkinnedMeshRenderer'); renderer = skinned or parts.get('MeshRenderer'); holder = skinned or parts.get('MeshFilter')
        if not renderer or not renderer.m_Enabled or not holder or not holder.m_Mesh.path_id: continue
        mesh = holder.m_Mesh.read(); handler = MeshHandler(mesh); handler.process()
        bones = None
        if skinned and handler.m_BoneIndices:
            pose = [[[getattr(b, f'e{r}{c}') for c in range(4)] for r in range(4)] for b in mesh.m_BindPose]
            bones = [mul(nodes[b.path_id][1], p) for b, p in zip(skinned.m_Bones, pose)]
        def place(i, vector, w):
            if not bones: return apply(matrix, vector, w)
            total = [0, 0, 0]
            for bone, weight in zip(handler.m_BoneIndices[i], handler.m_BoneWeights[i]):
                if weight: total = [t + weight * v for t, v in zip(total, apply(bones[int(bone)], vector, w))]
            return total
        # A mirrored node would turn its faces inside out.
        a, b, c = ([matrix[r][k] for r in range(3)] for k in range(3))
        mirrored = sum(a[i] * (b[(i + 1) % 3] * c[(i + 2) % 3] - b[(i + 2) % 3] * c[(i + 1) % 3]) for i in range(3)) < 0
        for slot, triangles in enumerate(handler.get_triangles()):
            reference = renderer.m_Materials[min(slot, len(renderer.m_Materials) - 1)]
            try: material = reference.read(); maps = textures_of(material); name = material.m_Name
            except (FileNotFoundError, KeyError, AttributeError): name, maps = 'none', {}
            batch = batches.setdefault(name, {'maps': {k: v.m_Name for k, v in maps.items()}, 'position': [], 'normal': [], 'uv': [], 'index': []})
            textures.update({v.m_Name: v for v in maps.values()})
            remap = {}
            for face in triangles:
                for i in (face if mirrored else reversed(face)):
                    if i not in remap:
                        remap[i] = len(batch['position']) // 3
                        x, y, z = place(i, handler.m_Vertices[i], 1); nx, ny, nz = place(i, handler.m_Normals[i], 0)
                        length = math.hypot(nx, ny, nz) or 1
                        # Every model points up the board in its own file; the board's devices start out facing +x.
                        batch['position'] += [y, -x, -z]; batch['normal'] += [ny / length, -nx / length, -nz / length]
                        batch['uv'] += handler.m_UV0[i][:2] if handler.m_UV0 else [0, 0]
                    batch['index'].append(remap[i])
    if not batches: raise ValueError(f'{device}: nothing to draw in {source}')
    files = {}
    for name, texture in textures.items():
        image = texture.image.convert('RGB'); image.thumbnail((TEXTURE_SIZE, TEXTURE_SIZE))
        path = out / f'{name.lower()}.webp'; image.save(path, quality=86, method=6)
        files[name] = {'path': path.name, 'bytes': path.stat().st_size, 'sha256': hashlib.sha256(path.read_bytes()).hexdigest()}
    pack = lambda kind, values: base64.b64encode(struct.pack(f'<{len(values)}{kind}', *values)).decode()
    points = [p for b in batches.values() for p in zip(*[iter(b['position'])] * 3)]
    low, high = ([round(f(p[i] for p in points), 3) for i in range(3)] for f in (min, max))
    result = {'schemaVersion': 1, 'device': device, 'asset': source, 'bounds': [low, high], 'meshes': [
        {'map': b['maps'].get('_MainTex'), 'emissiveMap': b['maps'].get('_EmissionMap'), 'vertices': len(b['position']) // 3,
         'position': pack('f', b['position']), 'normal': pack('f', b['normal']), 'uv': pack('f', b['uv']), 'index': pack('H', b['index'])}
        for b in batches.values()], 'textures': files}
    path = out / f'{device}.json'; path.write_text(json.dumps(result, separators=(',', ':')) + '\n')
    return {'path': path.name, 'bytes': path.stat().st_size, 'sha256': hashlib.sha256(path.read_bytes()).hexdigest(), 'asset': source,
            'bounds': [low, high], 'vertices': len(points), 'textures': sorted(f['path'] for f in files.values())}

def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument('--bundles', type=Path, required=True); p.add_argument('--manifest', type=Path, required=True)
    p.add_argument('--out', type=Path, required=True); p.add_argument('--only')
    args = p.parse_args(); args.out.mkdir(parents=True, exist_ok=True)
    listing = json.loads(args.manifest.read_text()); known = {r['name']: r for r in listing['abInfos']}
    paths = [args.bundles / 'battle/prefabs/skins/trap.ab', *sorted(args.bundles.glob('arts/maps/**/*.ab')), args.bundles / 'arts/[pack]common.ab']
    for path in paths:
        name = path.relative_to(args.bundles).as_posix()
        if hashlib.md5(path.read_bytes()).hexdigest() != known[name]['md5']: raise ValueError(f'Bundle checksum mismatch: {name}')
    env = UnityPy.load(*map(str, paths))
    assets = {}
    for key, asset in env.container.items():
        if key.endswith(('.prefab', '.fbx')) and asset.type.name == 'GameObject': assets.setdefault(key.split('/')[-1].lower(), asset)
    devices = {}
    for device, source in DEVICES.items():
        if args.only and device not in args.only.split(','): continue
        devices[device] = export_device(device, assets[source], source, args.out)
        print(device, devices[device]['vertices'], 'vertices', devices[device]['bounds'], devices[device]['textures'])
    if not args.only:
        (args.out / 'manifest.json').write_text(json.dumps({'schemaVersion': 1, 'provider': 'official-global-android', 'version': listing['versionId'], 'devices': devices}, indent=1) + '\n')

if __name__ == '__main__': main()
