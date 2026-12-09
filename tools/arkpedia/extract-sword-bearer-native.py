#!/usr/bin/env python3
# SPDX-License-Identifier: GPL-3.0-or-later
"""Retain the original content 15-2 (Bearer of the Sword) reads: the Theresis device `trap_228_mptxs`, the Shadows of
the Lord `trap_761_skzthx`, Theresis's skill `sktok_mptxs_1`, the sword-qi projectiles both fire, the buff templates
they name (transitively), and the two devices' character and skill table records.

Every bundle is checked against data/arkpedia-cn-native-source.json; the template and character/skill tables against
their pinned git blobs. Components are kept as exact canonical JSON (int64 path ids as strings) with their sha256.

  python tools/arkpedia/extract-sword-bearer-native.py [--check]
"""
import hashlib
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / 'tools/local-extract'))
import aklz4  # noqa: F401
import UnityPy

OUT = ROOT / 'data/arkpedia-sword-bearer-native-source.json'
pin = json.loads((ROOT / 'data/arkpedia-cn-native-source.json').read_bytes())
rows = {r['path']: r for r in pin['bundles']}
COMMIT = 'a550f5e048bb94e7cdefc6eb97a4091f0c4c7add'
TABLES = {
    'character_table': '789dfbf21512118b357129b5f01fd2a40b29e05d',
    'skill_table': '3793979c8672129489135e97727bfd9f9fd32873',
    'buff_template_data': 'a94bbb391fded80e59db38ad7c3ded89e25fd682',
}
PREFABS = [
    ('pkgrps/btl_pfb_tokens_2.ab', 'tokens', 'trap_228_mptxs'),
    ('pkgrps/btl_pfb_tokens_3.ab', 'tokens', 'trap_761_skzthx'),
    ('battle/prefabs/[uc]skills.ab', 'skills', 'sktok_mptxs_1'),
    ('battle/prefabs/[uc]projectiles.ab', 'projectiles', 'projectile_trap_mptxs'),
    ('battle/prefabs/[uc]projectiles.ab', 'projectiles', 'projectile_enemy_skztxs_s_up'),
    ('battle/prefabs/[uc]projectiles.ab', 'projectiles', 'projectile_enemy_skztxs_s_right'),
    ('battle/prefabs/[uc]projectiles.ab', 'projectiles', 'projectile_enemy_skztxs_s_down'),
    ('battle/prefabs/[uc]projectiles.ab', 'projectiles', 'projectile_enemy_skztxs_s_left'),
]
DEVICES = ['trap_228_mptxs', 'trap_761_skzthx']


def exact(value, key=''):
    if isinstance(value, dict): return {k: exact(v, k) for k, v in value.items()}
    if isinstance(value, list): return [exact(v, key) for v in value]
    if isinstance(value, float) and value.is_integer(): return int(value)
    return str(value) if key == 'm_PathID' else value


def canonical(value):
    return json.dumps(value, sort_keys=True, ensure_ascii=False, separators=(',', ':'))


def table(name):
    raw = (ROOT / '.cache/arkpedia' / f'{name}_cn-{COMMIT}.json').read_bytes()
    blob = hashlib.sha1(f'blob {len(raw)}\0'.encode() + raw).hexdigest()
    assert blob == TABLES[name], f'{name} does not match its pinned blob'
    return json.loads(raw), {'path': f'zh_CN/gamedata/{"battle" if name == "buff_template_data" else "excel"}/{name}.json',
                             'gitBlob': blob, 'bytes': len(raw), 'sha256': hashlib.sha256(raw).hexdigest()}


prefabs, used = {}, []
loaded = {}
for path, group, key in PREFABS:
    if path not in loaded:
        raw = (ROOT / '.cache/arkpedia/cn-native-source/bundles' / path).read_bytes()
        row = rows[path]
        assert len(raw) == row['bytes'] and hashlib.sha256(raw).hexdigest() == row['sha256'], path
        used.append({k: row[k] for k in ('path', 'bytes', 'sha256')})
        env = UnityPy.load(raw)
        by = {o.path_id: o for o in env.objects}
        container = {k: by[v.asset.path_id] for k, v in next(o.read() for o in env.objects if o.type.name == 'AssetBundle').m_Container}
        loaded[path] = (by, container)
    by, container = loaded[path]
    components = []

    def walk(go, ancestors):
        data = go.read_typetree()
        name = data['m_Name']
        children = []
        for ref in data['m_Component']:
            obj = by[ref['component']['m_PathID']]
            if obj.type.name in ('MonoBehaviour', 'CircleCollider2D', 'BoxCollider2D'):
                value = exact(obj.read_typetree())
                if obj.type.name == 'MonoBehaviour':
                    value.pop('m_GameObject', None)
                    script = value.pop('m_Script', None)
                else:
                    value = {k: value[k] for k in ('m_IsTrigger', 'm_Offset', 'm_Radius', 'm_Size') if k in value}
                    script = None
                text = canonical(value)
                components.append({'pathId': str(obj.path_id), 'object': name, 'path': '/'.join(ancestors + [name]),
                                   'type': obj.type.name, **({'script': script} if script else {}),
                                   'data': value, 'sha256': hashlib.sha256(text.encode()).hexdigest()})
            elif obj.type.name == 'Transform':
                for child in obj.read_typetree()['m_Children']:
                    children.append(by[by[child['m_PathID']].read_typetree()['m_GameObject']['m_PathID']])
        for child in children: walk(child, ancestors + [name])

    asset = f'dyn/battle/prefabs/[uc]{group}/{key}.prefab'
    walk(container[asset], [])
    prefabs[key] = {'bundle': path, 'asset': asset, 'components': components}

characters, character_source = table('character_table')
skills, skill_source = table('skill_table')
templates, template_source = table('buff_template_data')
devices = {k: characters[k] for k in DEVICES}
device_skills = {s['skillId']: skills[s['skillId']] for k in DEVICES for s in characters[k]['skills']}


def template_keys(value):
    if isinstance(value, dict):
        for k, v in value.items():
            if k in ('templateKey', '_templateKey') and isinstance(v, str) and v in templates: yield v
            elif k == 'SerializedState' and isinstance(v, str): yield from template_keys(json.loads(v))
            else: yield from template_keys(v)
    elif isinstance(value, list):
        for v in value: yield from template_keys(v)


todo, kept = set(template_keys(prefabs)), {}
while todo:
    k = min(todo); todo.remove(k)
    if k in kept: continue
    kept[k] = templates[k]
    todo.update(template_keys(templates[k]))

out = {'schemaVersion': 1,
       'scope': "15-2's Theresis device, Shadows of the Lord, Theresis's skill and the sword-qi projectiles: original serialized content, the templates it names, and the devices' table records.",
       'source': {k: pin['source'][k] for k in ['repository', 'commit', 'clientVersion', 'resourceVersion']},
       'bundles': used,
       'tables': {'commit': COMMIT, 'character_table': character_source, 'skill_table': skill_source, 'buff_template_data': template_source},
       'prefabs': prefabs, 'devices': devices, 'skills': device_skills, 'templates': dict(sorted(kept.items()))}
encoded = json.dumps(out, ensure_ascii=False, indent=1) + '\n'
if '--check' in sys.argv:
    assert OUT.read_text(encoding='utf-8') == encoded, 'Sword-bearer native evidence changed'
    print('Sword-bearer native evidence matches the pinned sources')
else:
    OUT.write_text(encoded, encoding='utf-8', newline='\n')
    print(f'Retained {len(prefabs)} prefabs, {len(kept)} templates')
