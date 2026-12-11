#!/usr/bin/env python3
# SPDX-License-Identifier: GPL-3.0-or-later
"""Retain the Lone Trail (act25side) gravity contract: the hidden trap_121_gractrl controller ('Gravity'), its sktok_gractrl
skill, the enemy_1334_ristar ('Planetary Debris') prefab, the enemy_1331_cbsisy ('Crossroads') prefab for its Ristar
pushes, and every gravity/Ristar buff template, from the pinned CN bundles
and tables (docs/STAGE-GRAVITY-REVIEW.md). The Gravity Switch tile prefab is not in the cached bundles; its serialized
constants are recorded in the review from the decoded EN prefab and checked by shared/arkpedia/stage-gravity.js."""
import hashlib
import json
from pathlib import Path
import re
import sys

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / 'tools/local-extract'))
from prefab_evidence import read_prefabs

CACHE = ROOT / '.cache/arkpedia/cn-native-source'
manifest_raw = (CACHE / 'hot_update_list.json').read_bytes()
manifest_sha = hashlib.sha256(manifest_raw).hexdigest()
assert manifest_sha == 'd1ac02a61d98e6e4c772335bb85dc44da4794a0a8bc915354b6f9ffbc7ec1f35'
manifest = json.loads(manifest_raw)
prefabs, bundles = {}, []
for bundle, group, keys, uncensored in [('pkgrps/btl_pfb_tokens_1.ab', 'tokens', ['trap_121_gractrl'], True),
                                        ('battle/prefabs/[uc]skills.ab', 'skills', ['sktok_gractrl'], True),
                                        ('battle/enm_pfb_13.ab', 'enemies', ['enemy_1334_ristar', 'enemy_1331_cbsisy'], False)]:
    # The Ristar's HitEnemy/HitAlly auras take their reach from trigger CircleCollider2D components (radius 0.6); the
    # Crossroads' Ristar auras and selector from BoxCollider2D components (PhysicsRange).
    rows, row = read_prefabs(CACHE, manifest, bundle, group, keys, uncensored=uncensored,
                             component_types=('MonoBehaviour', 'CircleCollider2D', 'BoxCollider2D'))
    prefabs.update(rows)
    bundles.append(row)

commit = 'a550f5e048bb94e7cdefc6eb97a4091f0c4c7add'
def blob(raw): return hashlib.sha1(f'blob {len(raw)}\0'.encode() + raw).hexdigest()
skills_raw = (ROOT / f'.cache/arkpedia/skill_table_cn-{commit}.json').read_bytes()
assert blob(skills_raw) == '3793979c8672129489135e97727bfd9f9fd32873'
chars_raw = (ROOT / f'.cache/arkpedia/character_table_cn-{commit}.json').read_bytes()
assert blob(chars_raw) == '789dfbf21512118b357129b5f01fd2a40b29e05d'
templates_raw = (CACHE / 'tables/buff_template_data.json').read_bytes()
assert blob(templates_raw) == 'a94bbb391fded80e59db38ad7c3ded89e25fd682'
templates = json.loads(templates_raw)
character = json.loads(chars_raw)['trap_121_gractrl']
# Every template of the gravity controller, the Ristar and the env block (cw-p); the Cosmic Lord (cstlrs) ones too, as they
# drive the Ristar's star modes.
keys = sorted(k for k in templates if re.search(r'gractrl|ristar|cstlrs', k) or k == 'enemy_cbsisy_t_2')
result = {'schemaVersion': 1, 'source': {
    'repository': 'Kengxxiao/ArknightsGameData', 'commit': commit,
    'resourceVersion': manifest['versionId'], 'manifestSha256': manifest_sha,
    'skillsGitBlob': '3793979c8672129489135e97727bfd9f9fd32873', 'charactersGitBlob': blob(chars_raw),
    'templatesGitBlob': 'a94bbb391fded80e59db38ad7c3ded89e25fd682',
},
    'bundles': bundles, 'prefabs': prefabs,
    'character': {k: character[k] for k in ['name', 'skills', 'talents', 'phases']},
    'skill': json.loads(skills_raw)['sktok_gractrl'],
    'templates': {key: templates[key] for key in keys}}
text = json.dumps(result, ensure_ascii=False, indent=1) + '\n'
target = ROOT / 'data/arkpedia-gravity-source.json'
if '--check' in sys.argv:
    assert target.read_bytes().decode('utf-8') == text, 'Gravity source changed'
else:
    target.write_bytes(text.encode('utf-8'))
print(f'Verified the gravity controller, its skill, the Ristar, the Crossroads and {len(keys)} templates')
