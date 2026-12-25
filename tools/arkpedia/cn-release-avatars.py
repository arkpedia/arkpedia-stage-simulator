#!/usr/bin/env python3
# SPDX-License-Identifier: GPL-3.0-or-later
"""Export the original deploy-card portraits of a later CN client's summons for arkpedia-sd-assets.

Writes <out>/<token>/{avatar.png,proof.json}, the input of that repository's scripts/import-native-avatar.mjs. --list is
the client's hot_update_list.json and --bundles the folder of its unpacked bundles, named as in that list.
"""
import argparse, hashlib, io, json, sys
from pathlib import Path
ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / 'tools/local-extract'))
import aklz4  # noqa: F401
import UnityPy
p = argparse.ArgumentParser()
p.add_argument('--release', required=True); p.add_argument('--list', type=Path, required=True)
p.add_argument('--bundles', type=Path, required=True); p.add_argument('--out', type=Path, required=True)
a = p.parse_args()
sha = lambda b: hashlib.sha256(b).hexdigest()
release_raw = (ROOT / f'data/arkpedia-cn-release-{a.release}.json').read_bytes(); release = json.loads(release_raw)
list_raw = a.list.read_bytes(); hot = json.loads(list_raw); version = hot['versionId']
assert version == release['resourceVersion']
base = f'https://ak.hycdn.cn/assetbundle/official/Android/assets/{version}/'
rows = {r['name']: r for r in hot['abInfos']}
def load(name):
    data, row = (a.bundles / name).read_bytes(), rows[name]
    assert len(data) == row['abSize'] and hashlib.md5(data).hexdigest() == row['md5'], name
    return list(UnityPy.load(data).objects), {'path': name, 'bytes': len(data), 'md5': row['md5'], 'sha256': sha(data),
        'url': base + name.replace('/', '_').removesuffix('.ab') + '.dat'}
hub_name = next(n for n in rows if n.startswith('arts/charavatars/avatar_hub.'))
hub_objects, hub_source = load(hub_name)
hub, mapping = next((o, t) for o in hub_objects if o.type.name == 'MonoBehaviour' for t in [o.read_typetree()] if t.get('_rootPackingTag') == 'UI_CHAR_AVATAR')
packs = [load(n) for n in sorted(rows) if n.startswith('spritepack/ui_char_avatar_') and (a.bundles / n).exists()]
owner = lambda token: next(i for i in release['operators'] if json.dumps(release['tables']['characters'][i]).count(token)
    or any(token == s.get('overrideTokenKey') for s in release['tables']['characters'][i]['skills']))
for token in release['tables']['tokens']:
    index = mapping['_keys'].index(token); value = mapping['_values'][index]; assert value == f'Arts/CharAvatars/{token}'
    [(objects, source, sprite)] = [(o, s, x) for o, s in packs for x in o if x.type.name == 'Sprite' and x.peek_name() == token]
    s = sprite.read_typetree(); texture = s['m_RD']['texture']; container = f'dyn/arts/charavatars/{token}.png'
    assert texture['m_FileID'] == 0 and s['m_SpriteAtlas']['m_PathID'] == 0 and s['m_RD']['alphaTexture']['m_PathID'] == 0 and s['m_RD']['settingsRaw'] == 0
    assert s['m_Rect'] == {'x': 0.0, 'y': 0.0, 'width': 180.0, 'height': 180.0} == s['m_RD']['textureRect']
    listed = {str(v['asset']['m_PathID']) for o in objects if o.type.name == 'AssetBundle' for k, v in o.read_typetree()['m_Container'] if k == container}
    assert listed == {str(sprite.path_id), str(texture['m_PathID'])}
    image = sprite.read().image; assert image.mode == 'RGBA' and image.size == (180, 180)
    encoded = io.BytesIO(); image.save(encoded, format='PNG'); png = encoded.getvalue()
    who = owner(token); evidence = f'data/arkpedia-native-operators/{who}.json'
    proof = {'schemaVersion': 1, 'operator': who, 'token': token, 'artworkOnly': True, 'enabledOperators': [], 'frameParity': False,
        'foundation': {'path': evidence, 'sha256': sha((ROOT / evidence).read_bytes())}, 'recipeSha256': sha(release_raw),
        'sdReview': f"source-reviews/{token.split('_', 2)[2].replace('_', '-')}-avatar.json",
        'source': {'client': 'cn', 'resourceVersion': version, 'manifestBytes': len(list_raw), 'manifestSha256': sha(list_raw), 'manifestURL': base + 'hot_update_list.json'},
        'hub': {'bundle': hub_source, 'pathId': str(hub.path_id), 'packingTag': 'UI_CHAR_AVATAR', 'key': token, 'value': value, 'index': index},
        'sprite': {'bundle': source, 'container': container, 'spritePathId': str(sprite.path_id), 'texturePathId': str(texture['m_PathID']), 'name': token,
            'rect': s['m_Rect'], 'offset': s['m_Offset'], 'pivot': s['m_Pivot'], 'packingRotation': 0},
        'avatar': {'name': 'avatar.png', 'bytes': len(png), 'sha256': sha(png), 'dimensions': [180, 180], 'decodedPixelSha256': sha(image.tobytes())},
        'transforms': ['Original named 180x180 RGBA Sprite decoded without resizing, recoloring, pixel edits or a substitute portrait; lossless PNG encoding only'],
        'scope': 'Original token deployment-card portrait only.'}
    folder = a.out / token; folder.mkdir(parents=True, exist_ok=True)
    (folder / 'avatar.png').write_bytes(png); (folder / 'proof.json').write_text(json.dumps(proof, ensure_ascii=False, indent=2) + '\n')
    print(token, who, len(png))
