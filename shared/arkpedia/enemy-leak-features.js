// SPDX-License-Identifier: GPL-3.0-or-later
// Chapter 17: enemies that only react to a Leak Source (PRTS 泄漏源, `enemy_10211_murad`). Each has an ability named
// `MuradPollut`, which the Leak Source's ray runs on a non-character unit it hits ("affected by a Leak Source").
// Runtime: server/sim/content/arkpedia-enemy-leak.js.
//
// - Experimental Sample F-009 `enemy_10201_muinf` (and its `_2` form): `enemy_muinf_t`, HealViaMaxHpRatio on itself,
//   `MuradPollut.hp_ratio` (0.2) of its max HP.
// - Experimental Sample R-044 `enemy_10202_mubow` (and `_2`): `enemy_mubow_t` switches it to mode 1 (S1), whose attack is
//   the same shot dealing Arts damage (`projectile_enemy_mubow_magic`); at that attack `enemy_mubow_switch_back` puts it
//   back in its default mode and restarts the attack's cooldown.
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const type = a => a?.$type?.split('+')[1]?.split(',')[0] ?? a?.$type;
const types = list => (list ?? []).map(type).join();
export const LEAK_HEALERS = Object.freeze(['enemy_10201_muinf', 'enemy_10201_muinf_2']);
export const LEAK_SHOOTERS = Object.freeze(['enemy_10202_mubow', 'enemy_10202_mubow_2']);
const HEAL_TEXT = '受到<泄漏源>的影响时，回复一定生命值', SHOT_TEXT = '受到<泄漏源>的影响后，下一次攻击造成法术伤害';
export const isLeakHealer = r => LEAK_HEALERS.includes(r?.prefabKey) && r.key === r.prefabKey;
export const isLeakShooter = r => LEAK_SHOOTERS.includes(r?.prefabKey) && r.key === r.prefabKey;
const reaction = (n, name = 'MuradPollut') => (n?.[name] ?? []).find(c => c._buffs?.length)?._buffs ?? [];

export function leakHealerNative(r, n) {
  if (!isLeakHealer(r) || r.applyWay !== 'MELEE' || r.stats.motion !== 'WALK' || r.stats.dmgType !== 'phys' || r.skills.length
    || !same(Object.keys(r.talents.bb), ['MuradPollut.hp_ratio']) || !(r.talents.bb['MuradPollut.hp_ratio'] > 0) || !(r.talents.bb['MuradPollut.hp_ratio'] <= 1)
    || Object.keys(r.talents.bbStr ?? {}).length || !same(r.abilities.map(a => a.text), [HEAL_TEXT])) return false;
  const root = n?.[r.prefabKey]?.find(c => '_modes' in c), heal = n?.$template?.('enemy_muinf_t')?.eventToActions;
  const buffs = reaction(n);
  return root?._modes?.length === 1 && root._sideTypeIndex === 1
    && same(buffs.map(b => [b.buffKey, b.templateKey, b.lifeTimeType]), [['enemy_muinf_t', 'enemy_muinf_t', 0]])
    && same(Object.keys(heal ?? {}), ['ON_BUFF_START']) && types(heal.ON_BUFF_START) === 'HealViaMaxHpRatio,CreateEffect'
    && heal.ON_BUFF_START[0]._healTarget === 'BUFF_OWNER';
}

export function leakShooterNative(r, n) {
  if (!isLeakShooter(r) || r.applyWay !== 'RANGED' || r.stats.motion !== 'WALK' || r.stats.dmgType !== 'phys' || !same(r.stats.dmgTypes, ['phys', 'arts'])
    || r.skills.length || Object.keys(r.talents.bb).length || Object.keys(r.talents.bbStr ?? {}).length
    || !same(r.abilities.map(a => a.text), [SHOT_TEXT])) return false;
  const ref = x => n?.$ref?.(x), root = n?.[r.prefabKey]?.find(c => '_modes' in c), [m0, m1] = (root?._modes ?? []).map(ref);
  const plain = ref(m0?._attack), arts = ref(m1?._attack), buffs = reaction(n);
  const back = n?.$template?.('enemy_mubow_switch_back')?.eventToActions, to = n?.$template?.('switch_mode_no_restore')?.eventToActions;
  const shot = a => a?._animKey === 'Attack' && a._atkScale === 1 && !a._additionalTimes && (a._activeBuffs ?? []).length === 0;
  return root?._modes?.length === 2 && root._sideTypeIndex === 1 && !!m0 && !!m1
    && shot(plain) && plain._damageType === 1 && plain._projectileKey === 'projectile_enemy_mubow' && ref(m0._combat) === plain
    && shot(arts) && arts._damageType === 2 && arts._projectileKey === 'projectile_enemy_mubow_magic' && ref(m1._combat) === arts
    && !!n.$projectile?.('projectile_enemy_mubow') && !!n.$projectile?.('projectile_enemy_mubow_magic')
    && same(buffs.map(b => [b.buffKey, b.templateKey, b.lifeTimeType, b.blackboard.map(x => [x.key, x.value])]), [['enemy_mubow_t', 'switch_mode_no_restore', 0, [['mode', 1]]]])
    && types(to?.ON_BUFF_START) === 'SwitchMode' && to.ON_BUFF_START[0]._loadModeFromBlackboard === true
    && same(Object.keys(back ?? {}), ['ON_BUFF_START']) && types(back.ON_BUFF_START) === 'SwitchMode,UpdateAbilityCoolDown'
    && back.ON_BUFF_START[0]._restoreDefault === true && back.ON_BUFF_START[1]._abilityName === 'Attack' && back.ON_BUFF_START[1]._waitFirstPeriod === true;
}

export const LEAK_FEATURES = Object.freeze({
  'talent:MuradPollut': { matchesRecord: isLeakHealer, covers: leakHealerNative, note: 'Experimental Sample F-009: heals when a Leak Source affects it (kind leakHeal)',
    explains: text => text === HEAL_TEXT, ability: r => ({ kind: 'leakHeal', params: () => ({ ratio: r.talents.bb['MuradPollut.hp_ratio'] }) }) },
  [`ability:${SHOT_TEXT}`]: { matchesRecord: isLeakShooter, covers: leakShooterNative, note: 'Experimental Sample R-044: its next attack is Arts after a Leak Source affects it (kind leakArtsShot)',
    nativeClaim: () => ({ active: 1 }), explains: text => text === SHOT_TEXT, ability: () => ({ kind: 'leakArtsShot', params: () => ({}) }) },
});
