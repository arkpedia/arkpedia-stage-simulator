#!/usr/bin/env python3
# SPDX-License-Identifier: GPL-3.0-or-later
"""Export the client's own scenes of many levels: their meshes, pictures, materials and baked light.

Inputs are unpacked official bundles whose checksums match hot_update_list.json. A level becomes <level>.json (its
materials, meshes and the height of every tile), <level>.bin (gzipped geometry) and a light map; pictures are shared by
all levels of one map. `tiles` names the tile key at every place, so that a scene is never put under another map.

Usage: export-stage-scenes.py --bundles <dir> --manifest <hot_update_list.json> --index <manifest.idx> --out <dir> [--only level_main_05-10,…]
"""
import argparse, gzip, hashlib, io, json, re, struct, sys
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'local-extract'))
import aklz4  # noqa: F401  Registers the attributed LZ4AK decoder.
import numpy as np
import UnityPy
from UnityPy.helpers.MeshHelper import MeshHandler

SCENE = re.compile(r'scenes/obt/main/(level_[^/]+)/\1\.ab')
ATTRIBUTES = ('position', 'uv', 'uv1')

def bundle_index(path):
    """name -> the bundles it needs, in turn too. The index is a FlatBuffer behind 128 bytes."""
    d = path.read_bytes(); u = lambda o: struct.unpack_from('<I', d, o)[0]
    def table(p):
        vt = p - struct.unpack_from('<i', d, p)[0]; n = struct.unpack_from('<H', d, vt)[0]
        return [struct.unpack_from('<H', d, vt + 4 + 2 * k)[0] for k in range((n - 4) // 2)]
    t = 128 + u(128) + 4; t += u(t); names, deps = [], []
    for k in range(u(t)):
        e = t + 4 + 4 * k; p = e + u(e); f = table(p); s = p + f[0]; s += u(s); names.append(d[s + 4:s + 4 + u(s)].decode()); row = []
        if len(f) > 3 and f[3]: q = p + f[3]; q += u(q); row = [u(q + 4 + 4 * i) for i in range(u(q))]
        deps.append(row)
    at = {n: i for i, n in enumerate(names)}
    def closure(name):
        out, stack = [], [name]
        while stack:
            for i in deps[at[stack.pop()]]:
                if names[i] not in out: out.append(names[i]); stack.append(names[i])
        return out
    return names, closure

def world(transform):
    """A transform's matrix in the world."""
    m = np.eye(4)
    while transform is not None:
        q, p, s = transform.m_LocalRotation, transform.m_LocalPosition, transform.m_LocalScale; x, y, z, w = q.x, q.y, q.z, q.w
        r = np.array([[1-2*(y*y+z*z), 2*(x*y-z*w), 2*(x*z+y*w)], [2*(x*y+z*w), 1-2*(x*x+z*z), 2*(y*z-x*w)], [2*(x*z-y*w), 2*(y*z+x*w), 1-2*(x*x+y*y)]])
        step = np.eye(4); step[:3, :3] = r * [s.x, s.y, s.z]; step[:3, 3] = [p.x, p.y, p.z]; m = step @ m
        transform = transform.m_Father.read() if transform.m_Father.path_id else None
    return m

def component(go, kind): return next((c.component.read() for c in go.m_Component if c.component.type.name == kind), None)
def shown(go):
    t = component(go, 'Transform')
    while t is not None:
        if not t.m_GameObject.read().m_IsActive: return False
        t = t.m_Father.read() if t.m_Father.path_id else None
    return True
def linear(c): return [round(v / 12.92 if v <= .04045 else ((v + .055) / 1.055) ** 2.4, 5) for v in c]

# One worker exports many levels, and most of them share a map's shaders and pictures.
SHADERS, PICTURES = {}, {}
def place(pointer): o = pointer.deref(); return o.assets_file.name, o.path_id
def shader_name(pointer):
    key = place(pointer)
    if key not in SHADERS:
        # The name alone: a whole shader takes seconds to read.
        SHADERS[key] = shader_names(pointer.deref())
    return SHADERS[key]
def shader_names(reader): return reader.read().m_ParsedForm.m_Name

class Pictures:
    def __init__(self, out): self.out, self.files = out, {}
    def add(self, pointer, quality=88):
        key = place(pointer)
        if key not in PICTURES:
            texture = pointer.read()
            image = texture.image; image = image.convert('RGB') if 'A' in image.getbands() and image.getchannel('A').getextrema() == (255, 255) else image
            data = io.BytesIO(); image.save(data, 'webp', quality=quality, method=4); data = data.getvalue()
            name = f"{re.sub(r'[^A-Za-z0-9_-]+', '_', texture.m_Name)}_{hashlib.sha256(data).hexdigest()[:6]}.webp"
            (self.out / name).write_bytes(data); PICTURES[key] = {'path': name, 'bytes': len(data), 'sha256': hashlib.sha256(data).hexdigest()}
        self.files[key] = PICTURES[key]; return PICTURES[key]

def material_of(mat, pictures):
    p = mat.m_SavedProperties; shader = shader_name(mat.m_Shader)
    floats = dict(p.m_Floats); colors = {k: [c.r, c.g, c.b, c.a] for k, c in p.m_Colors}
    maps = {k: v for k, v in p.m_TexEnvs if v.m_Texture.path_id}; words = set(getattr(mat, 'm_ValidKeywords', None) or (getattr(mat, 'm_ShaderKeywords', '') or '').split())
    out = {'shader': shader}
    def picture(slot):
        v = maps[slot]; entry = pictures.add(v.m_Texture); st = [v.m_Scale.x, v.m_Scale.y, v.m_Offset.x, v.m_Offset.y]
        return entry['path'], None if st == [1, 1, 0, 0] else [round(x, 5) for x in st]
    if '_MainTex' in maps:
        out['map'], st = picture('_MainTex')
        if st: out['mapSt'] = st
    if 'Particles/' in shader:
        # The client's particle shaders: picture times tint times two.
        tint = colors.get('_TintColor', [.5, .5, .5, .5]); out['kind'] = 'add' if 'Additive' in shader or 'Add' in shader.split('/')[-1] else 'blend'
        out['color'] = [round(2 * v, 5) for v in linear(tint[:3])]; out['alpha'] = round(2 * tint[3], 5)
        return out
    out['kind'] = 'lit'; color = colors.get('_Color', [1, 1, 1, 1]); out['color'] = linear(color[:3])
    if '_ALPHATEST_ON' in words: out['cutoff'] = round(floats.get('_Cutoff', .5), 4)
    if words & {'_ALPHABLEND_ON', '_ALPHAPREMULTIPLY_ON'}: out['kind'] = 'glass'; out['alpha'] = round(color[3], 5)
    if '_EMISSION' in words:
        glow = linear(colors.get('_EmissionColor', [0, 0, 0, 1])[:3])
        if any(glow): out['glow'] = glow
        if any(glow) and '_EmissionMap' in maps: out['glowMap'] = picture('_EmissionMap')[0]
    if '_METALLICGLOSSMAP' in words and '_MetallicGlossMap' in maps: out['metalMap'] = picture('_MetallicGlossMap')[0]
    elif floats.get('_Metallic'): out['metal'] = round(floats['_Metallic'], 4)
    return out

def export_level(job):
    level, bundles, out = job; out = Path(out); env = UnityPy.load(*bundles); pictures = Pictures(out)
    objs = [o for f in env.files[bundles[0]].files.values() if hasattr(f, 'objects') for o in f.objects.values()]
    of = lambda kind: [o for o in objs if o.type.name == kind]
    tiles, anchor, left_out = {}, None, {}
    for o in of('Transform'):
        t = o.read()
        if t.m_GameObject.read().m_Name == 'Anchor': anchor = t.m_LocalPosition
    for o in of('MonoBehaviour'):
        t = o.read_typetree()
        if not t.get('_tileKey'): continue
        found = re.fullmatch(r'\((\d+),(\d+)\)#(.+)', o.read().m_GameObject.read().m_Name)
        if not found: raise ValueError('Unrecognized tile coordinate')
        tiles[int(found[1]), int(found[2])] = t['_tileKey'], round(t['_height'] + t['_locateHeightOffset'], 4)
    rows, cols = (max(p[i] for p in tiles) + 1 for i in (0, 1))
    if len(tiles) != rows * cols or anchor is None: raise ValueError('Incomplete tiles or anchor')
    lights = []
    for entry in of('LightmapSettings')[0].read().m_Lightmaps:
        texture = entry.m_Lightmap.read()
        if int(texture.m_TextureFormat) != 47: raise ValueError(f'Unknown light map format {texture.m_TextureFormat}')
        lights.append(pictures.add(entry.m_Lightmap, 92)['path'])
    settings = of('RenderSettings')[0].read(); sky = settings.m_AmbientSkyColor
    ambient = [round(v * settings.m_AmbientIntensity, 5) for v in linear([sky.r, sky.g, sky.b])]
    materials, names, batches, meshes, seen = [], {}, {}, {}, set()
    for o in of('MeshRenderer'):
        r = o.read(); go = r.m_GameObject.read()
        if not r.m_Enabled or not shown(go): continue
        filt = component(go, 'MeshFilter')
        if filt is None or not filt.m_Mesh.path_id or not any(m.path_id for m in r.m_Materials): continue
        ref = (filt.m_Mesh.file_id, filt.m_Mesh.path_id)
        if ref not in meshes:
            h = MeshHandler(filt.m_Mesh.read()); h.process(); arr = lambda a, n: None if a is None or not len(a) else np.array([v[:n] for v in a], dtype=np.float64)
            meshes[ref] = arr(h.m_Vertices, 3), arr(h.m_UV0, 2), arr(h.m_UV1, 2), [np.array(g, dtype=np.int64).reshape(-1, 3) for g in h.get_triangles()]
        pos, uv, uv1, groups = meshes[ref]; batch = r.m_StaticBatchInfo; packed = bool(batch.subMeshCount)
        if packed and r.m_StaticBatchRoot.path_id: matrix = world(r.m_StaticBatchRoot.read())
        else: matrix = np.eye(4) if packed else world(component(go, 'Transform'))
        light = r.m_LightmapIndex if r.m_LightmapIndex < len(lights) else None; st = r.m_LightmapTilingOffset
        for slot, sub in enumerate(range(batch.firstSubMesh, batch.firstSubMesh + batch.subMeshCount) if packed else range(len(groups))):
            if packed and (ref, sub) in seen: raise ValueError('Duplicate static submesh')
            seen.add((ref, sub)); link = r.m_Materials[min(slot, len(r.m_Materials) - 1)]
            if not link.path_id or not len(groups[sub]): continue
            mat = link.read(); key = (mat.object_reader.assets_file.name, mat.object_reader.path_id)
            if key not in names: names[key] = len(materials); materials.append({'name': mat.m_Name, **material_of(mat, pictures)})
            faces = groups[sub]; used, index = np.unique(faces, return_inverse=True); index = index.reshape(-1, 3)
            v = pos[used] @ matrix[:3, :3].T + matrix[:3, 3]
            # The board counts columns to the right, rows up and height towards the viewer; the mirrored axis turns the faces round.
            v = np.stack([v[:, 0] - anchor.x, v[:, 1] - anchor.y, -v[:, 2]], 1)
            if np.linalg.det(matrix[:3, :3]) > 0: index = index[:, ::-1]
            second = uv1 if uv1 is not None else uv
            # Static batching has applied a mesh's place on the light map already.
            baked = np.zeros((len(used), 2)) if second is None or light is None else second[used] if packed else second[used] * [st.x, st.y] + [st.z, st.w]
            b = batches.setdefault((names[key], light), {'position': [], 'uv': [], 'uv1': [], 'index': [], 'n': 0})
            b['position'].append(v); b['uv'].append(np.zeros((len(used), 2)) if uv is None else uv[used]); b['uv1'].append(baked); b['index'].append(index + b['n']); b['n'] += len(used)
    for o in objs:
        if o.type.name in ('ParticleSystem', 'SpriteRenderer', 'SkinnedMeshRenderer', 'Animator', 'Animation') : left_out[o.type.name] = left_out.get(o.type.name, 0) + 1
    blob = bytearray(); parts = []
    for (mat, light), b in sorted(batches.items(), key=lambda x: (x[0][0], x[0][1] if x[0][1] is not None else -1)):
        part = {'material': mat, **({} if light is None else {'light': light}), 'vertices': b['n']}
        for name in ATTRIBUTES:
            a = np.concatenate(b[name]); low = a.min(0); span = np.maximum(a.max(0) - low, 1e-6)
            # Sixteen bits between the least and the greatest value of each axis, one axis after the other: that packs best.
            data = np.round((a - low) / span * 65535).astype('<u2').T.tobytes(); part[name] = [len(blob), *[round(float(x), 6) for x in (*low, *span)]]; blob += data
        index = np.concatenate(b['index']).ravel(); wide = b['n'] > 65535; blob += b'\0' * (-len(blob) % 4); part['index'] = [len(blob), len(index), 4 if wide else 2]
        blob += index.astype('<u4' if wide else '<u2').tobytes(); blob += b'\0' * (-len(blob) % 4); parts.append(part)
    packed = gzip.compress(bytes(blob), 9, mtime=0); (out / f'{level}.bin').write_bytes(packed)
    stamp = lambda name, data: {'path': name, 'bytes': len(data), 'sha256': hashlib.sha256(data).hexdigest()}
    keys = sorted({k for k, _ in tiles.values()}); files = {f['path']: f for f in pictures.files.values()}
    scene = {'schemaVersion': 1, 'level': level, 'rows': rows, 'cols': cols, 'tileKeys': keys, 'tiles': [[keys.index(tiles[r, c][0]) for c in range(cols)] for r in range(rows)],
             'heights': [[tiles[r, c][1] for c in range(cols)] for r in range(rows)], 'ambient': ambient, 'lights': lights, 'materials': materials, 'meshes': parts,
             'geometry': {**stamp(f'{level}.bin', packed), 'unpacked': len(blob)}, 'files': dict(sorted(files.items())), **({'leftOut': left_out} if left_out else {})}
    text = (json.dumps(scene, separators=(',', ':')) + '\n').encode(); (out / f'{level}.json').write_bytes(text)
    return level, stamp(f'{level}.json', text), files, len(packed), sum(p['vertices'] for p in parts), left_out, sorted({m['shader'] for m in materials})

def attempt(job):
    try: return export_level(job)
    except Exception as e: return job[0], f'{type(e).__name__}: {e}'

def main():
    p = argparse.ArgumentParser(description=__doc__); add = p.add_argument
    add('--bundles', type=Path, required=True); add('--manifest', type=Path, required=True); add('--index', type=Path, required=True); add('--out', type=Path, required=True); add('--only')
    args = p.parse_args(); args.out.mkdir(parents=True, exist_ok=True); names, closure = bundle_index(args.index)
    listing = json.loads(args.manifest.read_text()); known = {b['name']: b for b in listing['abInfos']}; checked = {}
    def good(name):
        """Where a bundle lies, or None when it is not on disk. The list gives nameless bundles a short tag in place of
        a checksum, so of those only the size can be compared."""
        if name not in checked:
            nameless = name.startswith('anon/'); path = args.bundles / (name.replace('.bin', '.ab') if nameless else name)
            data = path.read_bytes() if path.exists() else None; row = known[name]
            if data is not None and (len(data) != row['abSize'] if nameless else hashlib.md5(data).hexdigest() != row['md5']): raise ValueError(f'Checksum mismatch: {name}')
            checked[name] = None if data is None else str(path)
        return checked[name]
    levels = {m[1]: n for n in names if (m := SCENE.fullmatch(n))}; only = args.only.split(',') if args.only else sorted(levels); jobs = []
    for level in only:
        if not good(levels[level]): print('  not downloaded:', level); continue
        jobs.append((level, [good(levels[level]), *filter(None, map(good, closure(levels[level])))], str(args.out)))
    with ProcessPoolExecutor(6) as pool: done = list(pool.map(attempt, jobs))
    scenes, files, failed, packed, shaders, left = {}, {}, {}, 0, set(), {}
    for level, *rest in done:
        if len(rest) == 1: failed[level] = rest[0]; continue
        entry, pictures, size, _, out, used = rest; scenes[level] = entry; files.update(pictures); packed += size; shaders |= set(used)
        for k, v in out.items(): left[k] = left.get(k, 0) + v
    manifest = {'schemaVersion': 1, 'provider': 'official-global-android', 'version': listing['versionId'], 'scenes': dict(sorted(scenes.items()))}
    (args.out / 'manifest.json').write_text(json.dumps(manifest, separators=(',', ':')) + '\n')
    print(len(scenes), 'of', len(only), 'scenes,', len(files), 'pictures of', sum(f['bytes'] for f in files.values()) // 1024, 'KB,', packed // 1024, 'KB of geometry; left out', left); print('  shaders:', sorted(shaders))
    for level, why in failed.items(): print('  failed:', level, why)

if __name__ == '__main__': main()
