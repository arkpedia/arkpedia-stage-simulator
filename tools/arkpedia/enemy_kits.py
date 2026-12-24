#!/usr/bin/env python3
# SPDX-License-Identifier: GPL-3.0-or-later
"""How the client presents each enemy: the poses of its phases, the clips of its casts and the effects its buffs carry.

Read from the enemy prefabs and the buff templates alone, for every enemy; nothing here names one. export-shot-effects.py
puts the result into its manifest as `kits`, with the effects themselves, and shared/arkpedia/enemy-kits.js plays it: a
behaviour says by the client's own names which phase an enemy is in, what it casts and which buffs it holds, and the pose
and the effects follow from that.

A kit: { units, buffs }.
  units[enemy] (one that equals its first form, without the _2, is left out):
    `bare`: it has no body; `noGauge`: its health is never shown;
    `birth` and `death`: its own effects in place of the usual ones, 0 where it has none at all;
    `poses[phase]`: { Idle, Move, ... }, the clip that stands in for each;
    `wears[phase]`: effects it shows for as long as it is in that phase;
    `casts[ability]`: `clip`, or `begin`, `loop` and `end` of a channel; `rate` of those that do not play at 1; `mode`, the
      phase it belongs to; `start`, effects on the caster (`late` ones as it strikes), `hit`, those on whom it strikes, and `main`, on the one it is aimed at besides; `wears`, effects it shows meanwhile; `camera`, effects fixed to the camera, which are listed but not drawn;
    `reborn`: effects as it rises again;
    `shots[ability]`: the projectile that an ability other than its usual attack sends out;
    `buffs`: the names of its buffs that carry an effect.
  buffs[name]: `show` for as long as it lasts, `start`, `trigger` and `end` once, all on whoever holds it; `stops`, the
    effects of buffs that it ends as it starts.
"""
import re
from collections import defaultdict
import UnityPy

EMPTY = (None, '', 'none', 'common_empty')
EVENTS = {'ON_BUFF_START': 'start', 'ON_BUFF_TRIGGER': 'trigger', 'ON_BUFF_FINISH': 'end'}
HOLDER = ('TARGET', 'BUFF_OWNER')
component = lambda pair: getattr(pair, 'component', pair)
named = lambda value: value.lower() if value not in EMPTY else None

def effect_names(entry):
    """The effects of one entry of a `_castEffects` list: a single one, or one for each way the unit may face (up, right, down, left)."""
    names = [named(n) for n in entry['_effects']]
    if entry['_directionType'] == 0 or len(names) < 4: return next((n for n in names if n), None)
    side = names[1] or names[3] or names[2] or names[0]
    names = [n or side for n in names[:4]]
    return names[0] if len(set(names)) == 1 else names
def ability_acts(t):
    """What one ability plays: `cast` on whoever uses it (`late` ones as it strikes, not as it starts) and `hit` on its targets."""
    lists = lambda key: [e for e in t.get(key) or [] if isinstance(e, dict) and '_effects' in e]
    cast = [{'n': n, **({'late': 1} if e['_startEvent'] in (4, 5, 6) else {})} for e in lists('_castEffects') if (n := effect_names(e))]
    hit = [n for e in lists('_hitEffects') if (n := next(filter(None, map(named, e['_effects'])), None))]
    return {k: v for k, v in (('cast', cast), ('hit', hit)) if v}
def main_hits(t):
    """Those of its `hit` that show only on the one it is aimed at."""
    return [n for e in t.get('_hitEffects') or [] if isinstance(e, dict) and e.get('_playOnlyIfInputTarget') for n in map(named, e.get('_effects') or []) if n]

def places(go, here=''):
    """Every (place, behaviours) of a prefab, the root first."""
    found, below = [], []
    for c in go.m_Component:
        c = component(c).deref()
        if c.type.name == 'MonoBehaviour': found.append(c.read_typetree())
        elif c.type.name in ('Transform', 'RectTransform'): below = [x.read().m_GameObject.read() for x in c.read().m_Children]
    yield here, found
    for child in below: yield from places(child, f'{here}/{child.m_Name}')

def dicts(value):
    if isinstance(value, dict):
        yield value
        for v in value.values(): yield from dicts(v)
    elif isinstance(value, list):
        for v in value: yield from dicts(v)

def buff_effects(templates):
    """{buff name: what its template plays}, and every buff a template creates with an effect of its own."""
    plays, made, stops = {}, defaultdict(list), {}
    for key, template in templates.items():
        entry = {}
        for event, actions in (template.get('eventToActions') or {}).items():
            # What hangs on a condition is not certain: only the actions that always run count.
            for action in filter(None, actions or []):
                if event in EVENTS and str(action.get('$type', '')).split('+')[-1].startswith('CreateEffect') and action.get('_targetType') in HOLDER and named(action.get('_effectKey')):
                    entry.setdefault(EVENTS[event], []).append(named(action['_effectKey']))
            if event == 'ON_BUFF_START':
                for action in filter(None, actions or []):
                    if str(action.get('$type', '')).split('+')[-1].startswith('FinishBuffsById') and action.get('_targetType') in HOLDER: stops.setdefault(key, []).extend([k for k in [action.get('_buffKey'), *(action.get('_buffKeys') or [])] if k])
            for d in dicts(actions):
                if d.get('buffKey') and named(d.get('overrideEffectKey')): made[key].append((d['buffKey'], named(d['overrideEffectKey'])))
        if named(template.get('effectKey')): entry['show'] = named(template['effectKey'])
        if entry: plays[key] = entry
    return plays, made, stops

