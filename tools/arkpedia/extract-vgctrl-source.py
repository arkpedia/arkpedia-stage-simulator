#!/usr/bin/env python3
# SPDX-License-Identifier: GPL-3.0-or-later
"""Retain the Blood Debt contract: the trap_092_vgctrl device ('Vengeful Mafioso'), its sktok_vgctrl skill, the enemy_3004_speople
(Siracusan Civilian) prefab (pinned CN bundles and tables) and the buff templates of both (docs/STAGE-VGCTRL-REVIEW.md)."""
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
for bundle, group, keys in [('pkgrps/btl_pfb_tokens_0.ab', 'tokens', ['trap_092_vgctrl']),
                            ('battle/prefabs/[uc]skills.ab', 'skills', ['sktok_vgctrl'])]:
    rows, row = read_prefabs(CACHE, manifest, bundle, group, keys)
    prefabs.update(rows)
    bundles.append(row)
# The Siracusan Civilian (enemy_3004_speople), whose passive feeds the controller.
rows, row = read_prefabs(CACHE, manifest, 'battle/enm_pfb_20.ab', 'enemies', ['enemy_3004_speople'], uncensored=False)
prefabs.update(rows)
bundles.append(row)

commit = 'a550f5e048bb94e7cdefc6eb97a4091f0c4c7add'
def blob(raw): return hashlib.sha1(f'blob {len(raw)}\0'.encode() + raw).hexdigest()
skills_raw = (ROOT / f'.cache/arkpedia/skill_table_cn-{commit}.json').read_bytes()
assert blob(skills_raw) == '3793979c8672129489135e97727bfd9f9fd32873'
chars_raw = (ROOT / f'.cache/arkpedia/character_table_cn-{commit}.json').read_bytes()
templates_raw = (CACHE / 'tables/buff_template_data.json').read_bytes()
assert blob(templates_raw) == 'a94bbb391fded80e59db38ad7c3ded89e25fd682'
templates = json.loads(templates_raw)
character = json.loads(chars_raw)['trap_092_vgctrl']
result = {'schemaVersion': 1, 'source': {
    'repository': 'Kengxxiao/ArknightsGameData', 'commit': commit,
    'resourceVersion': manifest['versionId'], 'manifestSha256': manifest_sha,
    'skillsGitBlob': '3793979c8672129489135e97727bfd9f9fd32873', 'charactersGitBlob': blob(chars_raw),
    'templatesGitBlob': 'a94bbb391fded80e59db38ad7c3ded89e25fd682',
},
    'bundles': bundles, 'prefabs': prefabs,
    'character': {k: character[k] for k in ['name', 'skills', 'talents', 'phases']},
    'skill': json.loads(skills_raw)['sktok_vgctrl'],
    'templates': {key: templates[key] for key in ['vgctrl_call_bro', 'vgctrl_call_log', 'speople_t', 'modify_sp[start]']}}
text = json.dumps(result, ensure_ascii=False, indent=1) + '\n'
target = ROOT / 'data/arkpedia-vgctrl-source.json'
if '--check' in sys.argv:
    assert target.read_bytes().decode('utf-8') == text, 'Blood Debt source changed'
else:
    target.write_bytes(text.encode('utf-8'))
print('Verified the Blood Debt controller, its skill and templates')
