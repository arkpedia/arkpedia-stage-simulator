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
from PIL import Image
import UnityPy
from UnityPy.helpers.MeshHelper import MeshHandler

SCENE = re.compile(r'scenes/obt/(?:main|hard|training)/(level_[^/]+)/\1\.ab')
# The effects that hang on a map, and the levels whose sky is one of them.
EFFECTS, SKIES = 'battle/prefabs/effects/map.ab', {'level_hard_14-04', 'level_main_14-17', 'level_main_14-18', 'level_main_14-19', 'level_main_14-20', 'level_main_15-01'}
# Bytes a value takes. Directions and corner colours need one, places two.
ATTRIBUTES = {'position': 2, 'uv': 2, 'uv1': 2, 'normal': 1, 'colour': 1}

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

def store(out, name, image, quality):
    data = io.BytesIO(); image.save(data, 'webp', quality=quality, method=4); data = data.getvalue(); stamp = hashlib.sha256(data).hexdigest()
    name = f"{re.sub(r'[^A-Za-z0-9_-]+', '_', name)}_{stamp[:6]}.webp"; (out / name).write_bytes(data)
    return {'path': name, 'bytes': len(data), 'sha256': stamp}
def colour_picture(image): return image.convert('RGB') if 'A' not in image.getbands() or image.getchannel('A').getextrema() == (255, 255) else image.convert('RGBA')
# A solid surface may keep something else in the transparency, and a picture loses its colours where it is clear.
def solid_picture(image): return image.convert('RGB')
def small(image): image.thumbnail((512, 512), Image.LANCZOS); return image
def metal_picture(image):
    # Metal is in red and gloss in the transparency. Pictures here never hide numbers in their transparency: some browsers spoil them.
    bands = image.convert('RGBA').split(); return small(Image.merge('RGB', (bands[0], bands[3], bands[0])))
def relief_picture(image): return small(image.convert('RGB'))

class Pictures:
    def __init__(self, out): self.out, self.files = out, {}
    def keep(self, entry): self.files[entry['path']] = entry; return entry['path']
    def add(self, pointer, make=colour_picture, quality=86):
        key = (*place(pointer), make.__name__)
        if key not in PICTURES: texture = pointer.read(); PICTURES[key] = store(self.out, texture.m_Name, make(texture.image), quality)
        return self.keep(PICTURES[key])
    def light(self, entry, channel):
        """A light map as plain colours: the root of each value over the brightest. With it the picture of the sun's shadows."""
        texture = entry.m_Lightmap.read(); usage, image = int(texture.m_LightmapFormat), np.asarray(texture.image.convert('RGBA')).astype(np.float32) / 255
        # Unity's encodings: a multiplier in the transparency up to 5, or twice the colour.
        if usage not in (1, 2, 5, 7): raise ValueError(f'Unknown light map encoding {usage}')
        light = image[..., :3] * (2 if usage in (1, 7) else 5 * image[..., 3:]); most = max(.1, float(np.percentile(light, 99.95)))
        out = {'map': self.keep(store(self.out, 'light', Image.fromarray((np.sqrt(np.clip(light / most, 0, 1)) * 255).round().astype(np.uint8)), 90)), 'most': round(most, 4)}
        if entry.m_ShadowMask.path_id: out['shade'] = self.keep(store(self.out, 'shade', entry.m_ShadowMask.read().image.convert('RGBA').getchannel(max(0, channel)), 78))
        return out

