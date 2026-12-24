#!/usr/bin/env python3
# SPDX-License-Identifier: GPL-3.0-or-later
"""Bring the official Global Android files that export-shot-effects.py reads to the newest client.

Takes a file from an older client folder beside it where the client's own checksum is unchanged, and lists what is left
with its size. Without --fetch it only reads the client's file list and writes nothing. Every file is checked against the
checksum in the client's list. The tables of buffs come from a public copy of the game's data at one revision.
Usage: client-files.py --cache <folder of client-* folders> [--version <resource version>] [--fetch]
The last line is JSON: {version, folder, index, templates, missing, bytes}.
"""
import argparse, hashlib, importlib.util, io, json, os, re, subprocess, sys, tempfile, urllib.parse, zipfile
from concurrent.futures import ThreadPoolExecutor
from fnmatch import fnmatch
from pathlib import Path

HOST = 'https://ark-us-static-online.yo-star.com/assetbundle/official/Android'
TABLES = 'ArknightsAssets/ArknightsGamedata'
VERSION = re.compile(r'\d\d(?:-\d\d){5}[-_][0-9a-f]+')
# What export-shot-effects.py opens, and all that its effects need by the client's own index.
READS = ['charpack/char_*.ab', 'charpack/trap_*.ab', 'charpack/token_*.ab', 'battle/enm_pfb_*.ab', 'pkgrps/btl_pfb_tokens_*.ab', 'chararts/char_*.ab',
         'battle/prefabs/[[]uc[]]skills.ab', 'battle/prefabs/[[]uc[]]projectiles.ab']
EFFECTS = ['battle/prefabs/effects/*.ab', 'pkgrps/btl_pfb_fx_*.ab']

def get(url): return subprocess.run(['curl', '-sSfL', '-m', '180', '--retry', '2', url], check=True, capture_output=True).stdout
def intact(row, data):
    """Whether these are the bytes the client lists. Nameless files (anon/*.bin) have no full checksum there: their size and kind have to do."""
    return len(data) == row['abSize'] and (hashlib.md5(data).hexdigest() == row['md5'] if len(row['md5']) == 32 else data.startswith(b'UnityFS'))
def listed(folder):
    path = folder / 'hot_update_list.json'; return {r['name']: r for r in json.loads(path.read_text())['abInfos']} if path.exists() else {}
def dependencies(index):
    spec = importlib.util.spec_from_file_location('effects', Path(__file__).with_name('export-shot-effects.py')); module = importlib.util.module_from_spec(spec); spec.loader.exec_module(module)
    return module.dependencies(index)