def read_kit(asset):
    """One enemy, with its buffs as [name, template, effect or None]."""
    kit = {'poses': {}, 'wears': {}, 'casts': {}, 'shots': {}}; clips, buffs, body = {}, [], False
    everything = list(places(asset.read())); root = everything[0][1]
    for t in root:
        if '_alwaysHideHp' not in t: continue
        if t['_alwaysHideHp']: kit['noGauge'] = 1
        for slot, key in (('birth', '_startEffect'), ('death', '_deadEffect')):
            if named(t.get(key)): kit[slot] = named(t[key])
            elif t.get(key) == 'common_empty': kit[slot] = 0
    for _, found in everything:
        for t in found:
            if '_animations' not in t or '_spineScale' not in t: continue
            body = True
            for a in t['_animations']: clips[a['animKey']] = (a['animName'], round(a.get('speed') or 1, 4))
    if not body: kit['bare'] = 1
    clip = lambda key: clips.get(key, (key, 1))[0]; rate = lambda key: clips.get(key, (key, 1))[1]
    for here, found in everything:
        parts = here.split('/')[1:]; mode = parts[1] if len(parts) > 1 and parts[0] == 'Modes' else None; cast = {}
        for t in found:
            for d in dicts(t):
                if d.get('buffKey') and 'overrideEffectKey' in d: buffs.append([d['buffKey'], d.get('templateKey') or '', named(d['overrideEffectKey'])])
            if t.get('_projectileKey') not in EMPTY and parts and parts[-1] not in ('Attack', 'Combat'): kit['shots'][parts[-1]] = t['_projectileKey']
            if '_replaceAnimPairs' in t and mode and len(parts) == 2:
                for pair in t['_replaceAnimPairs']: kit['poses'].setdefault(mode, {})[pair['fromAnimKey']] = clip(pair['toAnimKey'])
            if '_timeMode' in t and t.get('_animKey') not in EMPTY and '_animKey' in t: cast['clip'] = t['_animKey']
            if isinstance(t.get('_default'), dict) and t['_default'].get('loopAnim') is not None:
                for slot, key in (('begin', 'beginAnim'), ('loop', 'loopAnim'), ('end', 'endAnim')):
                    if t['_default'].get(key) not in EMPTY: cast[slot] = t['_default'][key]
            acts = ability_acts(t)
            if acts.get('cast'): cast['start'] = cast.get('start', []) + acts['cast']
            if acts.get('hit'):
                main = main_hits(t); cast['hit'] = cast.get('hit', []) + [n for n in acts['hit'] if n not in main]; cast['main'] = cast.get('main', []) + main
            if '_maxRespawnCnt' in t and (rises := [n for n in map(named, t.get('_effects') or []) if n]): kit['reborn'] = rises
            if named(t.get('_effect')) and t.get('_isCameraEffect'): cast.setdefault('camera', []).append(named(t['_effect']))
            # A part of a cast that does nothing but give buffs gives them to the caster, for as long as it casts.
            if '_buffs' in t and all(k == '_buffs' or k.startswith('m_') for k in t) and any('_timeMode' in other for other in found):
                cast.setdefault('wears', []).extend(named(b['overrideEffectKey']) for b in t['_buffs'] if isinstance(b, dict) and named(b.get('overrideEffectKey')) and b.get('lifeTimeType') == 2)
            # A phase gives its enemy these buffs for as long as it lasts. One with a selector or a condition is not certain.
            if mode and '_buffs' in t and not any(k in t for k in ('_runActionOnEvent', '_selectTargetSource', '_maxTarget')) and not (t.get('_checker') or {}).get('m_PathID'):
                for b in t['_buffs']:
                    if isinstance(b, dict) and named(b.get('overrideEffectKey')) and b.get('lifeTimeType') == 2 and b.get('templateKey') in ('empty', ''): kit['wears'].setdefault(mode, []).append(named(b['overrideEffectKey']))
        if not any(k in cast for k in ('clip', 'loop', 'begin')) or parts[-1] in ('Attack', 'Combat'): continue
        rates = {slot: rate(cast[slot]) for slot in ('clip', 'begin', 'loop', 'end') if slot in cast and rate(cast[slot]) != 1}
        entry = {**{k: clip(v) if isinstance(v, str) else v for k, v in cast.items() if v}, **({'rate': rates} if rates else {}), **({'mode': mode} if mode and mode != 'Default' else {})}
        name = parts[-1]
        kit['casts'][f'{mode}:{name}' if name in kit['casts'] and kit['casts'][name] != entry else name] = entry
    return kit, buffs

