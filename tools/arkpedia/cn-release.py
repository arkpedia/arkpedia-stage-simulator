#!/usr/bin/env python3
# SPDX-License-Identifier: GPL-3.0-or-later
"""Pin a later CN client for operators that the first pinned client did not have.

Writes data/arkpedia-cn-release-<date>.json: the game-data tables and the client bundles that
extract-cn-operator.py --release may read, each with its size and checksum, plus the operators' own table rows.
"""
import argparse, hashlib, json, re
from pathlib import Path
ROOT = Path(__file__).resolve().parents[2]
p = argparse.ArgumentParser()
p.add_argument('--commit', required=True); p.add_argument('--tables', type=Path, required=True)
p.add_argument('--bundles', type=Path, required=True); p.add_argument('--list', type=Path, required=True)
p.add_argument('--operators', required=True, help='comma-separated operator ids')
a = p.parse_args()
assert re.fullmatch(r'[a-f0-9]{40}', a.commit)
sha = lambda b: hashlib.sha256(b).hexdigest()
listing = json.loads(a.list.read_bytes()); version = listing['versionId']; hot = {r['name']: r for r in listing['abInfos']}
tables, data = [], {}
for name, folder in [('character_table', 'excel/'), ('skill_table', 'excel/'), ('range_table', 'excel/'), ('buff_template_data', 'battle/'), ('buff_table', '')]:
    raw = (a.tables / f'{name}.json').read_bytes(); data[name] = json.loads(raw)
    tables.append({'path': f'zh_CN/gamedata/{folder}{name}.json', 'bytes': len(raw), 'gitBlob': hashlib.sha1(b'blob %d\0' % len(raw) + raw).hexdigest(), 'sha256': sha(raw)})
ids = a.operators.split(',')
wanted = re.compile(r'^(config/buff_template_holder|battle/prefabs/\[uc\](skills|projectiles)|pkgrps/btl_pfb_tokens_\d+|(charpack|chararts)/(' + '|'.join(ids) + r'))(\.[0-9a-f]{6})?\.ab$')
bundles = []
for name, row in sorted(hot.items()):
    if not wanted.match(name): continue
    raw = (a.bundles / name).read_bytes()
    assert len(raw) == row['abSize'] and hashlib.md5(raw).hexdigest() == row['md5'], name
    # The client puts a short hash in some names; the simulator's evidence uses the name without it.
    bundles.append({'path': re.sub(r'\.[0-9a-f]{6}\.ab$', '.ab', name), 'file': name, 'bytes': len(raw), 'md5': row['md5'], 'sha256': sha(raw)})
ct, st, rt = data['character_table'], data['skill_table'], data['range_table']
skills = {s['skillId']: st[s['skillId']] for i in ids for s in ct[i]['skills']}
def strings(v):
    if isinstance(v, dict): v = v.values()
    elif isinstance(v, str): yield v; return
    elif not isinstance(v, list): return
    for x in v: yield from strings(x)
used = set(strings([[ct[i] for i in ids], skills]))
tokens = {k: ct[k] for k in sorted(used) if k.startswith('token_') and k in ct}
skills.update({s['skillId']: st[s['skillId']] for t in tokens.values() for s in t['skills'] if s['skillId']})
used |= set(strings([tokens, skills]))
out = ROOT / f"data/arkpedia-cn-release-{'-'.join(version.split('-')[:3])}.json"
out.write_text(json.dumps({'schemaVersion': 1, 'source': {'repository': 'Kengxxiao/ArknightsGameData', 'commit': a.commit, 'tables': tables}, 'resourceVersion': version, 'bundles': bundles,
    'operators': ids, 'tables': {'characters': {i: ct[i] for i in ids}, 'tokens': tokens, 'skills': skills, 'ranges': {k: rt[k] for k in sorted(used) if k in rt}}}, ensure_ascii=False, separators=(',', ':')) + '\n')
print(out.name, len(bundles), 'bundles', list(tokens), out.stat().st_size)
