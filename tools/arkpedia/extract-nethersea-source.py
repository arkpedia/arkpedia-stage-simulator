#!/usr/bin/env python3
# SPDX-License-Identifier: GPL-3.0-or-later
"""Retain the Nethersea Brand contract: the trap_061_creep device and its skill (pinned CN bundles and tables) and the
two CreepTile prefabs. The CN tile bundle ships only inside a 340 MB archive, so the tiles come from the decoded EN
client prefab dump (class names included), pinned by the dump's SHA-256."""
import hashlib
import json
from pathlib import Path
import sys

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / 'tools/local-extract'))
from prefab_evidence import read_prefabs, exact

CACHE = ROOT / '.cache/arkpedia/cn-native-source'
manifest_raw = (CACHE / 'hot_update_list.json').read_bytes()
manifest_sha = hashlib.sha256(manifest_raw).hexdigest()
assert manifest_sha == 'd1ac02a61d98e6e4c772335bb85dc44da4794a0a8bc915354b6f9ffbc7ec1f35'
manifest = json.loads(manifest_raw)
prefabs, bundles = {}, []
for bundle, group, keys in [('pkgrps/btl_pfb_tokens_0.ab', 'tokens', ['trap_061_creep']),
                            ('battle/prefabs/[uc]skills.ab', 'skills', ['sktok_creep'])]:
    rows, row = read_prefabs(CACHE, manifest, bundle, group, keys)
    prefabs.update(rows)
    bundles.append(row)

EN_DUMP = ROOT.parent / 'arkpedia-stage-simulator/.cache/rea-arknights/prefabs/bundles/base-c8b0aeed171cf79c44f1.json'
EN_SHA = '3b6d8e440724f4623b382466739e92ca9bb24a9793b149f898ee2d2b1689cf48'
en_raw = EN_DUMP.read_bytes()
assert hashlib.sha256(en_raw).hexdigest() == EN_SHA, 'EN tile dump changed'
dump = json.loads(en_raw)
by = {(o['file'], o['pathId']): o for o in dump['objects']}
tiles = {}
for key in ['tile_creep', 'tile_creepf']:
    asset = next(a for a in dump['assets'] if a['path'] == f'dyn/battle/prefabs/[uc]tiles/{key}.prefab')
    components = []
    def walk(go):
        for c in go['data']['m_Component']:
            o = by.get((go['file'], str(c['component']['m_PathID'])))
            if not o: continue
            if o['kind'] == 'Transform':
                for child in o['data']['m_Children']:
                    t = by[(go['file'], str(child['m_PathID']))]
                    walk(by[(go['file'], str(t['data']['m_GameObject']['m_PathID']))])
            elif o['kind'] == 'MonoBehaviour':
                data = {k: v for k, v in o['data'].items() if k != 'className'}
                components.append({'object': go['data']['m_Name'], 'className': o.get('className') or o['data'].get('className'),
                                   'pathId': str(o['pathId']), 'data': exact(data)})
    walk(by[(asset['file'], str(asset['asset']['m_PathID']))])
    tiles[key] = {'asset': asset['path'], 'components': components}

commit = 'a550f5e048bb94e7cdefc6eb97a4091f0c4c7add'
def blob(raw): return hashlib.sha1(f'blob {len(raw)}\0'.encode() + raw).hexdigest()
skills_raw = (ROOT / f'.cache/arkpedia/skill_table_cn-{commit}.json').read_bytes()
assert blob(skills_raw) == '3793979c8672129489135e97727bfd9f9fd32873'
chars_raw = (ROOT / f'.cache/arkpedia/character_table_cn-{commit}.json').read_bytes()
templates_raw = (CACHE / 'tables/buff_template_data.json').read_bytes()
assert blob(templates_raw) == 'a94bbb391fded80e59db38ad7c3ded89e25fd682'
templates = json.loads(templates_raw)
character = json.loads(chars_raw)['trap_061_creep']
result = {'schemaVersion': 1, 'source': {
    'repository': 'Kengxxiao/ArknightsGameData', 'commit': commit,
    'resourceVersion': manifest['versionId'], 'manifestSha256': manifest_sha,
    'skillsGitBlob': '3793979c8672129489135e97727bfd9f9fd32873', 'charactersGitBlob': blob(chars_raw),
    'templatesGitBlob': 'a94bbb391fded80e59db38ad7c3ded89e25fd682',
    'tileDump': {'producer': 'rea-arknights prefab dump (EN client)', 'file': EN_DUMP.name, 'sha256': EN_SHA}},
    'bundles': bundles, 'prefabs': prefabs, 'tiles': tiles,
    'character': {k: character[k] for k in ['name', 'skills', 'talents', 'phases']},
    'skill': json.loads(skills_raw)['sktok_creep'],
    'templates': {key: templates[key] for key in ['trap_creep_t_1', 'trap_creep_ep_damage_scale', 'trap_creep_sanity_break[log]']}}
text = json.dumps(result, ensure_ascii=False, indent=1) + '\n'
target = ROOT / 'data/arkpedia-nethersea-source.json'
if '--check' in sys.argv:
    assert target.read_bytes().decode('utf-8') == text, 'Nethersea Brand source changed'
else:
    target.write_bytes(text.encode('utf-8'))
print('Verified the Nethersea Brand device, skill, templates and tiles')