def bundle_kits(path):
    """[enemy, kit, buffs] of one bundle."""
    return [[key.split('/')[-1][:-7], *read_kit(asset)] for key, asset in UnityPy.load(path).container.items()
            if re.fullmatch(r'enemy_[a-z0-9_]+\.prefab', key.split('/')[-1]) and asset.type.name == 'GameObject']

def join_kits(rows, templates):
    """All kits as one table. A buff that carries different effects on different enemies, or one only sometimes, is left out of
    `buffs` and named in `unclear`: a phase or a cast of its own shows it."""
    plays, made, stops = buff_effects(templates); shows, users = defaultdict(set), defaultdict(set)
    def give(unit, name, effect, seen):
        shows[name].add(effect); users[name].add(unit)
    units = {}
    for unit, kit, buffs in rows:
        pending, seen = [t for _, t, _ in buffs], set()
        for name, template, effect in buffs: give(unit, name, effect, seen)
        while pending:
            template = pending.pop()
            if template in seen: continue
            seen.add(template)
            for name, effect in made.get(template, []): give(unit, name, effect, seen)
        # A buff is usually named as its template; one that is not still plays what the template plays.
        for name, template, _ in buffs:
            if template in plays or template in stops: kit.setdefault('_plays', {})[name] = {**plays.get(template, {}), **({'stops': stops[template]} if template in stops else {})}
        units[unit] = kit
    events = defaultdict(list)
    for kit in units.values():
        for name, entry in kit.pop('_plays', {}).items(): events[name].append(entry)
    buffs, unclear = {}, []
    for name in sorted({*shows, *events}):
        effects = shows.get(name, set()); entry = {}
        if len(effects) == 1 and None not in effects: entry['show'] = next(iter(effects))
        elif len(effects - {None}): unclear.append(name)
        if events.get(name) and all(e == events[name][0] for e in events[name]): entry = {**events[name][0], **entry}
        if entry: buffs[name] = entry
    for entry in buffs.values():
        if 'stops' in entry: entry['stops'] = [buffs[k]['show'] for k in entry['stops'] if 'show' in buffs.get(k, {})]
        if not entry.get('stops', 1): del entry['stops']
    buffs = {k: v for k, v in buffs.items() if v}
    for unit, kit in units.items():
        kit['buffs'] = sorted(n for n in users if unit in users[n] and n in buffs)
        for part in ('poses', 'wears', 'casts', 'shots', 'buffs'):
            if not kit[part]: del kit[part]
    return {'units': units, 'buffs': buffs, 'unclear': unclear}

def kit_effects(kits):
    """Every effect the kits name and the simulator can draw."""
    names = {n for b in kits['buffs'].values() for v in b.values() for n in ([v] if isinstance(v, str) else v)}
    for kit in kits['units'].values(): names |= {kit[k] for k in ('birth', 'death') if kit.get(k)} | set(kit.get('reborn', [])) | {n for m in [*kit.get('wears', {}).values(), *(c.get('wears', []) for c in kit.get('casts', {}).values())] for n in m}
    return names

def kit_shots(kits): return {key for kit in kits['units'].values() for key in kit.get('shots', {}).values()}

def finish_kits(kits, effects, projectiles):
    """The table as the simulator loads it, without the effects that are not among `effects`: those are named in `missing`."""
    missing = kit_effects(kits) - set(effects); keep = lambda v: (v if v not in missing else None) if isinstance(v, str) else [n for n in v if n not in missing]
    buffs = {name: kept for name, entry in kits['buffs'].items() if (kept := {k: v for k, v in ((k, keep(v)) for k, v in entry.items()) if v})}
    units = {}
    for unit, kit in kits['units'].items():
        kit = {k: v for k, v in kit.items() if k not in ('birth', 'death') or v not in missing}
        if 'reborn' in kit: kit['reborn'] = keep(kit['reborn'])
        kit['shots'] = {k: v for k, v in kit.get('shots', {}).items() if v in projectiles}
        kit['casts'] = {name: {k: v for k, v in {**cast, 'wears': keep(cast.get('wears', [])), 'hit': keep(cast.get('hit', [])), 'main': keep(cast.get('main', [])), 'start': [e for e in cast.get('start', []) if all(n in effects for n in ([e['n']] if isinstance(e['n'], str) else e['n']))]}.items() if v} for name, cast in kit.get('casts', {}).items()}
        kit['wears'] = {mode: kept for mode, names in kit.get('wears', {}).items() if (kept := keep(names))}; kit['buffs'] = [n for n in kit.get('buffs', []) if n in buffs]
        units[unit] = {k: v for k, v in kit.items() if v or k in ('birth', 'death')}
    first = lambda unit: re.sub(r'_\d$', '', unit)
    # A later form that differs from the first keeps its own entry, even an empty one.
    units = {u: k for u, k in sorted(units.items()) if (k != units[first(u)] if first(u) != u and first(u) in units else k)}
    return {'units': units, 'buffs': buffs, **({'unclear': kits['unclear']} if kits['unclear'] else {}), **({'missing': sorted(missing)} if missing else {})}
