# Native attack release clocks

Research date: 2026-12-07. Applies to native combat (`nativeCombat: true`, the
mode the Arkpedia page runs). Legacy combat keeps its immediate release.

## Client rule

Normal attacks are `AbstractAnimatedAbility`s. When the attack time changes,
`UpdatePlaybackSpeed` (`0x180c1e8f0`, EN `GameAssembly.dll` SHA-256
`496be6f7…8a26`) scales the attack clip to it:

```text
D' = clipDuration / animSlowDown
scale = max(0.1, attackTime / D')                         (m_animScale)
if _maxAnimScale >= 0:
    scale = min(scale, _maxAnimScale)                     (no slow-down)
    scale = min(scale, min(4, _maxAnimScale / animSlowDown)) (slow-down active)
```

`0.1` and `4.0` are the float constants at `0x1862c9f98` and `0x1862cb7a0`.
An ability with `_waitForAttackEvent` releases its damage at the clip's
`OnAttack` event, so the hit lands `hit × scale` after the swing starts. The
cooldown runs from the swing start; the cadence between hits is unchanged.

`_maxAnimScale` is a per-ability prefab field. In the decoded charpacks the
default attack uses 1.0 (223 operators), -1 (no cap, 71), 2.0 (29), 1.1 (22)
and a few others.

## Data

* `data/arkpedia-operator-attack-clocks.json`
  (`tools/arkpedia/extract-operator-attack-clocks.py --prefabs <REA prefab bundles>`):
  the ability the character's `Default` holder names as `_attack`, its clip
  from the pinned front Spine model. 332 operators; 119 are skipped (multi-hit
  clips, pre-delay timed abilities, custom ability classes, missing models).
* `data/arkpedia-enemy-attack-clocks.json`
  (`tools/arkpedia/extract-enemy-attack-clocks.mjs`): each enemy prefab's
  default mode `_combat` (used while blocked) and `_attack` (ranged) abilities.
  703 prefabs (including 186 enriched from SHA-256-verified pinned SD skeletons).

Only abilities that wait for a single `OnAttack` event, have no pre-delay and
use the default time mode are kept.

## Deployment (born) state

`Character.States.BornState` (`OnEnter 0x1807e63f0`, `OnTick 0x1807e6640`)
holds a newly deployed character until its deployment clip finishes, or until
`m_overrideBornTime` (`Character +0x4ec`, -1 when unset) runs out. Regular
operators in native combat do not start an attack while
`StandardBattle.isUnitInBornState` (the model's `deploy` role clip, or a
reviewed controller's explicit end) says they are born. Blocking and SP are
not changed by this gate.

## Runtime

* Operators (`content/arkpedia-operator-attack-clock.js`): a regular operator
  whose kit did not time its own attack gets `profile.windup`. Skill attacks
  that replace the attack profile keep their existing release, since they play
  other clips. Reviewed controllers that play their own clip and release the
  hit through `forceAttack` / `launchAttack` (`noAttack`,
  `requiresAcceptedLaunch`; 65 of the clocked operators, e.g. Shu, Mudrock,
  Pepe) get no wind-up: they already waited for the event, and a second delay
  would fall outside their acceptance window and drop the hit.
* Enemies (`ai.js` `attackStand`, `enemyStrikeDelay`): the swing starts when
  the cooldown ends and a target is in reach; the strike follows after the
  wind-up. Stun, fear, disarm or a control epoch change cancel an unreleased
  swing. Reviewed content that sets `def.attackAnim` keeps that clip (with the
  previous implicit cap of 1). `deferHit` and `strikeInReach` attacks still
  strike at once.

## Not covered

* Down/up clip variants (`_downAnimKey`) use the main clip.
* Animation slow-down (`animSlowDown`) is not applied to the clip.
* The `atk` presentation event for enemies is still emitted at the strike,
  not at the swing start.