def reflections(pointer, strength):
    """The picture around a stage: six faces from 32 pixels down to one, as the roots of the values over the brightest."""
    from UnityPy.export.Texture2DConverter import parse_image_data
    from UnityPy.helpers.ResourceReader import get_resource_data
    cube = pointer.read(); reader = cube.object_reader; kind = int(cube.m_TextureFormat); stream = cube.m_StreamData
    data = get_resource_data(stream.path, reader.assets_file, stream.offset, stream.size) if stream and stream.path else bytes(cube.image_data)
    block, size = {47: (4, 16), 34: (4, 8), 45: (4, 8), 48: (4, 16), 49: (5, 16), 50: (6, 16), 51: (8, 16), 4: (1, 4), 3: (1, 3)}[kind]
    level = lambda side: (-(-side // block)) ** 2 * size
    sides = [max(1, cube.m_Width >> k) for k in range(cube.m_MipCount)]; face = sum(map(level, sides)); faces = []
    if len(data) < 6 * face: raise ValueError('Incomplete reflection picture')
    for k, side in enumerate(sides):
        if side > 32: continue
        for f in range(6):
            at = f * face + sum(map(level, sides[:k])); image = parse_image_data(data[at:at + level(side)], side, side, kind, reader.version, reader.platform, None, False)
            pixels = np.asarray(image.convert('RGBA')).astype(np.float32) / 255; faces.append(pixels[..., :3] * (5 * pixels[..., 3:] if int(cube.m_LightmapFormat) in (2, 5, 9) else 1))
    values = np.concatenate([f.reshape(-1, 3) for f in faces]) * strength; most = max(.01, float(values.max()))
    return {'side': min(32, sides[0]), 'most': round(most, 4)}, (np.sqrt(np.clip(values / most, 0, 1)) * 255).round().astype(np.uint8).tobytes()

def material_of(mat, pictures):
    """A material in the client's own terms. Its colours are used as stored: the client computes its light without colour correction."""
    p = mat.m_SavedProperties; shader = shader_name(mat.m_Shader); last = shader.split('/')[-1]
    floats = dict(p.m_Floats); colors = {k: [round(v, 4) for v in (c.r, c.g, c.b, c.a)] for k, c in p.m_Colors}; number = lambda name, usual=0.: round(floats.get(name, usual), 4)
    maps = {k: v for k, v in p.m_TexEnvs if v.m_Texture.path_id}; words = set(getattr(mat, 'm_ValidKeywords', None) or (getattr(mat, 'm_ShaderKeywords', '') or '').split())
    out = {'shader': shader, 'queue': mat.m_CustomRenderQueue}; main = maps.get('_MainTex')
    if main:
        holes = 'Particles/' in shader or words & {'_ALPHATEST_ON', '_ALPHABLEND_ON', '_ALPHAPREMULTIPLY_ON'} or last == 'StandardWater'
        out['map'] = pictures.add(main.m_Texture, colour_picture if holes else solid_picture); st = [main.m_Scale.x, main.m_Scale.y, main.m_Offset.x, main.m_Offset.y]
        if st != [1, 1, 0, 0] and last != 'Standard-Blend': out['mapSt'] = [round(x, 5) for x in st]
    if 'Ram/Disturb' in shader: return {**out, 'kind': 'blend', 'color': [round(2 * v, 4) for v in colors['_MainColor'][:3]], 'alpha': 1}
    if 'Particles/' in shader:
        # Picture times tint times two.
        tint = colors.get('_TintColor', [.5, .5, .5, .5]); return {**out, 'kind': 'add' if 'Add' in last else 'blend', 'color': [2 * v for v in tint[:3]], 'alpha': 2 * tint[3]}
    if last == 'StylizedWater':
        deep = colors['_DeepWaterColor']; return {**out, 'kind': 'blend', 'color': [v * deep[3] * number('_WaterColorIntensity', 1) for v in deep[:3]], 'alpha': deep[3]}
    if 'Unlit' in shader or last == 'Shadow': return {**out, 'kind': 'plain', 'color': colors.get('_Color', [1, 1, 1, 1])[:3] if last in ('Unlit Texture', 'Color', 'Shadow') else [1, 1, 1], 'alpha': 1}
    if last == 'StandardWater':
        # Still water: its picture in the sun, the mean of its sky and its own glow.
        glow = colors.get('_EmissionColor', [0, 0, 0, 0]); sky = number('_SkyStrength', 1) * .22
        return {**out, 'kind': 'water', 'color': colors['_Color'][:3], 'alpha': colors['_Color'][3], 'glow': [round(v * glow[3] + sky * .5, 4) for v in glow[:3]]}
    if not last.startswith('Standard'): raise ValueError(f'Unknown surface {shader}')
    color = colors.get('_Color', [1, 1, 1, 1]); out.update(kind='glass' if words & {'_ALPHABLEND_ON', '_ALPHAPREMULTIPLY_ON'} else 'lit', color=color[:3], alpha=color[3])
    if '_ALPHATEST_ON' in words: out['cutoff'] = number('_Cutoff', .5)
    if '_METALLICGLOSSMAP' in words and '_MetallicGlossMap' in maps: out['metalMap'] = pictures.add(maps['_MetallicGlossMap'].m_Texture, metal_picture); out['gloss'] = number('_GlossMapScale', 1)
    else: out['metal'] = number('_Metallic'); out['gloss'] = number('_Glossiness', .5)
    if '_NORMALMAP' in words and '_BumpMap' in maps: out['relief'] = pictures.add(maps['_BumpMap'].m_Texture, relief_picture, 82); out['reliefScale'] = number('_BumpScale', 1)
    if '_EMISSION' in words and any(glow := colors.get('_EmissionColor', [0, 0, 0, 1])[:3]):
        out['glow'] = glow
        if '_EmissionMap' in maps: out['glowMap'] = pictures.add(maps['_EmissionMap'].m_Texture, solid_picture)
    if '_GLOSSYREFLECTIONS_OFF' in words: out['dull'] = True
    if last in ('StandardDirectional', 'StandardRealtimeShadowAndWaving') and '_BakeShadowIntensity' in floats: out['shade'] = number('_BakeShadowIntensity', 1)
    if (last == 'StandardDirectional' and floats.get('_Cull') == 0) or (last == 'StandardRealtimeShadowAndWaving' and floats.get('_Cull', 0) == 0): out['both'] = True
    if 'HG_ICE' in words and number('_Glossiness') >= number('_SmoothThreshold'): out['bright'] = round(number('_Glossiness') * (number('_LightMapIntensity', 1) - 1) + 1, 4)
    if last in ('Standard-Blend', 'StandardRealtimeShadow') and floats.get('_BlendStrength', 0) > .01 and '_BlendRangeCtrl' in colors:
        # The red of a corner says how far a surface has changed into a second one.
        out['turn'] = [*colors['_BlendRangeCtrl'][:2], number('_BlendStrength')]
        if '_MainTex2' in maps: out['map2'] = pictures.add(maps['_MainTex2'].m_Texture, solid_picture)
        else: out['color2'] = colors.get('_BlendColor', [1, 1, 1, 1])[:3]
    return out

def behaviour(o): return o.read(check_read=False).m_Script.read().m_ClassName
def sky_of(objects): return [e['key'] for o in objects if behaviour(o) == 'MapGraphic' for e in o.read_typetree()['_effectSettings']['mapEffects'] if '_background_' in e['key']]
def below(go):
    yield go
    for child in component(go, 'Transform').m_Children: yield from below(child.read().m_GameObject.read())
def edge_of(objects):
    """How the client darkens the edges of the screen on this map (Unity's Vignette)."""
    for o in objects:
        if behaviour(o) != 'PostProcessVolume': continue
        volume = o.read(check_read=False)
        if not volume.m_Enabled or not shown(volume.m_GameObject.read()) or not volume.sharedProfile.path_id: continue
        for setting in volume.sharedProfile.read().settings:
            setting = setting.read(); tree = setting.object_reader.read_typetree(); value = {k: v['value'] for k, v in tree.items() if isinstance(v, dict) and v.get('overrideState')}
            if setting.m_Script.read().m_ClassName != 'Vignette' or not tree.get('active', 1) or not value.get('enabled') or not value.get('intensity'): continue
            if value.get('mode') or value.get('rounded'): raise ValueError('Unknown kind of dark edge')
            colour = value.get('color', {'r': 0, 'g': 0, 'b': 0}); centre = value.get('center', {'x': .5, 'y': .5}); round_ = value.get('roundness', 1)
            return {'color': [round(colour[k], 4) for k in 'rgb'], 'centre': [round(centre[k], 4) for k in 'xy'], 'strength': round(value['intensity'] * 3, 4), 'soft': round(value.get('smoothness', .2) * 5, 4), 'round': round(6 - 5 * round_, 4)}

def export_level(job):
    level, bundles, effects, out = job; out = Path(out); env = UnityPy.load(*bundles, *effects); pictures = Pictures(out)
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
    sun, channel = None, 0
    for o in of('Light'):
        light = o.read(); go = light.m_GameObject.read()
        # Every other light is in the light map already.
        if light.m_Type != 1 or not light.m_Enabled or light.m_BakingOutput.lightmapBakeMode.lightmapBakeType == 2 or not shown(go): continue
        if sun: raise ValueError('Two suns')
        ahead = world(component(go, 'Transform'))[:3, 2]; ahead = ahead / np.linalg.norm(ahead); c = light.m_Color; channel = light.m_BakingOutput.occlusionMaskChannel
        sun = {'to': [round(float(v), 4) for v in (-ahead[0], -ahead[1], ahead[2])], 'color': [round(v * light.m_Intensity, 4) for v in (c.r, c.g, c.b)]}
    lights = [pictures.light(entry, channel) for entry in of('LightmapSettings')[0].read().m_Lightmaps]
    settings = of('RenderSettings')[0].read(); sky = settings.m_AmbientSkyColor; ambient = [round(v * settings.m_AmbientIntensity, 4) for v in (sky.r, sky.g, sky.b)]
    probes = [r for r in (o.read() for o in of('ReflectionProbe')) if r.m_BakedTexture.path_id and shown(r.m_GameObject.read())]
    if probes: probe = max(probes, key=lambda r: r.m_BoxSize.x * r.m_BoxSize.y * r.m_BoxSize.z); around = reflections(probe.m_BakedTexture, probe.m_IntensityMultiplier)
    else: around = reflections(settings.m_GeneratedSkyboxReflection, settings.m_ReflectionIntensity) if settings.m_GeneratedSkyboxReflection.path_id else None
    # The sky behind a few maps is an effect of its own: two sheets.
    behind = [component(renderer, 'MeshRenderer') for key in sky_of(of('MonoBehaviour')) for path, o in env.container.items() if path.split('/')[-1] == f'{key.lower()}.prefab' for renderer in below(o.read())]
    if any(sky_of(of('MonoBehaviour'))) != any(behind): raise ValueError('No sky')
    materials, names, batches, meshes, seen = [], {}, {}, {}, set()
    for r in (*(o.read() for o in of('MeshRenderer')), *filter(None, behind)):
        go = r.m_GameObject.read()
        # Some surfaces only throw shadows, which are in the pictures already.
        if not r.m_Enabled or r.m_CastShadows == 3 or not shown(go): continue
        filt = component(go, 'MeshFilter')
        if filt is None or not filt.m_Mesh.path_id or not any(m.path_id for m in r.m_Materials): continue
        ref = (filt.object_reader.assets_file.name, filt.m_Mesh.file_id, filt.m_Mesh.path_id)
        if ref not in meshes:
            h = MeshHandler(filt.m_Mesh.read()); h.process(); arr = lambda a, n: None if a is None or not len(a) else np.array([v[:n] for v in a], dtype=np.float64)
            meshes[ref] = arr(h.m_Vertices, 3), arr(h.m_UV0, 2), arr(h.m_UV1, 2), arr(h.m_Normals, 3), arr(h.m_Colors, 4), [np.array(g, dtype=np.int64).reshape(-1, 3) for g in h.get_triangles()]
        pos, uv, uv1, normals, colours, groups = meshes[ref]; batch = r.m_StaticBatchInfo; packed = bool(batch.subMeshCount)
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
            turned = np.tile([0., 0., 1.], (len(used), 1)) if normals is None else normals[used] @ np.linalg.inv(matrix[:3, :3])
            turned = turned * [1, 1, -1]; turned /= np.maximum(np.linalg.norm(turned, axis=1, keepdims=True), 1e-9)
            second = uv1 if uv1 is not None else uv
            # Static batching has applied a mesh's place on the light map already.
            baked = np.zeros((len(used), 2)) if second is None or light is None else second[used] if packed else second[used] * [st.x, st.y] + [st.z, st.w]
            b = batches.setdefault((names[key], light), {**{name: [] for name in ATTRIBUTES}, 'index': [], 'n': 0})
            b['position'].append(v); b['uv'].append(np.zeros((len(used), 2)) if uv is None else uv[used]); b['uv1'].append(baked); b['normal'].append(turned); b['colour'].append(np.ones((len(used), 4)) if colours is None else colours[used] / (255 if colours.max() > 1 else 1)); b['index'].append(index + b['n']); b['n'] += len(used)
    for o in objs:
        if o.type.name in ('ParticleSystem', 'SpriteRenderer', 'SkinnedMeshRenderer', 'Animator', 'Animation') : left_out[o.type.name] = left_out.get(o.type.name, 0) + 1
    edge = edge_of(of('MonoBehaviour')); blob = bytearray(); parts = []
    # What can be seen through is drawn last, in the client's order and from the ground up.
    clear = lambda m: materials[m]['kind'] in ('add', 'blend', 'glass', 'water')
    order = lambda x: (clear(x[0][0]), (materials[x[0][0]]['queue'], float(np.concatenate(x[1]['position'])[:, 2].mean())) if clear(x[0][0]) else (0, 0), x[0][0], x[0][1] if x[0][1] is not None else -1)
    for (mat, light), b in sorted(batches.items(), key=order):
        part = {'material': mat, **({} if light is None else {'light': light}), 'vertices': b['n']}
        for name, size in ATTRIBUTES.items():
            a = np.concatenate(b[name])
            if name == 'normal' and materials[mat]['kind'] not in ('lit', 'glass', 'water') or name == 'colour' and (a.min() > .995 or materials[mat]['kind'] not in ('add', 'blend') and 'turn' not in materials[mat]): continue
            low, span = (a.min(0), np.maximum(np.ptp(a, 0), 1e-6)) if size == 2 else (np.full(a.shape[1], -1. if name == 'normal' else 0.), np.full(a.shape[1], 2. if name == 'normal' else 1.))
            # Whole numbers between the least and the greatest value of each axis, one axis after the other: that packs best.
            data = np.round(np.clip((a - low) / span, 0, 1) * (65535 if size == 2 else 255)).astype('<u2' if size == 2 else 'u1').T.tobytes()
            blob += b'\0' * (-len(blob) % 4); part[name] = [len(blob), size, *([round(float(x), 6) for x in (*low, *span)])]; blob += data
        index = np.concatenate(b['index']).ravel(); wide = b['n'] > 65535; blob += b'\0' * (-len(blob) % 4); part['index'] = [len(blob), len(index), 4 if wide else 2]
        blob += index.astype('<u4' if wide else '<u2').tobytes(); blob += b'\0' * (-len(blob) % 4); parts.append(part)
    if around: around[0]['at'] = len(blob); blob += around[1]
    packed = gzip.compress(bytes(blob), 9, mtime=0); (out / f'{level}.bin').write_bytes(packed)
    stamp = lambda name, data: {'path': name, 'bytes': len(data), 'sha256': hashlib.sha256(data).hexdigest()}
    keys = sorted({k for k, _ in tiles.values()}); files = pictures.files
    scene = {'schemaVersion': 1, 'level': level, 'rows': rows, 'cols': cols, 'tileKeys': keys, 'tiles': [[keys.index(tiles[r, c][0]) for c in range(cols)] for r in range(rows)],
             'heights': [[tiles[r, c][1] for c in range(cols)] for r in range(rows)], 'ambient': ambient, **({'sun': sun} if sun else {}), **({'around': around[0]} if around else {}), **({'edge': edge} if edge else {}), 'lights': lights, 'materials': materials, 'meshes': parts,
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
    sky = [good(EFFECTS), *filter(None, map(good, closure(EFFECTS)))]; levels = {m[1]: n for n in names if (m := SCENE.fullmatch(n))}; only = args.only.split(',') if args.only else sorted(levels); jobs, missing = [], []
    for level in only:
        if not good(levels[level]): missing.append(level); continue
        jobs.append((level, [good(levels[level]), *filter(None, map(good, closure(levels[level])))], sky if level in SKIES else [], str(args.out)))
    if missing: print(len(missing), 'levels not downloaded, such as', missing[0])
    with ProcessPoolExecutor(6) as pool: done = list(pool.map(attempt, jobs))
    scenes, files, failed, packed, shaders, left = {}, {}, {}, 0, set(), {}
    # With --only the other scenes of the folder stay.
    before = args.out / 'manifest.json'
    if args.only and before.exists() and (old := json.loads(before.read_text()))['version'] == listing['versionId']: scenes.update(old['scenes'])
    for level, *rest in done:
        if len(rest) == 1: failed[level] = rest[0]; continue
        entry, pictures, size, _, out, used = rest; scenes[level] = entry; files.update(pictures); packed += size; shaders |= set(used)
        for k, v in out.items(): left[k] = left.get(k, 0) + v
    manifest = {'schemaVersion': 1, 'provider': 'official-global-android', 'version': listing['versionId'], 'scenes': dict(sorted(scenes.items()))}
    (args.out / 'manifest.json').write_text(json.dumps(manifest, separators=(',', ':')) + '\n')
    print(len(done) - len(failed), 'of', len(only), 'scenes,', len(files), 'pictures of', sum(f['bytes'] for f in files.values()) // 1024, 'KB,', packed // 1024, 'KB of geometry; left out', left); print('  shaders:', sorted(shaders))
    for level, why in failed.items(): print('  failed:', level, why)

if __name__ == '__main__': main()
