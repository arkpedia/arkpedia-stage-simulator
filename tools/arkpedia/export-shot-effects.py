#!/usr/bin/env python3
# SPDX-License-Identifier: GPL-3.0-or-later
"""Export how the client draws a fight: which projectile a unit fires, the effects of its flight and its impact, and the
effects of a unit's strikes and skills on its own body and on whom it hits.

Inputs are unzipped official Global Android bundles whose checksums match hot_update_list.json. An effect becomes one
JSON file: its particle systems, trails and meshes, each with the matrix it has in the prefab, in the client's axes
(x is the way the shot flies, y across it, -z up). Curves are reduced to the points that matter. shared/arkpedia/
client-effect.js plays them. A material keeps the client's soft mask (`cut`), ripple (`wave`) and scrolling (`flow`),
and a particle the numbers that drive them over its life (`data`). An animator's clip becomes what it does to each part
(`move`, `paint`, `shown`). Left out: sub-emitters, collisions, legacy animations.
--operators exports only those, from a client that has them before Global: all the effects of their own bundles, beside
the table of their shots, strikes and skills. That client's bundles carry a short hash in their names, and every bundle
in the folder counts as needed, so it takes no --index.
`kits` tells how each enemy looks in its phases, its casts and with its buffs (tools/arkpedia/enemy_kits.py), and every
effect it names is exported with the rest. --templates are buff_template_data.json files, the leading one first: Global's,
then China's for what Global does not have yet.
Usage: export-shot-effects.py --bundles <dir> --manifest <hot_update_list.json> --index <.idx> --templates <json,...> --out <dir> [--only <effect,...>|drones|kits]
       export-shot-effects.py --bundles <dir> --manifest <hot_update_list.json> --operators <char_...,...> --out <dir>
--only exports a part, listed in part.json beside it.
"""
import argparse, base64, hashlib, json, math, os, re, struct, sys, zlib
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'local-extract'))
import aklz4  # noqa: F401  (registers the LZ4AK decoder)
import UnityPy
from enemy_kits import ability_acts, bundle_kits, finish_kits, join_kits, kit_effects, kit_shots
from PIL import Image
from UnityPy.helpers.MeshHelper import MeshHandler

TEXTURE_SIZE, JOBS = 256, 4
EMPTY = (None, '', 'none')
# Devices whose projectile is named in their skill's logic, not on the unit.
NAMED = [['trap_007_ballis', 'projectile_ballis', False, True], ['trap_214_dqballis', 'projectile_ballis', False, True]]
# Lemuen's third skill has three projectiles: the crosshair, the lock and this one, the shell that falls.
FIXED = {('char_4193_lemuen', 's3'): 'projectile_chr_lemuen_s3_attack'}
# Effects that a talent or a skill's logic puts on the board, not named in the lists read here.
# What a buff of a device shows by a condition: Theresis' shield under Ascalon's strikes, one after the other.
STRUCK = [f'enemy_mpascl_hit_{n:02}' for n in (1, 2, 4, 3)]
EXTRA = [*STRUCK, 'buff_ fragile_01', *(f'buff_{n}' for n in 'stun frozen frozen_to_enemy sleep cold silence sluggish slowdown defdown defup atkup burn poison weak'.split()),
         *(f'common_{n}' for n in 'root_01 levitate_01 buff_fear shield_01 invincible_01 invisible disarm_01 locked_01 char_birth_01 char_die_01 enemy_die_01 heal_hit_01 hit_01 magic_hit_01 ranger_hit_01 enemy_hit_01 slow_01 trap_broken'.split()),
         *(f'haruka_{n}' for n in 'talent_01_buff talent_01_buff_hit talent_02_hit skill_02_hit skill_02_hit_range skill_03_hit skill_03_hit_buff skill_03_range'.split()),
         *(f'ines_{n}' for n in 'range_01 range_02 label_01 label_start_01 skill_01_debuff_01 skill_03_buff_01 skill_03_getlabel_range_01 imprison_01'.split()),
         *(f'lemuen_{n}' for n in 'skill_02_crosshair_01 skill_02_crosshair_02 skill_03_crosshair_01 skill_03_crosshair_02 skill_03_crosshair_range talent_buff_01'.split()), 'faust_t_invincible',
         *(f'whitw2_{n}' for n in 'birth_01 skill_03_buff_start skill_03_mark_01 skill_03_mark_02 skill_03_token_hit_01'.split())]
# The same, for conditions that only the operators of another client bring along.
EXTRA_OWN = ['common_nightmare_debuff']
# A few prefabs hold values that are not numbers; the client treats those as nothing.
r3 = lambda v: round(float(v), 3) if math.isfinite(v) else 0
component = lambda pair: getattr(pair, 'component', pair)

def mul(a, b): return [[sum(a[i][k] * b[k][j] for k in range(4)) for j in range(4)] for i in range(4)]
def trs(p, q, s):
    x, y, z, w = q.x, q.y, q.z, q.w
    r = [[1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w)],
         [2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w)],
         [2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)]]
    return [[r[i][j] * (s.x, s.y, s.z)[j] for j in range(3)] + [(p.x, p.y, p.z)[i]] for i in range(3)] + [[0, 0, 0, 1]]
IDENTITY = [[float(i == j) for j in range(4)] for i in range(4)]

def simplify(points, tolerance):
    """The fewest of `points` ([t, value...]) whose straight lines stay within the tolerance."""
    keep, stack = {0, len(points) - 1}, [(0, len(points) - 1)]
    while stack:
        a, b = stack.pop(); worst, at = tolerance, None
        for i in range(a + 1, b):
            k = (points[i][0] - points[a][0]) / (points[b][0] - points[a][0])
            error = max(abs(p + (q - p) * k - v) for p, q, v in zip(points[a][1:], points[b][1:], points[i][1:]))
            if error > worst: worst, at = error, i
        if at is not None: keep.add(at); stack += [(a, at), (at, b)]
    return [[r3(v) for v in points[i]] for i in sorted(keep)]
def hermite(keys, t):
    if t <= keys[0]['time']: return keys[0]['value']
    for a, b in zip(keys, keys[1:]):
        if t > b['time']: continue
        d = b['time'] - a['time']; u = (t - a['time']) / d if d else 1; m0, m1 = a['outSlope'], b['inSlope']
        if not (abs(m0) < 1e6 and abs(m1) < 1e6): return a['value'] if u < 1 else b['value']
        return (2*u**3 - 3*u*u + 1) * a['value'] + (u**3 - 2*u*u + u) * d * m0 + (3*u*u - 2*u**3) * b['value'] + (u**3 - u*u) * d * m1
    return keys[-1]['value']
def curve_points(curve, scale):
    keys = curve['m_Curve']
    if not keys: return [[0, 0], [1, 0]]
    points = [[i / 64, hermite(keys, i / 64) * scale] for i in range(65)]
    return simplify(points, max(1e-4, max(abs(p[1]) for p in points) * .02))
def curve(c):
    """A number, {r: [low, high]} for a random one, {c: points} along time, or {c, d} for a random curve between two."""
    state = c['minMaxState']; scale = c['scalar']
    if state == 0: return r3(scale)
    if state == 3: return {'r': [r3(c['minScalar']), r3(scale)]}
    high = curve_points(c['maxCurve'], scale)
    if state == 1: return high[0][1] if all(p[1] == high[0][1] for p in high) else {'c': high}
    return {'c': high, 'd': curve_points(c['minCurve'], c['minScalar'] if 'minScalar' in c else scale)}
def colour(c): return [r3(c[k]) for k in 'rgba']
def gradient_points(g):
    colours, alphas = g['m_NumColorKeys'], g['m_NumAlphaKeys']
    ck = [(g[f'ctime{i}'] / 65535, [g[f'key{i}'][k] for k in 'rgb']) for i in range(colours)]
    ak = [(g[f'atime{i}'] / 65535, [g[f'key{i}']['a']]) for i in range(alphas)]
    def at(keys, t):
        if t <= keys[0][0]: return keys[0][1]
        for (t0, v0), (t1, v1) in zip(keys, keys[1:]):
            if t <= t1: return v1 if g['m_Mode'] == 1 else [a + (b - a) * ((t - t0) / (t1 - t0) if t1 > t0 else 1) for a, b in zip(v0, v1)]
        return keys[-1][1]
    times = sorted({0, 1, *(t for t, _ in ck), *(t for t, _ in ak)})
    return simplify([[t, *at(ck, t), *at(ak, t)] for t in times], .004)
def gradient(g):
    """[r, g, b, a], {r: [one, other]} for a random mix, {c: points} along time, or {c, d} for two of those."""
    state = g['minMaxState']
    if state == 0: return colour(g['maxColor'])
    if state == 2: return {'r': [colour(g['minColor']), colour(g['maxColor'])]}
    high = gradient_points(g['maxGradient'])
    if state == 3: return {'c': high, 'd': gradient_points(g['minGradient'])}
    return {'c': high, **({'any': 1} if state == 4 else {})}

RECENT = {}
def recent(pointer):
    """An object that is read again and again, such as a material at every moment of a clip."""
    if pointer.path_id not in RECENT:
        if len(RECENT) > 300: RECENT.clear()
        RECENT[pointer.path_id] = pointer.read()
    return RECENT[pointer.path_id]
