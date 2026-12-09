#!/usr/bin/env python3
# SPDX-License-Identifier: GPL-3.0-or-later
"""Retain each operator's default normal-attack clock from decoded charpack prefabs.

Inputs:
  --prefabs  REA prefab bundle dumps (.cache/rea-arknights/prefabs/bundles), the
             `Default` attack ability referenced by the character's `_attack` field.
  data/arkpedia-mvp.json  the pinned battle Spine models (clip durations, OnAttack times).

Output: data/arkpedia-operator-attack-clocks.json. Only clean cases are kept:
the ability waits for its animation event, uses no pre-delay, and its clip has
exactly one OnAttack event in the operator's front model. Everything else is
listed under `skipped` with a reason, so the battle keeps its existing timing.

Native playback rule (AbstractAnimatedAbility.UpdatePlaybackSpeed, 0x180c1e8f0):
  scale = max(0.1, attackTime / clipDuration)
  if maxAnimScale >= 0: scale = min(scale, maxAnimScale)   (no slow-down active)
The animation then plays at 1/scale, so the hit lands at hit * scale.
--check compares without writing.
"""
import argparse
import hashlib
import json
from pathlib import Path
import re

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / 'data/arkpedia-operator-attack-clocks.json'

parser = argparse.ArgumentParser()
parser.add_argument('--prefabs', default=str(ROOT / '.cache/rea-arknights/prefabs/bundles'))
parser.add_argument('--check', action='store_true')
args = parser.parse_args()

mvp_bytes = (ROOT / 'data/arkpedia-mvp.json').read_bytes()
models = json.loads(mvp_bytes)['sd']['models']

def front_model(char_id):
    return models.get(f'operator/{char_id}/default/front')

def attack_ability(dump):
    objects = {o['pathId']: o for o in dump['objects']}
    for holder in dump['objects']:
        data = holder.get('data', {})
        if '_hideUIAttackRange' not in data: continue
        owner = objects.get(data['m_GameObject']['m_PathID'], {}).get('data', {}).get('m_Name')
        if owner != 'Default': continue
        ref = data.get('_attack') or {}
        if ref.get('m_FileID') != 0: return None, 'external attack reference'
        ability = objects.get(ref.get('m_PathID'))
        return (ability or {}).get('data'), None if ability else 'missing attack object'
    return None, 'no Default attack holder'

clocks, skipped, sources = {}, {}, []
for path in sorted(Path(args.prefabs).iterdir()):
    dump = json.loads(path.read_bytes())
    match = re.fullmatch(r'charpack/(char_\d+_[a-z0-9]+)\.ab', dump['relativePath'])
    if not match: continue
    char_id = match.group(1)
    # Prefer the update layer when both layers carry the character.
    if char_id in clocks and dump['layer'] != 'update': continue
    sources.append({'relativePath': dump['relativePath'], 'layer': dump['layer'], 'sha256': dump['sha256']})
    ability, reason = attack_ability(dump)
    if ability is None:
        skipped[char_id] = reason; continue
    if '_animKey' not in ability:
        skipped[char_id] = 'attack ability has no animation key'; continue
    if ability.get('_waitForAttackEvent') != 1 or (ability.get('_preDelay') or 0) != 0:
        skipped[char_id] = 'pre-delay timed attack'; continue
    if ability.get('_timeMode', 0) != 0:
        skipped[char_id] = 'non-default time mode'; continue
    model = front_model(char_id)
    if not model:
        skipped[char_id] = 'no pinned front model'; continue
    clip = ability['_animKey'] or 'Attack'
    hits = model.get('hits', {}).get(clip)
    duration = model.get('animations', {}).get(clip)
    if not duration or not hits:
        skipped[char_id] = f'clip {clip} has no duration or hit'; continue
    if len(hits) != 1:
        skipped[char_id] = f'clip {clip} has {len(hits)} hits'; continue
    down = ability.get('_downAnimKey') or ''
    down_hits = model.get('hits', {}).get(down) if down else None
    clocks[char_id] = {
        'clip': clip, 'duration': duration, 'hit': hits[0],
        'maxAnimScale': ability.get('_maxAnimScale', -1),
        **({'downClip': down, 'downDuration': model['animations'][down], 'downHit': down_hits[0]}
           if down and down_hits and len(down_hits) == 1 and model.get('animations', {}).get(down) else {}),
    }
    skipped.pop(char_id, None)

result = {
    'schemaVersion': 1,
    'rule': 'hit * clamp(attackInterval / clipDuration, 0.1, maxAnimScale >= 0 ? maxAnimScale : Infinity)',
    'nativeSource': {'method': 'Torappu.Battle.Abilities.AbstractAnimatedAbility.UpdatePlaybackSpeed', 'address': '0x180c1e8f0'},
    'models': {'path': 'data/arkpedia-mvp.json', 'sha256': hashlib.sha256(mvp_bytes).hexdigest()},
    # One digest over every charpack dump used (path, layer, bundle sha256), sorted by path.
    'prefabSources': {'count': len(sources), 'sha256': hashlib.sha256(json.dumps(sorted(sources, key=lambda s: s['relativePath']),
        sort_keys=True, separators=(',', ':')).encode()).hexdigest()},
    'clocks': dict(sorted(clocks.items())),
    'skipped': dict(sorted(skipped.items())),
}
text = json.dumps(result, ensure_ascii=False, indent=1) + '\n'
if args.check:
    if OUT.read_text(encoding='utf-8') != text: raise SystemExit('operator attack clocks differ')
    print('operator attack clocks match')
else:
    OUT.write_text(text, encoding='utf-8', newline='\n')
    print(f'{len(clocks)} clocks, {len(skipped)} skipped')
