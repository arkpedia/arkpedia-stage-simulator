#!/usr/bin/env python3
# SPDX-License-Identifier: GPL-3.0-or-later
"""How the client presents each enemy: the poses of its phases, the clips of its casts and the effects its buffs carry.

Read from the enemy prefabs and the buff templates alone, for every enemy; nothing here names one. export-shot-effects.py
puts the result into its manifest as `kits`, with the effects themselves, and shared/arkpedia/enemy-kits.js plays it: a
behaviour says by the client's own names which phase an enemy is in, what it casts and which buffs it holds, and the pose
and the effects follow from that.

A kit: { units, buffs }.
  units[enemy] (one that equals its first form, without the _2, is left out):
    `entrance`: the clip it comes onto the board with; `bare`: it has no body; `noGauge`: its health is never shown;
    `birth` and `death`: its own effects in place of the usual ones, 0 where it has none at all;
    `poses[phase]`: { Idle, Move, ... }, the clip that stands in for each;
    `rates[phase]`: how fast those clips play where that is not 1; `first`, the phase it starts in where that is not `Default`;
    `wears[phase]`: effects it shows for as long as it is in that phase, `*` in any;
    `strikes[phase]` (`*` in any): its usual attack: `cast` on itself, `target` on whom it aims at as it begins, `hit` on whom it
      strikes, `groups` the same for each blow of one attack in turn; `near…` those of the attack at whom it blocks;
    `casts[ability]`: `clip`, or `begin`, `loop` and `end` of a channel, or none of them where it only shows effects; `rate` of those that do not play at 1; `mode`, the
      phase it belongs to; `start`, effects on the caster (`late` ones as it strikes, `end` ones as it is over), `target`, those on whom it aims at as it begins, `hit`, on whom it strikes, and `main`, on the one it is aimed at besides; `wears`, effects it shows meanwhile; `camera`, effects fixed to the camera, which are listed but not drawn;
    `reborn`: effects as it rises again, `rebornIn[phase]` where they depend on the phase it rises in; `deaths[phase]`: likewise its death;
    `shots[ability]`: the projectile that an ability other than its usual attack sends out;
    `buffs`: the names of its buffs that carry an effect; `shows[name]`: what one shows on this enemy, 0 for nothing, where that differs from enemy to enemy.
  buffs[name]: `show` for as long as it lasts, `start`, `trigger` and `end` once, all on whoever holds it; `stops`, the
    effects of buffs that it ends as it starts.
Clips for one way of facing alone, and what a prefab switches by its body (`/Graphic`), are not read.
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
def enemy_acts(t):
    """The same for an enemy, with `end` for what starts as the ability is over, `target` on whom it aims at, and `groups`, one list for each blow of an attack."""
    first = lambda e: next(filter(None, map(named, e.get('_effects') or [])), None); entries = lambda key: [e for e in t.get(key) or [] if isinstance(e, dict)]
    when = lambda e: {'late': 1} if e.get('_startEvent') in (4, 5, 6) else {'end': 1} if e.get('_startEvent') == 3 else {}
    acts = ability_acts(t)
    if acts.get('cast'): acts['cast'] = [{'n': n, **when(e)} for e in entries('_castEffects') if (n := effect_names(e))]
    target = [{'n': n, **when(e)} for key in ('_castTargetEffects', '_inputTargetEffects') for e in entries(key) if (n := first(e))]
    groups = [[n for e in g.get('effects') or [] if (n := first(e))] for g in entries('_hitGroups')]
    return {**acts, **({'target': target} if target else {}), **({'groups': groups} if any(groups) else {})}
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
    """{buff name: what its template plays}, every buff a template creates with an effect of its own, and what may end early:
    the buffs that something takes away by name (`ended`) and the templates that end themselves (`spent`: a shield that breaks)."""
    plays, made, stops, given, ended, spent = {}, defaultdict(list), {}, set(), set(), set()
    for key, template in templates.items():
        entry = {}
        for event, actions in (template.get('eventToActions') or {}).items():
            # What hangs on a condition is not certain: only the actions that always run count.
            for action in filter(None, actions or []):
                kind = str(action.get('$type', '')).split('+')[-1].split(',')[0]
                if re.match(r'(Check|If|Filter|Is[A-Z]|Random)', kind): break
                if event not in EVENTS or not kind.startswith('CreateEffect') or action.get('_targetType') not in HOLDER: continue
                if named(action.get('_effectKey')): entry.setdefault(EVENTS[event], []).append(named(action['_effectKey']))
                # One without a name of its own takes it from the `effect` of the buff.
                elif event == 'ON_BUFF_START': given.add(key)
            if event == 'ON_BUFF_START':
                for action in filter(None, actions or []):
                    if str(action.get('$type', '')).split('+')[-1].startswith('FinishBuffsById') and action.get('_targetType') in HOLDER: stops.setdefault(key, []).extend([k for k in [action.get('_buffKey'), *(action.get('_buffKeys') or [])] if k])
            for d in dicts(actions):
                if 'FinishBuff' in str(d.get('$type', '')): ended.update(k for k in [d.get('_buffKey'), *(d.get('_buffKeys') or [])] if isinstance(k, str) and k)
                if '+FinishBuff,' in str(d.get('$type', '')): spent.add(key)
                if d.get('buffKey') and named(d.get('overrideEffectKey')): made[key].append((d['buffKey'], named(d['overrideEffectKey'])))
        if named(template.get('effectKey')): entry['show'] = named(template['effectKey'])
        if entry: plays[key] = entry
    return plays, made, stops, given, ended, spent

def read_kit(asset):
    """One enemy, with its buffs as [name, template, effect or None, the `effect` it brings along]."""
    kit = {'poses': {}, 'rates': {}, 'wears': {}, 'strikes': {}, 'casts': {}, 'shots': {}, 'deaths': {}, 'rebornIn': {}}; clips, buffs, body, swaps = {}, [], False, {}
    everything = list(places(asset.read())); root = everything[0][1]
    for t in root:
        if '_alwaysHideHp' not in t: continue
        if t['_alwaysHideHp']: kit['noGauge'] = 1
        for slot, key in (('birth', '_startEffect'), ('death', '_deadEffect')):
            if named(t.get(key)): kit[slot] = named(t[key])
            elif t.get(key) == 'common_empty': kit[slot] = 0
        if always := [n for n in map(named, t.get('_basicEffects') or []) if n]: kit['wears']['*'] = always
    for _, found in everything:
        for t in found:
            if '_animations' not in t or '_spineScale' not in t: continue
            body = True
            for a in t['_animations']: clips[a['animKey']] = (a['animName'], round(a.get('speed') or 1, 4))
    if not body: kit['bare'] = 1
    if come := next((clips[key][0] for key in ('Born', 'Start') if key in clips), None): kit['entrance'] = come
    clip = lambda key: clips.get(key, (key, 1))[0]; rate = lambda key: clips.get(key, (key, 1))[1]
    mode_of = lambda parts: parts[1] if len(parts) > 1 and parts[0] in ('Modes', 'Mode') else None
    modes = [mode_of(here.split('/')[1:]) for here, _ in everything]; first = next((m for m in modes if m), None)
    if first not in (None, 'Default'): kit['first'] = first
    for here, found in everything:
        parts = here.split('/')[1:]
        for t in found:
            if mode_of(parts) and len(parts) == 2: swaps.setdefault(parts[1], {}).update((p['fromAnimKey'], p['toAnimKey']) for p in t.get('_replaceAnimPairs') or [])
    def wear(mode, names):
        for n in names:
            if n not in kit['wears'].setdefault(mode, []): kit['wears'][mode].append(n)
    for here, found in everything:
        parts = here.split('/')[1:]; mode = mode_of(parts); cast = {}; usual = bool(parts) and parts[-1] in ('Attack', 'Combat') and 'Skills' not in parts
        swap = lambda key: swaps.get(mode, {}).get(key, key)
        for t in found:
            for d in dicts(t):
                if d.get('buffKey') and 'overrideEffectKey' in d: buffs.append([d['buffKey'], d.get('templateKey') or '', named(d['overrideEffectKey']), next((named(b.get('valueStr')) for b in d.get('blackboard') or [] if isinstance(b, dict) and b.get('key') == 'effect'), None)])
            if t.get('_projectileKey') not in EMPTY and parts and parts[-1] not in ('Attack', 'Combat'): kit['shots'][parts[-1]] = t['_projectileKey']
            if '_replaceAnimPairs' in t and mode and len(parts) == 2:
                for pair in t['_replaceAnimPairs']:
                    kit['poses'].setdefault(mode, {})[pair['fromAnimKey']] = clip(pair['toAnimKey'])
                    if rate(pair['toAnimKey']) != 1: kit['rates'].setdefault(mode, {})[pair['fromAnimKey']] = rate(pair['toAnimKey'])
            if mode and len(parts) == 2 and named(t.get('_overrideDeadEffect')): kit['deaths'][mode] = named(t['_overrideDeadEffect'])
            if '_timeMode' in t and t.get('_animKey') not in EMPTY and '_animKey' in t: cast['clip'] = t['_animKey']
            if isinstance(t.get('_default'), dict) and t['_default'].get('loopAnim') is not None:
                for slot, key in (('begin', 'beginAnim'), ('loop', 'loopAnim'), ('end', 'endAnim')):
                    if t['_default'].get(key) not in EMPTY: cast[slot] = t['_default'][key]
            for slot, key in (('begin', '_beginAnim'), ('loop', '_oneshotAnim'), ('end', '_endAnim')):
                if isinstance(t.get(key), str) and t[key] not in EMPTY: cast[slot] = t[key]
            attached = [n for e in t.get('_attachEffects') or [] if isinstance(e, dict) for n in map(named, e.get('_effects') or []) if n]
            if attached: wear(mode or '*', attached)
            acts = enemy_acts(t)
            if usual:
                near = parts[-1] == 'Combat'; row = kit['strikes'].setdefault(mode or '*', {})
                for k, v in acts.items(): row.setdefault('near' + k.capitalize() if near else k, []).extend(v)
                continue
            if acts.get('target'): cast['target'] = cast.get('target', []) + acts['target']
            if acts.get('groups'): cast['hit'] = cast.get('hit', []) + [n for g in acts['groups'] for n in g]
            if acts.get('cast'): cast['start'] = cast.get('start', []) + acts['cast']
            if acts.get('hit'):
                main = main_hits(t); cast['hit'] = cast.get('hit', []) + [n for n in acts['hit'] if n not in main]; cast['main'] = cast.get('main', []) + main
            if '_maxRespawnCnt' in t and (rises := [n for n in map(named, t.get('_effects') or []) if n]): kit['reborn'] = rises
            for preset in t.get('_extraRebornDataPresets') or []:
                at = [m for m in dict.fromkeys(modes) if m]; risen = [n for n in map(named, preset.get('effects') or []) if n]
                if risen and 0 <= preset.get('modeIndex', -1) < len(at): kit['rebornIn'][at[preset['modeIndex']]] = risen
            if named(t.get('_effect')) and t.get('_isCameraEffect'): cast.setdefault('camera', []).append(named(t['_effect']))
            # A part of a cast that does nothing but give buffs gives them to the caster, for as long as it casts.
            if '_buffs' in t and all(k == '_buffs' or k.startswith('m_') for k in t) and any('_timeMode' in other for other in found):
                cast.setdefault('wears', []).extend(named(b['overrideEffectKey']) for b in t['_buffs'] if isinstance(b, dict) and named(b.get('overrideEffectKey')) and b.get('lifeTimeType') == 2)
            # A phase gives its enemy these buffs for as long as it lasts. One with a selector or a condition is not certain.
            # Outside the phases only the plain passive ability, one that has neither a condition nor targets, gives them for good.
            passive = '_buffs' in t and {k for k in t if k.startswith('_')} - {'_metadata', '_interruptAbilityOnDetach', '_attachPassiveBuffsOnDummy', '_buffs'} == {'_forceAsDmgOrHealAbility', '_ignoreIfOwnerDead', '_selector'} and not t['_selector'].get('m_PathID')
            sure = '_buffs' in t and not any(k in t for k in ('_runActionOnEvent', '_selectTargetSource', '_maxTarget')) and not (t.get('_checker') or {}).get('m_PathID')
            if passive and not mode and not any('_timeMode' in other for other in found):
                kit.setdefault('_always', []).extend([b['buffKey'], b.get('templateKey') or '', named(b['overrideEffectKey'])] for b in t['_buffs'] if isinstance(b, dict) and named(b.get('overrideEffectKey')) and b.get('lifeTimeType') == 2)
            if sure and mode:
                wear(mode, [named(b['overrideEffectKey']) for b in t['_buffs'] if isinstance(b, dict) and named(b.get('overrideEffectKey')) and b.get('lifeTimeType') == 2 and b.get('templateKey') in ('empty', '')])
        # One without a clip of its own counts for what it shows.
        if usual or not parts or not any(cast.get(k) for k in ('clip', 'loop', 'begin', 'start', 'target', 'hit', 'main')): continue
        for slot in ('clip', 'begin', 'loop', 'end'):
            if slot in cast: cast[slot] = swap(cast[slot])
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
    plays, made, stops, given, ended, spent = buff_effects(templates); shows, users, own = defaultdict(set), defaultdict(set), defaultdict(lambda: defaultdict(set))
    def give(unit, name, effect, seen):
        shows[name].add(effect); users[name].add(unit); own[unit][name].add(effect)
    units = {}
    for unit, kit, buffs in rows:
        pending, seen = [t for _, t, _, _ in buffs], set()
        for name, template, effect, brought in buffs:
            give(unit, name, effect, seen)
            if brought and template in given and 'birth' not in kit: kit['birth'] = brought
        while pending:
            template = pending.pop()
            if template in seen: continue
            seen.add(template)
            for name, effect in made.get(template, []): give(unit, name, effect, seen)
        # A buff is usually named as its template; one that is not still plays what the template plays.
        for name, template, *_ in buffs:
            if template in plays or template in stops: kit.setdefault('_plays', {})[name] = {**plays.get(template, {}), **({'stops': stops[template]} if template in stops else {})}
        # One that something may take away, or that ends itself, is shown for as long as a behaviour says that its buff is held.
        always = [n for name, template, n in kit.pop('_always', []) if name not in ended and template not in spent]
        if always: kit['wears']['*'] = list(dict.fromkeys([*kit['wears'].get('*', []), *always]))
        units[unit] = kit
    events, players = defaultdict(list), defaultdict(set)
    for unit, kit in units.items():
        for name, entry in kit.pop('_plays', {}).items(): events[name].append(entry); players[name].add(unit)
    buffs, unclear = {}, []
    for name in sorted({*shows, *events}):
        effects = shows.get(name, set()); entry = {}
        if len(effects) == 1 and None not in effects: entry['show'] = next(iter(effects))
        elif len(effects - {None}):
            # It differs from enemy to enemy: each has its own, unless even one enemy has several.
            sure = [(unit, own[unit][name]) for unit in users[name]]
            if any(len(found) > 1 for _, found in sure): unclear.append(name)
            for unit, found in sure:
                if len(found) == 1: units[unit].setdefault('shows', {})[name] = next(iter(found)) or 0
        if events.get(name) and all(e == events[name][0] for e in events[name]): entry = {**events[name][0], **entry}
        if entry: buffs[name] = entry
        # An enemy that gives the same name to a buff which plays nothing shows nothing.
        if name in events:
            for unit in users[name] - players[name]: units[unit].setdefault('shows', {}).setdefault(name, 0)
    for entry in buffs.values():
        if 'stops' in entry: entry['stops'] = [buffs[k]['show'] for k in entry['stops'] if 'show' in buffs.get(k, {})]
        if not entry.get('stops', 1): del entry['stops']
    buffs = {k: v for k, v in buffs.items() if v}
    for unit, kit in units.items():
        kit['buffs'] = sorted(n for n in users if unit in users[n] and n in buffs)
        kit['strikes'] = {mode: row for mode, row in kit['strikes'].items() if row}
        for part in ('poses', 'rates', 'wears', 'strikes', 'casts', 'shots', 'deaths', 'rebornIn', 'buffs'):
            if not kit[part]: del kit[part]
    return {'units': units, 'buffs': buffs, 'unclear': unclear}

names_in = lambda entry: [entry] if isinstance(entry, str) else names_in(entry['n']) if isinstance(entry, dict) else [n for e in entry for n in names_in(e)]
def with_effects(kit, keep):
    """The kit with only those entries (a name, or { n }) of its lists of effects that `keep` lets through."""
    kept = lambda entries: [e for e in entries if keep(e)]; by_phase = lambda row: {mode: found for mode, names in row.items() if (found := kept(names))}
    acts = lambda row: {k: found for k, v in row.items() if (found := [kept(g) for g in v] if k in ('groups', 'nearGroups') else kept(v) if k in EFFECT_LISTS else v)}
    kit = {k: v for k, v in kit.items() if k not in ('birth', 'death') or not v or keep(v)}
    for part, make in (('reborn', kept), ('wears', by_phase), ('rebornIn', by_phase), ('deaths', lambda row: {m: n for m, n in row.items() if keep(n)}), ('shows', lambda row: {m: n for m, n in row.items() if not n or keep(n)}),
                       ('strikes', lambda row: {m: a for m, r in row.items() if (a := acts(r))}), ('casts', lambda row: {name: acts(cast) for name, cast in row.items()})):
        if part in kit: kit[part] = make(kit[part])
    return {k: v for k, v in kit.items() if v or k in ('birth', 'death')}
EFFECT_LISTS = {'cast', 'start', 'target', 'hit', 'main', 'wears', 'nearCast', 'nearTarget', 'nearHit'}
def kit_effects(kits):
    """Every effect the kits name and the simulator can draw."""
    names = {n for b in kits['buffs'].values() for v in b.values() for n in names_in(v)}
    for kit in kits['units'].values(): with_effects(kit, lambda entry: names.update(names_in(entry)) or True)
    return names

def kit_shots(kits): return {key for kit in kits['units'].values() for key in kit.get('shots', {}).values()}

def finish_kits(kits, effects, projectiles):
    """The table as the simulator loads it, without the effects that are not among `effects`: those are named in `missing`."""
    missing = kit_effects(kits) - set(effects); here = lambda entry: not missing.intersection(names_in(entry))
    keep = lambda v: (v if here(v) else None) if isinstance(v, str) else [n for n in v if here(n)]
    buffs = {name: kept for name, entry in kits['buffs'].items() if (kept := {k: v for k, v in ((k, keep(v)) for k, v in entry.items()) if v})}
    units = {}
    for unit, kit in kits['units'].items():
        kit = with_effects(kit, here)
        for part, among in (('shots', projectiles), ('buffs', buffs)):
            if part in kit: kit[part] = {k: v for k, v in kit[part].items() if v in among} if part == 'shots' else [n for n in kit[part] if n in among]
        units[unit] = {k: v for k, v in kit.items() if v or k in ('birth', 'death')}
    first = lambda unit: re.sub(r'_\d$', '', unit)
    # A later form that differs from the first keeps its own entry, even an empty one.
    units = {u: k for u, k in sorted(units.items()) if (k != units[first(u)] if first(u) != u and first(u) in units else k)}
    return {'units': units, 'buffs': buffs, **({'unclear': kits['unclear']} if kits['unclear'] else {}), **({'missing': sorted(missing)} if missing else {})}