def named(kind, thing, into, make=lambda thing: thing):
    """Files a picture or mesh under its name, or under name~2 and on when the effect has another one of that name."""
    name, n = thing.m_Name or kind, 1; key, own = name, thing.object_reader.path_id
    while key in into and into[key][0] != own: n += 1; key = f'{name}~{n}'
    if key not in into: into[key] = (own, make(thing))
    return key if into[key][1] is not None else None
LOST = set()  # materials whose bundle is not here: such a part cannot be drawn
def material_of(renderer, textures, index=0, over=None):
    """`over` gives what a clip sets at one moment: { crc of the property: { channel: value } }."""
    if index >= len(renderer.m_Materials) or not renderer.m_Materials[index].path_id: return None
    try: m = recent(renderer.m_Materials[index]); name = recent(m.m_Shader).m_ParsedForm.m_Name
    except (FileNotFoundError, AttributeError) as error: LOST.add(str(error)[:90]); return None
    p = m.m_SavedProperties; maps = {k: v for k, v in p.m_TexEnvs if v.m_Texture.path_id}; floats = dict(p.m_Floats); colours = {k: [v.r, v.g, v.b, v.a] for k, v in p.m_Colors}; spots = {k: [v.m_Scale.x, v.m_Scale.y, v.m_Offset.x, v.m_Offset.y] for k, v in maps.items()}
    if over:
        hashed = lambda key: over.get(zlib.crc32(key.encode()) & 0xfffffff, {})
        for key in floats: floats[key] = hashed(key).get('one', floats[key])
        for table, tail in ((colours, ''), (spots, '_ST')):
            for key, values in table.items(): table[key] = [hashed(key + tail).get(i, v) for i, v in enumerate(values)]
    particle, number = 'Particles' in name, lambda key, default=0: r3(floats.get(key, default))
    # Without a picture the client draws white: only what gets its form from another one is worth drawing.
    if '_MainTex' not in maps and not (particle and ('/Ram/' in name and '_RamTex' in maps or 'Dissolve' in name and '_DissolveTex' in maps)): return None
    result = {}
    def picture(key, scale='St', slot='map', into=None):
        into = result if into is None else into; into[slot] = named('picture', recent(maps[key].m_Texture), textures)
        st = [r3(v) for v in spots[key]]
        if over is not None or st != [1, 1, 0, 0]: into[slot + scale if into is result else 'st'] = st
        return into
    try:
        if '_MainTex' in maps: picture('_MainTex')
        if '_RamTex' in maps and '/Ram/' in name: picture('_RamTex', slot='ram')
        if particle: form_of(name, m, maps, spots, number, colours, result, picture, over is not None)
    except FileNotFoundError as error: LOST.add(str(error)[:90]); return None
    # The plain shaders fix their blending; the ones with options keep it in the material. 1 adds, 10 covers.
    fixed = 'add' if re.search(r'\bAdd(itive)?\b', name) else 'alpha' if re.search(r'\bA(B|lphaBlend)\b', name) else None
    if (fixed or ('add' if floats.get('_DstBlend') == 1 else 'alpha')) == 'add' and particle: result['add'] = 1
    tint = colours.get('_MainColor' if 'CustomData' in name or 'Disturb' in name else '_TintColor') if particle else None
    if tint:
        if name.endswith('Disturb Origin'): tint = [v * tint[3] for v in tint]
        if name.endswith('Disturb Anchor'): tint = [v * (number('_MainColorACtrl') * (tint[3] - 1) + 1) for v in tint]
        if 'CustomData' in name: tint = [*tint[:3], tint[3] * number('_Opacity', 1)]
        if 'VertexColor Major' in name: tint = [1, 1, 1, tint[3] / 2]
        result['tint'] = [r3(v) for v in tint]
    # Two particle shaders do not double the colour.
    plain = name in ('Particles/Standard Unlit', 'Legacy Shaders/Particles/Alpha Blended Premultiply')
    if plain:
        if 'Unlit' in name: result['tint'] = [r3(v) for v in colours.get('_Color', [1, 1, 1, 1])]
        # Its picture holds light that is already dimmed by its own transparency.
        else: result['ready'] = 1; result.pop('tint', None)
    elif particle: result['double'] = 1
    for key, slot in (('_MainTexChannel', 'channel'), ('_RamTexChannel', 'ramChannel')):
        if floats.get(key) in (1, 2, 3): result[slot] = int(floats[key])
    return result
def form_of(name, m, maps, spots, number, colours, result, picture, animated):
    """The mask, ripple and scrolling of a particle shader, as the source text in the client's shader bundle reads them."""
    pair = lambda a, b: [number(a), number(b)]; moving = lambda into, speed: into.update({'flow': speed}) if any(speed) else None
    def cut(key, amount, edge, speed=(0, 0), channel=0, slot='cut'):
        # No picture is white there: the part is then cut whole, or not at all.
        value = {'amount': amount, 'edge': max(edge, .001), **({'channel': channel} if channel else {})}
        if key in maps: picture(key, into=value)
        moving(value, list(speed)); result[slot] = value
    scale = spots['_MainTex'][:2] if '_MainTex' in maps else [1, 1]
    if 'Dissolve(CustomData)' in name or 'Disturb(CustomData' in name:
        keyed = '_HGCUSTOMVERTEXSTREAM_ON' in (list(getattr(m, 'm_ValidKeywords', None) or []) or str(getattr(m, 'm_ShaderKeywords', '') or ''))
        if keyed: result['keyed'] = 1
        moving(result, pair('_MainUSpeed', '_MainVSpeed')); speed = pair('_DissolveUSpeed', '_DissolveVSpeed'); channel = int(number('_DissolvTexChannel'))
        if 'Dissolve(CustomData)' in name:
            if number('_UseDissolveTex') and '_DissolveTex' in maps: cut('_DissolveTex', number('_DissolveIntensity'), number('_BorderWidth', .1), speed, channel)
        else:
            if '_DissolveTex' in maps or keyed or animated or number('_Amount', .5) > 0: cut('_DissolveTex', number('_Amount', .5), number('_BorderWidth', .1), speed, channel)
            if '_DisturbTex' in maps and (keyed or animated or any(pair('_IntensityU', '_IntensityV'))):
                wave = picture('_DisturbTex', into={'by': pair('_IntensityU', '_IntensityV'), 'main': [number('_DisturbInfluenceMainUV', 1)] * 2, 'cut': [number('_DisturbInfluenceDissolveUV')] * 2, **({'channel': c} if (c := int(number('_DisturbTexChannel'))) else {})})
                moving(wave, pair('_DisturbUSpeed', '_DisturbVSpeed')); result['wave'] = wave
    elif 'Disturb Origin' in name or 'Disturb Anchor' in name:
        anchor = 'Anchor' in name; drift = colours.get('_UVTween') if anchor else None
        if anchor and drift: moving(result, [r3(v) for v in drift[:2]])
        over = spots['_DissolveTex'][:2] if '_DissolveTex' in maps else [1, 1]
        if anchor and number('_ToggleUseDissolve') and '_DissolveTex' in maps: cut('_DissolveTex', number('_Amount', .5), number('_BorderWidth', .1))
        if '_DisturTex' in maps and (animated or any(pair('_IntensityU', '_IntensityV'))):
            wave = picture('_DisturTex', into={'by': pair('_IntensityU', '_IntensityV'), 'main': [r3(v) for v in scale], 'cut': [r3(v) for v in over]})
            if anchor: wave['mid'] = pair('_AnchorU', '_AnchorV')
            if anchor and drift: moving(wave, [r3(v) for v in drift[2:]])
            result['wave'] = wave
    elif 'Double' in name:
        for i, slot in (('01', 'cut'), ('02', 'cut2')):
            if f'_DissolveTex_{i}' in maps: cut(f'_DissolveTex_{i}', number(f'_Amount_{i}', .5), number(f'_BorderWidth_{i}', .1), slot=slot)
    elif '/Dissolve/' in name:
        tween = colours.get('_UVTween') if 'UVTween' in name else None
        if tween: moving(result, [r3(v) for v in tween[:2]])
        cut('_DissolveTex', number('_Amount', .5), number('_BorderWidth', .1), [r3(v) for v in tween[2:]] if tween else (0, 0))
        if 'VertexColor Major' in name: result['cut']['fade'] = 1

# How many numbers each vertex stream of a particle renderer holds, from UV (4) on.
STREAMS = {4: 2, 5: 2, 6: 2, 7: 2, 8: 1, 9: 1, 10: 3, 11: 1, 12: 1, 13: 2, 14: 3, 15: 1, 16: 3, 17: 1, 18: 3, 19: 3, 20: 1, 21: 1, 22: 1, **{23 + k: k % 4 + 1 for k in range(16)}}
def data_of(ps, r):
    """The numbers a particle hands to its shader: where the main picture, the mask and the ripple move to, and how much of the last two."""
    if not r['m_UseCustomVertexStreams']: return None
    module, floats = ps['CustomDataModule'], []
    for stream in r['m_VertexStreams']:
        for k in range(STREAMS.get(stream, 0)):
            n = (stream - 31) // 4 if stream >= 31 else None; value = 0
            if n is not None and module['enabled'] and module[f'mode{n}'] == 1 and k < module[f'vectorComponentCount{n}']: value = curve(module[f'vector{n}_{k}'])
            elif 23 <= stream <= 30: value = {'r': [0, 1]}
            elif stream == 21: value = {'c': [[0, 0], [1, 1]]}
            floats.append(value)
    floats = (floats + [0] * 10)[2:10]; data = {'main': floats[0:2], 'cut': floats[2:4], 'amount': floats[4], 'by': floats[5], 'wave': floats[6:8]}
    return {k: v for k, v in data.items() if v not in (0, [0, 0])} or None

