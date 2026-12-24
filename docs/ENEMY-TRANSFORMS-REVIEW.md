# Enemies that turn into something else

Two kinds in `server/sim/content/arkpedia-enemy-transforms.js`, with their numbers in
`shared/arkpedia/enemy-transform-features.js`. Read from the pinned Global prefabs (client 26-12-16-05-34-31_3914a8), their
clocks in `data/arkpedia-enemy-clock-source.json`, and the buff templates. Tests: `test/arkpedia-enemy-transforms.test.js`.

## Decode Basis (`decodeBasis`: enemy_10081_mpplai, _2; chapter 15)

**As it comes** (`Default`) it cancels every hit (`enemy_mpplai_passive_p0`, ON_TAKE_DAMAGE: CancelModifier) and counts it: a
Physical one to `Passive.phy_max_count`, otherwise an Arts one to `Passive.magic_max_count`. Damage over time counts, since the
filter's flags are off. True damage is cancelled and not counted. It has no attack.

**It changes once**, by whichever comes first: enough Physical hits (`ChangeToB`), enough Arts hits (`ChangeToD`), or being
blocked (`ChangeToC`). Each cast has `_preDelay` 2.0. For that time it holds `enemy_mpplai_passive_p0[inv]` (INVINCIBLE).

| Phase | Passive | What it is |
| --- | --- | --- |
| `ModeB` | `Mode_Fuchou_Passive` | Strikes who blocks it, Physical. At half its HP or less (`_maxHpRatio` .5, inclusive) it has `Mode_Fuchou_Anger.atk` more ATK |
| `MoveC` | `Mode_Youling_Passive` | Cannot be blocked and does not attack |
| `ModeD` | `Mode_Shushi_Passive` | Arts at two ground targets in range (`_maxNum` 2, `_targetMotion` 1) |

The values of a passive are **added** to the enemy's own stats (attribute modifiers of type ADDITION). Before 2026-12-24 the
simulator took them for the new stats themselves, which gave a negative speed and no HP, and had two phases swapped.

Its immunities in `Default` are the prefab's numbers 0, 25, 23, 33 and 16. PRTS names them: stun, levitate, sleep, fear, freeze.
[inference: which number is which.]

The Blood Amber (`enemy_1367_dseed`) has a talent of the same name without any of these values. It only stands there.

## Tombkeeper Grotesque (`stoneRevive`: enemy_1172_dugago, _2; chapter 9)

- **On foot** (`Walk`) its attack selects who blocks it.
- **The first knock-out** makes it a statue (`Stone`) for `stone.duration` seconds, with `stone.def` and
  `stone.magic_resistance` more. It neither moves nor attacks.
- **The statue's HP** is full [inference: `_hpRechargeRatio` .2 on the rebirth does not set the HP, as with the bosses reviewed
  before]. Nothing heals it afterwards. What is lost as a statue stays lost.
- **Then** `Born2Fly` plays `Start` (.667 s). It is airborne, shoots Arts at ground units, and keeps the route of a ground enemy
  (`ChangeEnemyRouteMotionMode` WALK).
- **It rises once.** One that falls to a Tattered Pillar on foot does not rise at all (`enemy_dugago_t[attack_by_dupilr]` switches
  to `NoReborn` before the HP reaches zero).

Before 2026-12-24 it got its HP back every ten seconds, attacked at range on foot, could be hit as a ground enemy after rising,
and rose again after a pillar.