def main():
    p = argparse.ArgumentParser(description=__doc__); p.add_argument('--cache', type=Path, required=True); p.add_argument('--version'); p.add_argument('--fetch', action='store_true')
    args = p.parse_args(); version = args.version or json.loads(get(f'{HOST}/version'))['resVersion']
    if not VERSION.fullmatch(version): raise ValueError(f'Unexpected client version: {version}')
    home = args.cache / f'client-{version}'; older = [d for d in sorted(args.cache.glob('client-*'), reverse=True) if d != home]
    # The last run was stopped, or this is a preview: what is there is looked at like any older folder.
    preview = None if args.fetch or (home / 'tables.json').exists() else tempfile.TemporaryDirectory(); folder = Path(preview.name) if preview else home; folder.mkdir(parents=True, exist_ok=True)
    if preview and home.exists(): older.insert(0, home)
    source = lambda name: f'{HOST}/assets/{version}/' + urllib.parse.quote(re.sub(r'\.[^.]+$', '', name.replace('/', '_').replace('#', '__')) + '.dat')
    listing = folder / 'hot_update_list.json'
    if not listing.exists(): listing.write_bytes(get(f'{HOST}/assets/{version}/hot_update_list.json'))
    rows = {r['name']: r for r in json.loads(listing.read_text())['abInfos']}
    # Nameless files are listed as .bin and unzip to .ab.
    def place(name):
        path = (folder / re.sub(r'\.bin$', '.ab', name)).resolve()
        if not path.is_relative_to(folder.resolve()): raise ValueError(f'Unexpected file name: {name}')
        return path
    lists = {d: listed(d) for d in older}
    def ready(name):
        path, row = place(name), rows[name]
        if path.exists() and intact(row, path.read_bytes()): return True
        for old in older:
            had, was = old / path.relative_to(folder.resolve()), lists[old].get(name, {})
            if was.get('md5') == row['md5'] and had.exists() and intact(row, had.read_bytes()):
                if preview: return True
                path.unlink(missing_ok=True); path.parent.mkdir(parents=True, exist_ok=True)
                # A second name for the same bytes, so an unchanged file takes no more room.
                os.link(had, path); return True
        return False
    def fetch(name):
        row = rows[name]; packed = zipfile.ZipFile(io.BytesIO(get(source(name)))); inside = packed.namelist()
        if len(inside) != 1: raise ValueError(f'Unexpected contents: {name}')
        data = packed.read(inside[0])
        if not intact(row, data): raise ValueError(f'Checksum mismatch: {name}')
        path = place(name); path.parent.mkdir(parents=True, exist_ok=True); part = path.with_name(path.name + '.part'); part.write_bytes(data); part.replace(path)
    index = next(name for name in rows if '/' not in name and name.endswith('.idx'))
    if not ready(index) or not place(index).exists(): fetch(index)
    needs = dependencies(place(index)); wanted = {n for n in rows if '#' not in n and any(fnmatch(n, g) for g in READS)}; stack = [n for n in rows if any(fnmatch(n, g) for g in EFFECTS)]; seen = set()
    while stack:
        if (name := stack.pop()) not in seen: seen.add(name); stack += needs.get(name, [])
    wanted |= seen & rows.keys()
    # The body of an operator is needed only where an effect hangs on it. One that an earlier run knew and left out stays
    # out; one that is new to the client comes along.
    kept = [*older, *([home] if (home / 'tables.json').exists() else [])]; known = {name for d in kept for name in (lists.get(d) or listed(d))}
    wanted -= {n for n in wanted if n.startswith('chararts/') and n in known and not any((d / n).exists() for d in kept)}
    with ThreadPoolExecutor(6) as pool:
        names = sorted(wanted); missing = [n for n, there in zip(names, pool.map(ready, names)) if not there]
        size = sum(rows[n]['totalSize'] for n in missing); print(f'{version}: {len(names)} files, {len(missing)} to download, {size / 1e6:.1f} MB', file=sys.stderr)
        if args.fetch: list(pool.map(fetch, missing)); missing, size = [], 0
    # Global's table of buffs leads; China's has what Global does not know yet.
    pin = folder / 'tables.json'; tables = {lang: folder / f'buff_template_data.{lang}.json' for lang in ('en', 'cn')}
    if args.fetch and not all(t.exists() for t in [pin, *tables.values()]):
        commit = subprocess.run(['git', 'ls-remote', f'https://github.com/{TABLES}.git', 'HEAD'], check=True, capture_output=True, text=True).stdout.split()[0]
        for lang, path in tables.items(): path.write_bytes(get(f'https://raw.githubusercontent.com/{TABLES}/{commit}/{lang}/gamedata/battle/buff_template_data.json'))
        pin.write_text(json.dumps({'repository': TABLES, 'commit': commit, 'sha256': {lang: hashlib.sha256(path.read_bytes()).hexdigest() for lang, path in tables.items()}}, indent=1) + '\n')
    there = all(t.exists() for t in [pin, *tables.values()])
    print(json.dumps({'version': version, 'folder': str(home), 'index': str(home / index), 'templates': ','.join(map(str, tables.values())) if there else None, 'missing': len(missing) + (0 if there else 2), 'bytes': size}))

if __name__ == '__main__': main()