def shape_of(mesh):
    handler = MeshHandler(mesh); handler.process()
    pack = lambda kind, values: base64.b64encode(struct.pack(f'<{len(values)}{kind}', *values)).decode()
    count = len(handler.m_Vertices)
    if not count or count > 4000: return None
    colours = handler.m_Colors
    # Whole bytes in most meshes, shares of one in the others.
    unit = 1 if colours and max(v for p in colours for v in p[:4]) > 1 else 255
    return {'position': pack('f', [v for p in handler.m_Vertices for v in p[:3]]), 'uv': pack('f', [v for p in (handler.m_UV0 or [(0, 0)] * count) for v in p[:2]]),
                   'index': pack('H', [i for part in handler.get_triangles() for f in part for i in f]), **({'color': pack('B', [min(255, max(0, round(v * unit))) for p in colours for v in p[:4]])} if colours else {})}
def mesh_of(mesh, meshes): return named('mesh', mesh, meshes, shape_of)
def square(): return [(-.5, -.5, 0), (.5, -.5, 0), (-.5, .5, 0), (.5, .5, 0)], [(0, 0), (1, 0), (0, 1), (1, 1)], [0, 3, 1, 3, 0, 2]
def plane(cells=10):
    row = cells + 1; at = [(i * row + k) for i in range(cells) for k in range(cells)]
    return [(5 - k, 0, 5 - i) for i in range(row) for k in range(row)], [(k / cells, i / cells) for i in range(row) for k in range(row)], [v for a in at for v in (a, a + row, a + 1, a + 1, a + row, a + row + 1)]
def cube():
    # Six squares, each with the way its picture goes: to the right, up, and out of the cube.
    sides = [((-1, 0, 0), (0, 1, 0), (0, 0, 1)), ((-1, 0, 0), (0, 0, -1), (0, 1, 0)), ((-1, 0, 0), (0, -1, 0), (0, 0, -1)), ((-1, 0, 0), (0, 0, 1), (0, -1, 0)), ((0, 0, -1), (0, 1, 0), (-1, 0, 0)), ((0, 0, 1), (0, 1, 0), (1, 0, 0))]
    corners = [(-.5, -.5), (.5, -.5), (-.5, .5), (.5, .5)]
    return [tuple(u * r[i] + v * t[i] + n[i] / 2 for i in range(3)) for r, t, n in sides for u, v in corners], [(u + .5, v + .5) for _ in sides for u, v in corners], [k * 4 + v for k in range(6) for v in (0, 1, 2, 2, 1, 3)]
def ball(): return capsule(20, 6, 0)
def capsule(around=12, rings=4, apart=.5):
    # Two halves of a ball, half a unit wide and moved half a unit up and down.
    turns = [(math.pi * (i / (2 * rings) - .5), apart) for i in range(rings, 2 * rings + 1)]; turns = [(-a, -h) for a, h in turns[::-1]] + turns
    places = [(math.cos(a) * math.cos(t) / 2, math.sin(a) / 2 + h, math.cos(a) * math.sin(t) / 2) for a, h in turns for t in (math.tau * k / around for k in range(around + 1))]
    row = around + 1; at = [(i * row + k, i * row + k + 1, i * row + k + row, i * row + k + row + 1) for i in range(len(turns) - 1) for k in range(around)]
    return places, [(k / around, (y + .5 + apart) / (1 + 2 * apart)) for (x, y, z), k in zip(places, list(range(row)) * len(turns))], [v for a, b, c, d in at for v in (a, c, b, b, c, d)]
# The engine's own shapes, which are in none of the game's files, by their fixed numbers.
BUILT_IN = {10210: ('unity_quad', square), 10209: ('unity_plane', plane), 10208: ('unity_capsule', capsule), 10207: ('unity_sphere', ball), 10202: ('unity_cube', cube)}
def mesh_at(pointer, meshes):
    """The mesh a part refers to, or None (and a line at the end) where it is not here."""
    try: return mesh_of(pointer.read(), meshes)
    except FileNotFoundError as error:
        if 'unity default resources' not in str(error) or pointer.path_id not in BUILT_IN: LOST.add(f'mesh {pointer.path_id}: {error}'[:90]); return None
    name, make = BUILT_IN[pointer.path_id]
    if name not in meshes:
        places, uv, index = make(); pack = lambda kind, values: base64.b64encode(struct.pack(f'<{len(values)}{kind}', *values)).decode()
        meshes[name] = (pointer.path_id, {'position': pack('f', [v for p in places for v in p]), 'uv': pack('f', [v for p in uv for v in p]), 'index': pack('H', index)})
    return name

def particle_of(ps, renderer, r, textures, meshes):
    t = ps; initial = t['InitialModule']; on = lambda name: t[name] if t[name].get('enabled') else None
    material = material_of(renderer, textures)
    if not material: return None
    mode = r['m_RenderMode']
    result = {'length': r3(t['lengthInSec']), 'loop': int(t['looping']), 'delay': curve(t['startDelay']), 'speed': r3(t['simulationSpeed']), 'world': int(t['moveWithTransform'] == 1), 'prewarm': int(t['prewarm']),
              'life': curve(initial['startLifetime']), 'velocity': curve(initial['startSpeed']), 'color': gradient(initial['startColor']), 'max': initial['maxNumParticles'],
              'size': [curve(initial['startSize'])] + ([curve(initial['startSizeY']), curve(initial['startSizeZ'])] if initial['size3D'] else []),
              'turn': [curve(initial['startRotationX']), curve(initial['startRotationY']), curve(initial['startRotation'])] if initial['rotation3D'] else [0, 0, curve(initial['startRotation'])],
              'gravity': curve(initial['gravityModifier']), 'material': material, 'mode': {0: 'view', 1: 'stretch', 2: 'flat', 3: 'upright', 4: 'mesh', 5: 'none'}[mode], 'align': r['m_RenderAlignment']}
    if material.get('keyed') and (data := data_of(t, r)): result['data'] = data
    if initial.get('randomizeRotationDirection'): result['flip'] = r3(initial['randomizeRotationDirection'])
    if (e := on('EmissionModule')):
        result['rate'] = curve(e['rateOverTime']); result['perTile'] = curve(e['rateOverDistance'])
        result['bursts'] = [{'at': r3(b['time']), 'count': curve(b['countCurve']), 'cycles': b['cycleCount'], 'every': r3(b['repeatInterval']), 'chance': r3(b.get('probability', 1))} for b in e['m_Bursts']]
    if (s := on('ShapeModule')):
        v = lambda k: [r3(s[k][a]) for a in 'xyz']
        result['shape'] = {'type': s['type'], 'radius': r3(s['radius']['value']), 'thick': r3(s['radiusThickness']), 'angle': r3(s['angle']), 'arc': r3(s['arc']['value']), 'length': r3(s['length']), 'position': v('m_Position'),
                           'turn': v('m_Rotation'), 'scale': v('m_Scale'), 'random': r3(s['randomDirectionAmount']), 'sphere': r3(s['sphericalDirectionAmount'])}
    if (m := on('SizeModule')): result['sizeOver'] = [curve(m['curve'])] + ([curve(m['y']), curve(m['z'])] if m['separateAxes'] else [])
    if (m := on('ColorModule')): result['colorOver'] = gradient(m['gradient'])
    if (m := on('RotationModule')): result['spin'] = [curve(m['x']), curve(m['y']), curve(m['curve'])] if m['separateAxes'] else [0, 0, curve(m['curve'])]
    if (m := on('VelocityModule')): result['drift'] = {'v': [curve(m[a]) for a in 'xyz'], 'world': int(m['inWorldSpace'])}
    if (m := on('ForceModule')): result['force'] = {'v': [curve(m[a]) for a in 'xyz'], 'world': int(m['inWorldSpace'])}
    if (m := on('ClampVelocityModule')) and not m['separateAxis']: result['limit'] = {'speed': curve(m['magnitude']), 'dampen': r3(m['dampen']), 'drag': curve(m['drag'])}
    if (m := on('NoiseModule')): result['noise'] = {'strength': curve(m['strength']), 'frequency': r3(m['frequency'])}
    if (m := on('UVModule')) and m['mode'] == 0:
        result['sheet'] = {'x': m['tilesX'], 'y': m['tilesY'], 'row': m['rowIndex'] if m['animationType'] == 1 else None, 'anyRow': int(m['animationType'] == 1 and m['rowMode'] == 1), 'frame': curve(m['frameOverTime']), 'start': curve(m['startFrame']), 'cycles': r3(m['cycles'])}
    if (m := on('TrailModule')) and m['mode'] == 0:
        trail = material_of(renderer, textures, 1) or material
        result['trail'] = {'ratio': r3(m['ratio']), 'time': curve(m['lifetime']), 'width': curve(m['widthOverTrail']), 'color': gradient(m['colorOverTrail']), 'inherit': int(m['inheritParticleColor']), 'bySize': int(m['sizeAffectsWidth']), 'material': trail}
    elif mode == 5: return None
    if mode == 1: result['stretch'] = [r3(r['m_LengthScale']), r3(r['m_VelocityScale'])]
    if mode == 4:
        if not renderer.m_Mesh or not renderer.m_Mesh.path_id: return None
        result['mesh'] = mesh_at(renderer.m_Mesh, meshes)
        if not result['mesh']: return None
    pivot = [r3(r['m_Pivot'][a]) for a in 'xyz']
    if any(pivot): result['pivot'] = pivot
    return result

