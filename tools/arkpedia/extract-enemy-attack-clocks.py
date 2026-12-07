#!/usr/bin/env python3
# SPDX-License-Identifier: GPL-3.0-or-later
"""Retain each enemy prefab's default combat (blocked) and attack (ranged) clocks.

Inputs: data/arkpedia-enemy-clock-source.json (CN enemy prefab ability fields) and
the pinned battle Spine models in data/arkpedia-mvp.json. Only abilities that wait
for a single OnAttack event without pre-delay in default time mode are kept; the
battle keeps its existing timing for every other enemy.

Output: data/arkpedia-enemy-attack-clocks.json, keyed by prefab name.
--check compares without writing.
"""
import argparse
import hashlib
import json
from pathlib import Path
import re
from collections import Counter

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / 'data/arkpedia-enemy-attack-clocks.json'
parser = argparse.ArgumentParser()
parser.add_argument('--check', action='store_true')
args = parser.parse_args()

source_bytes = (ROOT / 'data/arkpedia-enemy-clock-source.json').read_bytes()
mvp_bytes = (ROOT / 'data/arkpedia-mvp.json').read_bytes()
prefabs = json.loads(source_bytes)['prefabs']
models = {}
for key, model in json.loads(mvp_bytes)['sd']['models'].items():
    if model.get('kind') == 'enemy': models.setdefault(model['id'], model)

def clock(ability, model):
    if not ability or '_animKey' not in ability: return None
    if ability.get('_waitForAttackEvent') != 1 or (ability.get('_preDelay') or 0) != 0 or ability.get('_timeMode', 0) != 0:
        return None
    clip = ability['_animKey'] or 'Attack'
    hits = (model.get('hits') or {}).get(clip)
    duration = (model.get('animations') or {}).get(clip)
    if not duration or not hits or len(hits) != 1: return None
    return {'clip': clip, 'duration': duration, 'hit': hits[0], 'maxAnimScale': ability.get('_maxAnimScale', -1)}

clocks, skipped = {}, {}
for path, prefab in sorted(prefabs.items()):
    name = prefab['rootName']
    if not re.fullmatch(r'enemy_\d+_[a-z0-9_]+', name): continue
    # Numbered variants (enemy_1007_slime_2) share their base model unless pinned separately.
    model = models.get(name) or models.get(re.sub(r'_\d+$', '', name))
    if not model:
        skipped[name] = 'no pinned model'; continue
    components = {c['pathId']: c['fields'] for c in prefab['clockComponents']}
    holders = [c for c in prefab['clockComponents'] if '_attack' in c['fields'] and '_combat' in c['fields']]
    holder = next((c for c in holders if c['objectName'] == 'Default'), holders[0] if len(holders) == 1 else None)
    if not holder:
        skipped[name] = 'no single default mode'; continue
    entry = {}
    for role in ('combat', 'attack'):
        ref = holder['fields'][f'_{role}']
        if ref.get('m_FileID') != 0 or ref.get('m_PathID') in (None, '0'): continue
        found = clock(components.get(ref['m_PathID']), model)
        if found: entry[role] = found
    if entry: clocks[name] = entry
    else: skipped[name] = 'no event-released ability with one hit'

result = {
    'schemaVersion': 1,
    'rule': 'hit * clamp(attackInterval / clipDuration, 0.1, maxAnimScale >= 0 ? maxAnimScale : Infinity); combat when blocked, attack otherwise',
    'nativeSource': {'method': 'Torappu.Battle.Abilities.AbstractAnimatedAbility.UpdatePlaybackSpeed', 'address': '0x180c1e8f0'},
    'prefabs': {'path': 'data/arkpedia-enemy-clock-source.json', 'sha256': hashlib.sha256(source_bytes).hexdigest()},
    'models': {'path': 'data/arkpedia-mvp.json', 'sha256': hashlib.sha256(mvp_bytes).hexdigest()},
    'clocks': dict(sorted(clocks.items())),
    'skipped': dict(sorted(Counter(skipped.values()).items())),
}
text = json.dumps(result, ensure_ascii=False, indent=1) + '\n'
if args.check:
    if OUT.read_text(encoding='utf-8') != text: raise SystemExit('enemy attack clocks differ')
    print('enemy attack clocks match')
else:
    OUT.write_text(text, encoding='utf-8', newline='\n')
    print(f'{len(clocks)} clocks, {len(skipped)} skipped')