class Clip:
    """The one clip of an animator, by the object it changes: value(curve, t)."""
    def __init__(self, animator):
        controller = animator.m_Controller.read(); tree = controller.m_AnimationClips[0].deref().read_typetree(); muscle = tree['m_MuscleClip']; inner = lambda v: v.get('data', v)
        clip = inner(muscle['m_Clip']); self.length = muscle['m_StopTime'] - muscle['m_StartTime']; self.loop = int(muscle['m_LoopTime']); self.first = muscle['m_StartTime']
        stream, dense = clip['m_StreamedClip'], clip['m_DenseClip']; words = struct.pack(f"<{len(stream['data'])}I", *stream['data']); self.keys = [[] for _ in range(stream['curveCount'])]; at = 0
        while at + 8 <= len(words):
            time, count = struct.unpack_from('<fi', words, at); at += 8
            for _ in range(count):
                index, *shape = struct.unpack_from('<i4f', words, at); at += 20
                if index < len(self.keys): self.keys[index].append((time, shape))
        self.dense, self.constant = dense, clip['m_ConstantClip']['data'] if 'm_ConstantClip' in clip else []
        self.at, k = {}, 0
        for b in tree['m_ClipBindingConstant']['genericBindings']:
            size = {1: 3, 2: 4, 3: 3, 4: 3}[b['attribute']] if b['typeID'] == 4 else 1
            what = {1: 'place', 2: 'turn', 3: 'size', 4: 'angles'}[b['attribute']] if b['typeID'] == 4 else 'active' if b['typeID'] == 1 else 'paint' if b['customType'] == 22 else None
            if what: self.at.setdefault(b['path'], {}).setdefault(what, []).append((b['attribute'], range(k, k + size)))
            k += size
    def value(self, k, t):
        t += self.first
        if k < len(self.keys):
            time, shape = next((key for key in reversed(self.keys[k]) if key[0] <= t + 1e-5), self.keys[k][0] if self.keys[k] else (0, (0, 0, 0, 0))); d = t - time
            return shape[3] if not math.isfinite(d) or d > 1e6 else ((shape[0] * d + shape[1]) * d + shape[2]) * d + shape[3]
        k -= len(self.keys); d = self.dense
        if k < d['m_CurveCount']: return d['m_SampleArray'][min(d['m_FrameCount'] - 1, max(0, round((t - d['m_BeginTime']) * d['m_SampleRate']))) * d['m_CurveCount'] + k]
        k -= d['m_CurveCount']; return self.constant[k] if k < len(self.constant) else 0
class Spot:
    """A vector of a clip, in the shape trs() reads."""
    def __init__(self, *v): self.x, self.y, self.z, self.w = [*v, 0][:4]
def turn_of(x, y, z):
    (sx, cx), (sy, cy), (sz, cz) = [(math.sin(math.radians(v) / 2), math.cos(math.radians(v) / 2)) for v in (x, y, z)]
    return Spot(sx * cy * cz + cx * sy * sz, cx * sy * cz - sx * cy * sz, cx * cy * sz - sx * sy * cz, cx * cy * cz + sx * sy * sz)
def animations(go, found, path=''):
    """What each object below an animator does over time: { its id: (clip, its curves) }."""
    for c in go.m_Component:
        c = component(c).deref()
        if c.type.name != 'Animator': continue
        try:
            animator = c.read()
            if not animator.m_Enabled or not animator.m_Controller.path_id: continue
            clip = Clip(animator)
        except (FileNotFoundError, IndexError, AttributeError, KeyError) as error: LOST.add(f'clip: {error!r}'[:90]); continue
        stack = [(go, '')]
        while stack:
            child, here = stack.pop(); curves = clip.at.get(zlib.crc32(here.encode()) if here else 0)
            if curves: found[child.object_reader.path_id] = (clip, curves)
            stack += [(g, f'{here}/{g.m_Name}' if here else g.m_Name) for g in children(child)]
    for g in children(go): animations(g, found)
    return found
FRAMES = 1 / 30
def painted(clip, curves, renderer, textures, node):
    """A part's material over the clip: what changes goes to `paint`, what the clip only sets goes to the material."""
    def moment(t):
        over = {}
        for attribute, span in curves:
            value = clip.value(span[0], t); attribute &= 0xffffffff; prop = over.setdefault(attribute & 0xfffffff, {})
            prop['one'] = value; prop[attribute >> 28 & 3] = value
        return material_of(renderer, textures, 0, over)
    fields = {'tint': ('tint',), 'mapSt': ('mapSt',), 'ramSt': ('ramSt',), 'cutSt': ('cut', 'st'), 'waveSt': ('wave', 'st'), 'amount': ('cut', 'amount'), 'edge': ('cut', 'edge'), 'amount2': ('cut2', 'amount'), 'by': ('wave', 'by')}
    count = max(1, min(150, math.ceil(clip.length / FRAMES))); times = [clip.length * i / count for i in range(count + 1)]; states = [moment(t) for t in times]
    if not all(states): return None
    paint = {}
    for name, where in fields.items():
        if where[0] not in states[0] or len(where) > 1 and where[1] not in states[0][where[0]]: continue
        values = [state[where[0]] if len(where) == 1 else state[where[0]][where[1]] for state in states]; values = [v if isinstance(v, list) else [v] for v in values]
        if any(v != values[0] for v in values): paint[name] = simplify([[t, *v] for t, v in zip(times, values)], max(.004, .01 * max(abs(x) for v in values for x in v)))
    return states[0], paint
def scroll(parts, material):
    """Adds what the scripts of an object do to its pictures: how far each moves in a second."""
    for c in parts:
        if c.type.name != 'MonoBehaviour': continue
        t = c.read_typetree()
        if 'xspeed' not in t or not t['m_Enabled']: continue
        moves = [('_MainTex', t['xspeed'], t['yspeed']), *([(t['secondMapName'], t['secondXSpeed'], t['secondYSpeed'])] if t['useSecondMap'] else []),
                 *((m['mapName'], m['XSpeed'], m['YSpeed']) for m in t.get('extraMapSettings') or [] if m['enabled'])]
        for key, x, y in moves:
            into = material if key == '_MainTex' else material.get('cut') if key.startswith('_Dissolve') else material.get('wave') if key.startswith('_Distur') else None
            if into and (x or y): into['flow'] = [r3(a + b) for a, b in zip(into.get('flow', [0, 0]), (x, y))]
def export_effect(root, textures):
    nodes, meshes, life, skipped, about = [], {}, .5, [], {}; clips = animations(root, {}); span = 0
    # `chain` is every transform down to here with its clip, to follow a part through its parents' motion; `shows` the ones that switch it.
    def walk(go, parent, top, chain=(), shows=()):
        nonlocal life, span
        clip, curves = clips.get(go.object_reader.path_id, (None, {}))
        if 'active' in curves: shows = (*shows, (clip, curves['active'][0][1][0]))
        # The client switches an effect on as it plays it: some prefabs are stored switched off.
        elif not go.m_IsActive and not top: return
        parts = {}
        for c in go.m_Component:
            c = component(c).deref(); parts.setdefault(c.type.name, c)
        if top:
            for c in go.m_Component:
                c = component(c).deref(); t = c.read_typetree() if c.type.name == 'MonoBehaviour' else {}
                if '_spawnLocation' in t:
                    life = t['_delayToFinish']
                    if t['_spawnLocation']: about['at'] = t['_spawnLocation']
                    if t['_isLoop']: about['loop'] = 1
                    if t['_rotateType']: about['turns'] = t['_rotateType']
                    if t['_delayToPlay'] > 0: about['wait'] = r3(t['_delayToPlay'])
                # One that depends on the clip its owner plays, and one that a buff's number sizes: at nought it is gone at once.
                for key, slot in (('_validAnimation', 'only'), ('_invalidAnimation', 'never')):
                    if t.get(key): about[slot] = [*about.get(slot, []), *(n for n in t[key] if n and n not in about.get(slot, []))]
                if t.get('_blackboardKey') and '_minScale' in t: about['cut'] = 1
        t = parts['Transform'].read()
        if not top: chain = (*chain, (t, clip, curves) if {'place', 'turn', 'size', 'angles'} & set(curves) else (t, None, None))
        local = IDENTITY if top else trs(t.m_LocalPosition, t.m_LocalRotation, t.m_LocalScale)
        matrix = mul(parent, local)
        node = None
        if 'ParticleSystem' in parts:
            ps = parts['ParticleSystem'].read_typetree(); sub = ps['SubModule']
            if sub['enabled']:
                for s in sub['subEmitters']: skipped.append(s['emitter']['m_PathID'])
            r = parts['ParticleSystemRenderer'].read_typetree()
            if r['m_Enabled'] and parts['ParticleSystem'].path_id not in skipped and (ps['EmissionModule']['enabled']):
                spec = particle_of(ps, parts['ParticleSystemRenderer'].read(), r, textures, meshes)
                if spec:
                    scale = [abs(getattr(t.m_LocalScale, a)) for a in 'xyz'] if ps['scalingMode'] == 1 else [sum(matrix[i][k] ** 2 for i in range(3)) ** .5 for k in range(3)] if ps['scalingMode'] == 0 else [1, 1, 1]
                    if scale != [1, 1, 1]: spec['scale'] = [r3(v) for v in scale]
                    node = {'particles': spec, 'order': r['m_SortingOrder']}
        elif 'TrailRenderer' in parts:
            r = parts['TrailRenderer'].read_typetree(); material = material_of(parts['TrailRenderer'].read(), textures); p = r['m_Parameters']
            if r['m_Enabled'] and material:
                width = curve_points(p['widthCurve'], p['widthMultiplier'])
                node = {'trail': {'time': r3(r['m_Time']), 'width': {'c': width}, 'color': gradient_points(p['colorGradient']), 'tile': int(p['textureMode'] == 1), 'material': material}, 'order': r['m_SortingOrder']}
        elif 'LineRenderer' in parts:
            # A beam: the client puts its two ends on whoever sends it and whom it is aimed at. One in its own space stands as it is.
            r = parts['LineRenderer'].read_typetree(); material = material_of(parts['LineRenderer'].read(), textures); p = r['m_Parameters']
            if r['m_Enabled'] and material and len(r['m_Positions']) > 1:
                node = {'line': {'width': {'c': curve_points(p['widthCurve'], p['widthMultiplier'])}, 'color': gradient_points(p['colorGradient']), 'tile': int(p['textureMode'] == 1), 'material': material,
                                 **({} if r['m_UseWorldSpace'] else {'points': [[r3(q[a]) for a in 'xyz'] for q in r['m_Positions']]})}, 'order': r['m_SortingOrder']}
        elif 'MeshRenderer' in parts and 'MeshFilter' in parts:
            r = parts['MeshRenderer'].read(); f = parts['MeshFilter'].read(); material = material_of(r, textures)
            if r.m_Enabled and material and f.m_Mesh.path_id:
                mesh = mesh_at(f.m_Mesh, meshes)
                if mesh: node = {'solid': {'mesh': mesh, 'material': material}, 'order': r.m_SortingOrder}
        if node:
            scroll([component(c).deref() for c in go.m_Component], next(v for k, v in node.items() if k != 'order')['material'])
            kind = next(k for k in node if k != 'order'); moving = next((c for _, c, _ in chain if c), None)
            if 'paint' in curves and (found := painted(clip, curves['paint'], parts['ParticleSystemRenderer' if kind == 'particles' else 'TrailRenderer' if kind == 'trail' else 'LineRenderer' if kind == 'line' else 'MeshRenderer'].read(), textures, node)):
                node[kind]['material'], paint = found; span = max(span, clip.length)
                if paint: node['paint'] = paint; node['clip'] = [r3(clip.length), clip.loop]
            if moving:
                count = max(1, min(150, math.ceil(moving.length / FRAMES))); steps = []
                for i in range(count + 1):
                    now = moving.length * i / count; m = IDENTITY
                    for form, c, set_by in chain:
                        read = lambda what, usual: Spot(*(c.value(k, min(now, c.length)) for k in set_by[what][0][1])) if c and what in set_by else usual
                        turn = read('turn', None) or form.m_LocalRotation
                        if c and 'angles' in set_by: v = read('angles', None); turn = turn_of(v.x, v.y, v.z)
                        m = mul(m, trs(read('place', form.m_LocalPosition), turn, read('size', form.m_LocalScale)))
                    steps.append([now, *(m[r][k] for r in range(3) for k in range(4))])
                span = max(span, moving.length)
                if any(abs(a - b) > 1e-3 for step in steps for a, b in zip(step[1:], steps[0][1:])): node['move'] = simplify(steps, .008); node['turns'] = [r3(moving.length), moving.loop]
                matrix_now = steps[0][1:]
            else: matrix_now = [v for row in matrix[:3] for v in row]
            if shows:
                longest = max(c.length for c, _ in shows); count = max(1, min(150, math.ceil(longest / FRAMES))); seen = []
                for i in range(count + 1):
                    now = longest * i / count; on = all(c.value(k, min(now, c.length)) > .5 for c, k in shows)
                    if not seen or seen[-1][1] != int(on): seen.append([r3(now), int(on)])
                if all(not on for _, on in seen): node = None
                elif seen != [[0, 1]]: node['shown'] = seen; node['shows'] = [r3(longest), shows[-1][0].loop]; span = max(span, longest)
        if node:
            nodes.append({'matrix': [round(v, 4) for v in matrix_now], **node})
        for child in t.m_Children: walk(child.read().m_GameObject.read(), matrix, False, chain, shows)
    walk(root, IDENTITY, True)
    nodes.sort(key=lambda n: n['order'])
    used = {n[k]['mesh'] for n in nodes for k in ('particles', 'solid') if k in n and 'mesh' in n[k]}
    return {'schemaVersion': 1, 'life': r3(life), **({'span': r3(span)} if span else {}), **about, 'nodes': nodes, 'meshes': {k: v for k, (_, v) in meshes.items() if k in used}}

def dependencies(index):
    """What each bundle needs, from the client's own index: a FlatBuffer behind a 128-byte signature."""
    d = index.read_bytes(); u = lambda o: struct.unpack_from('<I', d, o)[0]
    def fields(p):
        at = p - struct.unpack_from('<i', d, p)[0]; return [struct.unpack_from('<H', d, at + 4 + 2 * k)[0] for k in range((struct.unpack_from('<H', d, at)[0] - 4) // 2)]
    top = 128 + u(128) + 4; top += u(top); names, needs = [], []
    for k in range(u(top)):
        p = top + 4 + 4 * k; p += u(p); f = fields(p); s = p + f[0]; s += u(s); names.append(d[s + 4:s + 4 + u(s)].decode()); needs.append([])
        if len(f) > 3 and f[3]: q = p + f[3]; q += u(q); needs[-1] = [u(q + 4 + 4 * i) for i in range(u(q))]
    return {name: [names[i] for i in ids] for name, ids in zip(names, needs)}
def with_dependencies(paths, needs, bundles):
    found, stack = set(), [p.relative_to(bundles).as_posix() for p in paths]
    while stack:
        name = stack.pop()
        if name in found: continue
        found.add(name); stack += needs.get(name, [])
    # Nameless ones are listed as .bin and unzip to .ab.
    return [p for name in sorted(found) for p in [bundles / name if (bundles / name).exists() else bundles / (name[:-4] + '.ab')] if p.exists()]
def unit_shots(path):
    """[unit, key, is-a-skill] for everything in a unit bundle that fires a projectile."""
    found = []
    env = UnityPy.load(path)
    for key, asset in env.container.items():
        unit = key.split('/')[-1]
        if not re.fullmatch(r'(char|enemy|trap|token)_[a-z0-9_]+\.prefab', unit) or asset.type.name != 'GameObject': continue
        stack = [(asset.read(), '')]
        while stack:
            go, trail = stack.pop(); here = f'{trail}/{go.m_Name}'
            for c in go.m_Component:
                c = component(c).deref()
                if c.type.name == 'MonoBehaviour':
                    t = c.read_typetree()
                    if t.get('_projectileKey') not in EMPTY: found.append([unit[:-7], t['_projectileKey'], bool(re.search(r'skill|(^|/)s\d', f"{here.split('/', 2)[-1]}/{t.get('_animKey') or ''}", re.I)), bool(re.search(r'/(Attack|Combat|Heal)(/|$)', here)) and not re.search(r'/S\d', here)])
                elif c.type.name == 'Transform':
                    stack += [(x.read().m_GameObject.read(), here) for x in c.read().m_Children]
    return found
def children(go): return [x.read().m_GameObject.read() for c in go.m_Component for c in [component(c).deref()] if c.type.name == 'Transform' for x in c.read().m_Children]
def behaviours(go):
    """Every (place in the prefab, its behaviours) below a prefab's root."""
    stack = [(go, '')]
    while stack:
        go, here = stack.pop(); found = []
        for c in go.m_Component:
            c = component(c).deref()
            if c.type.name == 'MonoBehaviour': found.append(c.read_typetree())
            elif c.type.name == 'Transform': stack += [(g, f'{here}/{g.m_Name}') for x in c.read().m_Children for g in [x.read().m_GameObject.read()]]
        yield here, found
def unit_acts(path):
    """[unit, mode, near, acts]: the strikes of a unit bundle. A mode is (its number, its name) or an enemy's 'attack' or 'skill'; `near` is a strike at whom it blocks."""
    rows = []
    for key, asset in UnityPy.load(path).container.items():
        unit = key.split('/')[-1]
        if not re.fullmatch(r'(char|enemy|trap|token)_[a-z0-9_]+\.prefab', unit) or asset.type.name != 'GameObject': continue
        modes = [g.m_Name for x in children(asset.read()) if x.m_Name == 'Modes' for g in children(x)]
        for here, found in behaviours(asset.read()):
            for t in found:
                acts = ability_acts(t)
                if not acts: continue
                mode = re.match(r'/Modes/([^/]+)', here)
                # What an enemy shows as it rises again is in its kit, as is its usual attack where one is named so.
                if unit.startswith('enemy') and re.search('reborn', here, re.I): continue
                if unit.startswith('enemy'): slot = 'skill' if re.search(r'skill', f"{here}/{t.get('_animKey') or ''}", re.I) else 'attack'
                elif mode: slot = (modes.index(mode[1]), mode[1])
                elif re.search(r'/(Attack|Combat)', here): slot = (0, 'Default')
                else: continue
                rows.append([unit[:-7], slot, '/Combat' in here, acts])
    return rows
def names_in(*lists): return [n.lower() for values in lists for n in values or [] if n not in EMPTY]
def bone_point(kind):
    """The mount point (see `unit_mounts`) an ability names: 2 is the muzzle, 5 and up the special points."""
    return 3 if kind == 2 else 3 + kind + (kind > 8) + (kind > 12) if kind and kind >= 5 else None
def unit_drones(path):
    """[unit, mode, drone]: the drones a unit sends out, in the client's order. `idle` (or `back`, seen from behind) hovers beside
    its owner, `show` and `hide` play as it returns and leaves; `key` is the projectile that stands for it at its target."""
    rows = []
    for key, asset in UnityPy.load(path).container.items():
        unit = key.split('/')[-1]
        if not re.fullmatch(r'char_[a-z0-9_]+\.prefab', unit) or asset.type.name != 'GameObject': continue
        for here, found in behaviours(asset.read()):
            mode = re.match(r'/Modes/([^/]+)', here); number = mode and re.match(r'S(\d)', mode[1]); slot = f's{number[1]}' if number else 'attack'
            keys = [k for t in found for k in [t.get('_projectileKey'), *(t.get('_funnelProjectileKeys') or [])] if k not in EMPTY and 'funnel' in k]
            body = next((t for t in found if '_idleEffect' in t), {})
            parts = {'idle': names_in(body.get('_idleEffect')), 'back': names_in(body.get('_useIdleBackEffect') and body.get('_idleBackEffect')), 'show': names_in(body.get('_appearEffect')),
                     'hide': names_in(body.get('_disappearEffect')), 'over': names_in(body.get('_useOverloadEffect') and body.get('_overloadIdleEffect'))}
            at = next((bone_point(t['_mountPointType']) for t in found if t.get('_mountPointType')), None)
            for k in keys: rows.append([unit[:-7], slot, {'key': k, 'at': at, **{a: b[0] for a, b in parts.items() if b}}])
    return rows
def unit_wears(path):
    """
    [unit, slot, effect, by default, mount point]: what a unit shows all the time. Only buffs that do nothing but show it, held by a part of the prefab
    that says so by its name: what a talent or a skill switches on and off is left out. The slot is `all`, `attack` or `s1`
    to `s3` for an operator's modes, `by default` where a skill has no mode of its own. An enemy that changes its form shows only what does not depend on the form.
    """
    rows = []
    for key, asset in UnityPy.load(path).container.items():
        unit = key.split('/')[-1]
        if not re.fullmatch(r'(char|enemy)_[a-z0-9_]+\.prefab', unit) or asset.type.name != 'GameObject': continue
        places = list(behaviours(asset.read())); modes = {m[1] for here, _ in places if (m := re.match(r'/Modes?/([^/]+)', here))}
        for here, found in places:
            parts = here.split('/')[1:]; mode = re.match(r'/Modes?/([^/]+)', here); number = mode and re.fullmatch(r'S(\d)(?:_FlyLoop)?', mode[1])
            if not parts or any(re.fullmatch(r'(talents?|skills?)', x, re.I) for x in parts): continue
            if not re.search(r'(effect|effects|effectbuff|effectsbuff|fx|vfx|idle|passs?ive|passives|commonability|ability\d*)$', parts[-1], re.I) or re.search(r'born|shield|remain|npc|movefx', parts[-1], re.I): continue
            slots = ['all'] if not mode else [f's{number[1]}'] if number and unit.startswith('char') else [] if mode[1] != 'Default' else ['all'] if len(modes) == 1 else ['attack', *(f's{n}' for n in (1, 2, 3) if not any(re.match(f'S{n}', m) for m in modes))] if unit.startswith('char') else []
            for t in found:
                if '_selectTargetSource' in t or '_maxTarget' in t or (t.get('_checker') or {}).get('m_PathID', 1 if t.get('_checker') else 0): continue
                rows += [[unit[:-7], slot, b['overrideEffectKey'].lower(), not number and slot not in ('all', 'attack'), (kind := t.get('_mountPointType') or 0) >= 5 and bone_point(kind)] for b in t.get('_buffs') or [] for slot in slots
                         if isinstance(b, dict) and b.get('overrideEffectKey') not in (*EMPTY, None) and b.get('lifeTimeType') == 2
                         and b.get('templateKey') in ('empty', '', None) and not b.get('blackboard') and not any((b.get('attributes') or {}).values())]
    return rows
def unit_mounts(path):
    """
    [unit, mounts]: the bone that each mount point of a body follows, by the number an effect names it with (its `at`): 3 is
    the muzzle, 8 to 11, 13 to 16 and 18 on the special points (12 is the camera, 17 the ground). A pair is the front and the back body. `size` is a
    skeleton unit's length in tiles where it is not the usual .0027, `still` lists the points that do not turn with their bone.
    """
    bones, bodies = {}, []
    for o in UnityPy.load(path).objects:
        if o.type.name != 'MonoBehaviour': continue
        try: t = o.read_typetree()
        except Exception: continue
        if t.get('boneName') and 'skeletonRenderer' in t:
            place = next(c for c in (component(c).deref() for c in o.read().m_GameObject.read().m_Component) if c.type.name == 'Transform'); bones[place.path_id] = (t['boneName'], place, t.get('followBoneRotation', 1))
        elif isinstance(t.get('_front'), dict) or '_specialPoint0' in t: bodies.append((o, t))
    rows = []
    for o, t in bodies:
        sides = [t['_front'], t['_back']] if isinstance(t.get('_front'), dict) else [{k.lstrip('_').replace('muzzleT', 'muzzlaT'): v for k, v in t.items()}]; mounts, size = {}, None
        for number, slot in [(3, 'muzzlaTransform'), *((8 + i + (i > 3) + (i > 7), f'specialPoint{i}') for i in range(13))]:
            found = [bones.get((side.get(slot) or {}).get('m_PathID')) for side in sides]
            if not any(found): continue
            names = [f and f[0] for f in found]; mounts[str(number)] = names[0] if len(set(names)) == 1 else names
            if not all(f[2] for f in found if f): mounts.setdefault('still', []).append(number)
            up, size = next(f for f in found if f)[1].read(), .01
            while up.m_Father.m_PathID: up = up.m_Father.read(); size *= up.m_LocalScale.y
        top = next(c for c in (component(c).deref() for c in o.read().m_GameObject.read().m_Component) if c.type.name == 'Transform').read()
        while top.m_Father.m_PathID: top = top.m_Father.read()
        name = top.m_GameObject.read().m_Name; unit = name if re.match(r'(enemy|token|trap)_', name) else Path(path).stem
        if mounts: rows.append([unit, {**mounts, **({'size': round(size, 5)} if abs(size - .0027) > 1e-5 else {})}])
    return rows
def drone_shot(t):
    """What the projectile of a drone plays: `roam` while it flies, `hit` at each strike (one after the other), `over` in place of those in overload."""
    groups = lambda slot: names_in(*(g['effectsWhenHit'] for g in t.get(slot) or []))
    return {k: v for k, v in (('roam', names_in([t.get('_mainEffect')])), ('hit', groups('_effectGroups') or names_in(t.get('_effectsWhenHit'))), ('overHit', groups('_overloadGroups')), ('start', names_in(t.get('_effectsToTargetWhenStart')))) if v}
def skill_acts(path):
    """[skill, the mode it puts its operator in, acts] of each skill: `cast` as it starts, `hit` on whom it strikes, `buff` for as long as it lasts."""
    rows = []
    for key, asset in UnityPy.load(path).container.items():
        name = re.fullmatch(r'((?:skchr|skcom|sktok)_[a-z0-9_]+)\.prefab', key.split('/')[-1])
        if not name or asset.type.name != 'GameObject': continue
        for here, found in behaviours(asset.read()):
            # What lies below the root is a part with a trigger of its own.
            if here: continue
            modes = [int(x['value']) for t in found for b in t.get('_buffs') or [] if isinstance(b, dict) for x in b.get('blackboard') or [] if x['key'] == 'mode' and not x['valueStr']]
            if modes: rows.append([name[1], modes[0], {}])
            for t in found:
                acts = ability_acts(t)
                # An ability that chooses targets gives its buffs to them, any other one to its owner.
                buff = [] if '_selectTargetSource' in t or '_maxTarget' in t else [b['overrideEffectKey'].lower() for b in t.get('_buffs') or [] if isinstance(b, dict) and b.get('overrideEffectKey') not in (*EMPTY, None)]
                if buff: acts['buff'] = list(dict.fromkeys(buff))
                if acts: rows.append([name[1], None, acts])
    return rows
def export_group(job):
    paths, wanted, out = job; env = UnityPy.load(*paths); done, textures, failed, hidden, marks = {}, {}, {}, {}, {}
    for key, asset in env.container.items():
        name = key.split('/')[-1]
        if not name.endswith('.prefab') or name[:-7].lower() not in wanted or 'battle/prefabs/effects/' not in key: continue
        own = {}
        try: effect = export_effect(asset.read(), own)
        except Exception as error: failed[name[:-7]] = repr(error)[:160]; continue
        if not effect['nodes']: failed[name[:-7]] = 'nothing to draw'; continue
        effect['textures'] = {}
        parts = [next(v for k, v in n.items() if k in ('particles', 'solid', 'trail', 'line'))['material'] for n in effect['nodes']]; parts += [n['particles']['trail']['material'] for n in effect['nodes'] if n.get('particles', {}).get('trail')]
        masks = {m[k]['map'] for m in parts for k in ('cut', 'cut2', 'wave') if 'map' in m.get(k, {})} | {m['map'] for m in parts if 'map' in m and m.get('channel')}
        for key, (_, texture) in own.items():
            full = key in masks and hides_colour(texture, hidden); mark = marks.get(texture.object_reader.path_id) or marks.setdefault(texture.object_reader.path_id, hashlib.sha256(bytes(texture.get_image_data())).hexdigest()[:6])
            file = 'tx_' + re.sub(r'[^a-z0-9]+', '_', texture.m_Name.lower()).strip('_') + f"_{mark}{'_full' if full else ''}.webp"
            if file not in textures.values():
                # Units share most pictures: whichever worker meets one first writes it.
                if not (Path(out) / file).exists():
                    image = texture.image.convert('RGBA'); part = Path(out) / f'{file}.{os.getpid()}'
                    if full: k = min(1, TEXTURE_SIZE / max(image.size)); image = Image.merge('RGBA', [c.resize([max(1, round(v * k)) for v in image.size], Image.LANCZOS) for c in image.split()])
                    else: image.thumbnail((TEXTURE_SIZE, TEXTURE_SIZE))
                    image.save(part, 'WEBP', quality=80, method=2, exact=full); part.replace(Path(out) / file)
                textures[file] = file
            effect['textures'][key] = file; wrap = texture.m_TextureSettings
            # Pictures repeat, except those that stop at their left and right (1) or lower and upper (2) edge.
            stops = (getattr(wrap, 'm_WrapU', getattr(wrap, 'm_WrapMode', 0)) == 1) + 2 * (getattr(wrap, 'm_WrapV', getattr(wrap, 'm_WrapMode', 0)) == 1)
            if stops: effect.setdefault('stops', {})[key] = stops
        done[name[:-7].lower()] = effect
    return done, failed, LOST

def hides_colour(texture, known):
    """Whether a mask's picture keeps values where it is transparent, which saving it as a picture would drop."""
    own = texture.object_reader.path_id
    if own not in known:
        r, _, _, a = texture.image.convert('RGBA').resize((32, 32), Image.NEAREST).split(); r, a = r.tobytes(), a.tobytes()
        known[own] = sum(x for x, y in zip(r, a) if y < 8) > .02 * (sum(r) or 1)
    return known[own]
def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument('--bundles', type=Path, required=True); p.add_argument('--manifest', type=Path, required=True); p.add_argument('--index', type=Path); p.add_argument('--operators'); p.add_argument('--templates')
    p.add_argument('--out', type=Path, required=True); p.add_argument('--only')
    args = p.parse_args()
    if not args.operators and not args.templates: p.error('--templates is needed for the kits of the enemies')
    args.out.mkdir(parents=True, exist_ok=True)
    listing = json.loads(args.manifest.read_text()); known = {r['name']: r['md5'] for r in listing['abInfos']}
    def checked(path):
        name = path.relative_to(args.bundles).as_posix()
        if len(known.get(name, '')) == 32 and hashlib.md5(path.read_bytes()).hexdigest() != known[name]: raise ValueError(f'Bundle checksum mismatch: {name}')
        return str(path)
    own = args.operators.split(',') if args.operators else None; bare = lambda f: re.sub(r'\.[0-9a-f]{6}(?=\.ab$)', '', Path(f).name)[:-3]
    one = lambda pattern: checked(next(q for q in sorted(args.bundles.glob('battle/prefabs/*.ab')) if bare(q) == pattern))
    units = [checked(q) for g in ('charpack/char_*.ab', 'charpack/trap_*.ab', 'charpack/token_*.ab', 'battle/enm_pfb_*.ab', 'pkgrps/btl_pfb_tokens_*.ab') for q in sorted(args.bundles.glob(g)) if '#' not in q.name and (not own or 'tokens' in g or bare(q) in own)]
    with ProcessPoolExecutor(JOBS) as pool: shots = [s for part in pool.map(unit_shots, units, chunksize=8) for s in part] + ([] if own else NAMED)
    with ProcessPoolExecutor(JOBS) as pool:
        skills = pool.submit(skill_acts, one('[uc]skills')); strikes = [s for part in pool.map(unit_acts, units, chunksize=8) for s in part]; skills = skills.result()
        ours_only = [u for u in units if 'charpack/char_' in u]
        sent = [s for part in pool.map(unit_drones, ours_only, chunksize=8) for s in part]; worn = [s for part in pool.map(unit_wears, [u for u in units if 'charpack/char_' in u or '/enm_pfb_' in u], chunksize=8) for s in part]
        bodies = [checked(q) for q in sorted(args.bundles.glob('chararts/char_*.ab')) if '#' not in q.name and (not own or bare(q) in own)]
        mounted = [s for part in pool.map(unit_mounts, [*bodies, *(u for u in units if 'charpack/char_' not in u)], chunksize=4) for s in part]
        kits = {}
        if not own:
            templates = {k: v for file in reversed(args.templates.split(',')) for k, v in json.loads(Path(file).read_text()).items()}
            kits = join_kits([r for part in pool.map(bundle_kits, [u for u in units if '/enm_pfb_' in u]) for r in part], templates)
    if own:
        names = {i.split('_', 2)[2] for i in own}; ours = lambda unit: unit in own or unit.startswith('token_') and unit.split('_')[2] in names
        shots = [s for s in shots if ours(s[0])]; strikes = [s for s in strikes if ours(s[0])]
        sent = [s for s in sent if ours(s[0])]; worn = [s for s in worn if ours(s[0])]; skills = [s for s in skills if (n := re.fullmatch(r'sk(?:chr|tok)_([a-z0-9]+)(?:_.+)?', s[0])) and n[1] in names]
    projectiles = {}; drone_shots = {}
    for key, asset in UnityPy.load(one('[uc]projectiles')).container.items():
        entry = projectiles.setdefault(key.split('/')[-1][:-7], {'fly': None, 'hit': [], 'mark': []})
        for c in asset.read().m_Component:
            c = component(c).deref()
            if c.type.name != 'MonoBehaviour': continue
            t = c.read_typetree()
            if 'funnel' in key: drone_shots.setdefault(key.split('/')[-1][:-7], {}).update(drone_shot(t))
            if t.get('_mainEffect') not in EMPTY: entry['fly'] = t['_mainEffect'].lower()
            named = lambda *slots: [h.lower() for slot in slots for h in t.get(slot) or [] if h not in EMPTY]
            entry['hit'] += [h for h in named('_effectsWhenHit', '_effectsWhenReached', '_effectsWhenStop') if h not in entry['hit']]
            entry['mark'] += named('_effectsToTargetWhenStart')
            # What a shot that lives on shows as it is spent for a while.
            if t.get('_coolDownEffect') not in EMPTY: entry['spent'] = [t['_coolDownEffect'].lower()]
            # Movement types 1 (to a target) and 4 (straight ahead) keep to a line; the others have a curve of their own.
            if t.get('_moveType') in (1, 4): entry['straight'] = 1
    # Many skills name their projectile only in their logic. Its own name says whose it is: projectile_chr_ash_s3.
    units_of = {re.sub(r'^char_\d+_', '', u): u for u in map(bare, units) if u.startswith('char_')}
    listed_keys = {k for _, k, *_ in shots}; usual = {(u, k) for u, k, _, main in shots if main}
    for key in sorted(projectiles):
        found = re.fullmatch(r'projectile_(?:chr_|char_)?([a-z0-9]+)_s\d(?:_.+)?', key)
        if found and key not in listed_keys and not key.endswith(('_logic', '_graphic')) and found[1] in units_of: shots.append([units_of[found[1]], key, True, False])
    used = {k: projectiles[k] for _, k, *_ in shots if k in projectiles and (projectiles[k]['fly'] or projectiles[k]['hit'])}
    table = {}
    for unit, key, skill, _ in shots:
        if key not in used: continue
        entry = table.setdefault(unit, {}); number = re.search(r'_s(?:kill_?)?(\d)(?:_|$)', key)
        slot = f's{number[1]}' if number else 'skill' if skill and unit.startswith('enemy') else 'attack'
        # An attack is what the unit's attack fires, not what a talent does (Ines' sentry). Then the plainest key names the
        # usual shot: `_s2` before `_s2_2`, `projectile_x` before `projectile_x_2`.
        rank = lambda k: (slot == 'attack' and (unit, k) not in usual, k not in listed_keys, len(k), k)
        if slot not in entry or rank(key) < rank(entry[slot]): entry[slot] = key
    for (unit, slot), key in ({} if own else FIXED).items(): table[unit][slot] = key
    wanted = {e for k in {key for entry in table.values() for key in entry.values()} for e in [used[k]['fly'], *used[k]['hit'], *used[k]['mark']] if e}
    acts = {}
    def add(unit, slot, found):
        entry = acts.setdefault(unit, {}).setdefault(slot, {})
        for key, values in found.items(): entry.setdefault(key, []).extend(v for v in values if v not in entry[key])
    # A skill says by number which mode it puts its operator in; a mode no skill asks for tells by its name.
    asked = {}
    for skill, mode, _ in skills:
        if mode is not None and (name := re.fullmatch(r'skchr_([a-z0-9]+)_(\d)', skill)) and name[1] in units_of: asked.setdefault((units_of[name[1]], mode), []).append(f's{name[2]}')
    for unit, mode, near, found in strikes:
        named = isinstance(mode, tuple) and re.match(r'S(\d)(?:-(\d))?(?![\da-z])', mode[1])
        slots = [mode] if isinstance(mode, str) else ['attack'] if mode[0] == 0 or mode[1] == 'Default' else asked.get((unit, mode[0])) or (named and [f's{n}' for n in range(int(named[1]), int(named[2] or named[1]) + 1)]) or []
        for slot in slots: add(unit, slot, {'near' + k.capitalize() if near else k: v for k, v in found.items()})
    for skill, _, found in skills: add('skills', skill, {'start' if k == 'cast' else 'strike' if k == 'hit' else k: v for k, v in found.items()})
    names_of = lambda v: [v] if isinstance(v, str) else names_of(v['n']) if isinstance(v, dict) else v
    for unit, slots in acts.items():
        if kits and 'strikes' in kits['units'].get(unit, {}): slots.pop('attack', None)
    wanted |= {n for unit in acts.values() for entry in unit.values() for values in entry.values() for v in values for n in names_of(v)} | set(EXTRA_OWN if own else EXTRA)
    drones, hovers = {}, {}
    for unit, slot, drone in sent:
        # A drone that attaches itself roams as another projectile until then.
        roam = drone_shots.get(re.sub(r'_attach$', '', drone['key']), {}).get('roam')
        if drone.get('at'): hovers.setdefault(unit, {})[slot] = drone['at']
        drone.pop('at', None); entry = {**drone, **drone_shots.get(drone['key'], {}), **({'roam': roam} if roam else {})}; row = drones.setdefault(unit, {}).setdefault(slot, [])
        if all(entry['key'] != other['key'] for other in row): row.append({k: v[0] if k == 'roam' else v for k, v in entry.items()})
    for rows in drones.values():
        for row in rows.values(): row.sort(key=lambda drone: drone['key'])
    # The drone that still hovers during a skill is in `drones`.
    wears = {}
    for unit, slot, name, usual, at in worn:
        if at and not (usual and unit in drones): hovers.setdefault(unit, {}).setdefault(slot, at)
        if not (usual and unit in drones) and name not in (row := wears.setdefault(unit, {}).setdefault(slot, [])): row.append(name)
    # The bangs of a drone in overload are projectiles that only a buff names.
    drone_names = {n for shot in drone_shots.values() for v in shot.values() for n in v} | {n for rows in drones.values() for row in rows.values() for drone in row for k, v in drone.items() if k != 'key' for n in ([v] if isinstance(v, str) else v)} | {n for rows in wears.values() for row in rows.values() for n in row}
    wanted |= {n for n in drone_names if not own or n.split('_')[0] in names}
    worn_names = {n for row in wears.values() for v in row.values() for n in v}; wanted |= worn_names
    kit_names = kit_effects(kits) if kits else set()
    sent_by_kits = {k for k in (kit_shots(kits) if kits else ()) if k in projectiles and (projectiles[k]['fly'] or projectiles[k]['hit'])}; used |= {k: projectiles[k] for k in sent_by_kits}
    kit_names |= {e for k in sent_by_kits for e in [used[k]['fly'], *used[k]['hit'], *used[k]['mark'], *used[k].get('spent', [])] if e}; wanted |= kit_names
    # Where on its owner a drone hovers whose effect names no mount point.
    mounts = dict(sorted((unit, {**points, **({'hover': hovers[unit]} if unit in hovers else {})}) for unit, points in mounted if unit in acts or unit in wears or unit in drones or unit in table))
    if args.only: wanted &= worn_names if args.only == 'wears' else drone_names if args.only == 'drones' else kit_names if args.only == 'kits' else set(args.only.split(','))
    files = [*sorted((args.bundles / 'battle/prefabs/effects').glob('*.ab')), *sorted(args.bundles.glob('pkgrps/btl_pfb_fx_*.ab'))]; needs = {} if own else dependencies(args.index)
    if own:
        # What a skill's logic plays is named nowhere else: every effect these operators brought along is exported.
        wanted = {k.split('/')[-1][:-7].lower() for f in files if bare(f) in names for k in UnityPy.load(str(f)).container if k.endswith('.prefab')} | wanted; shared = [q for q in sorted(args.bundles.glob('**/*.ab')) if q.relative_to(args.bundles).parts[0] == 'refs' or bare(q) == '[pack]common' or q.name.startswith('[uc]shaders')]
    jobs = [([checked(f) for f in (with_dependencies(files[i::JOBS], needs, args.bundles) if not own else [*files[i::JOBS], *shared])], wanted, str(args.out)) for i in range(JOBS)]
    print(len(table), 'units fire', len(used), 'projectiles with', len(wanted), 'effects', flush=True)
    with ProcessPoolExecutor(JOBS) as pool: parts = list(pool.map(export_group, jobs))
    effects = {k: v for done, _, _ in parts for k, v in done.items()}; failed = {k: v for _, bad, _ in parts for k, v in bad.items()}; lost = set().union(*(l for _, _, l in parts))
    stamp = lambda path: {'path': path.name, 'bytes': path.stat().st_size, 'sha256': hashlib.sha256(path.read_bytes()).hexdigest()}
    images = {}; listed = {}
    for name, effect in sorted(effects.items()):
        for texture, file in effect['textures'].items():
            images[file] = images.get(file) or stamp(args.out / file); stops = effect.get('stops', {}).get(texture)
            effect['textures'][texture] = {**images[file], **({'stops': stops} if stops else {})}
        effect.pop('stops', None)
        path = args.out / (re.sub(r'[^a-z0-9_]+', '_', name) + '.json'); path.write_text(json.dumps(effect, separators=(',', ':'), allow_nan=False) + '\n')
        # Every battle reads the whole list, so an entry is only what it needs: size, start of the checksum, and the file if it is not called as the effect.
        entry = stamp(path); listed[name] = [entry['bytes'], entry['sha256'][:16], *([path.stem] if path.stem != name else [])]
    manifest = {'schemaVersion': 2, 'provider': 'official-cn-android' if own else 'official-global-android', 'version': listing['versionId'], 'units': dict(sorted(table.items())),
                'projectiles': {k: {a: [e for e in b if e in effects] if isinstance(b, list) else b if a != 'fly' or b in effects else None for a, b in used[k].items() if b != []} for k in sorted({k for e in table.values() for k in e.values()} | sent_by_kits)}, 'acts': {}, 'effects': listed}
    for unit, slots in sorted(acts.items()):
        kept = {slot: {k: [v for v in values if all(n in effects for n in names_of(v))] for k, values in entry.items()} for slot, entry in sorted(slots.items())}
        kept = {slot: {k: v for k, v in entry.items() if v} for slot, entry in kept.items()}
        if any(kept.values()): manifest['acts'][unit] = {k: v for k, v in kept.items() if v}
    manifest['skills'] = manifest['acts'].pop('skills', {}); manifest['drones'] = dict(sorted(drones.items())); manifest['wears'] = dict(sorted(wears.items())); manifest['mounts'] = mounts
    if kits: manifest['kits'] = finish_kits(kits, effects, manifest['projectiles'])
    (args.out / ('part.json' if args.only else 'manifest.json')).write_text(json.dumps(manifest, separators=(',', ':')) + '\n')
    print(len(table), 'units,', len(manifest['projectiles']), 'projectiles,', len(listed), 'of', len(wanted), 'effects,', len(images), 'textures,', sum(i['bytes'] for i in images.values()) // 1024, 'KB of pictures,', sum(i[0] for i in listed.values()) // 1024, 'KB of effects')
    if lost: print('  materials or pictures not found:', len(lost), sorted(lost)[:5])
    for name, why in sorted(failed.items())[:40]: print('  not exported:', name, why)

if __name__ == '__main__': main()
