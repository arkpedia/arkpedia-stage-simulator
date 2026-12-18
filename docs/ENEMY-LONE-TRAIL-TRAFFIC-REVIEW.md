# Lone Trail traffic units: Traffic Tower and Traffic Officer

`enemy_1332_cbterm[_2]` ('Traffic Tower' Production Model and Prototype) and `enemy_1333_cbbgen[_2]` ('Traffic Officer' and 'Traffic Officer Captain'), which the Tower ejects when it is destroyed.

- **Review:** `shared/arkpedia/enemy-lone-trail-traffic-features.js` pins every component reachable from their abilities, the seven buff templates, both projectile prefabs and the spine clocks (`data/arkpedia-lone-trail-traffic-animations.json`, from `refs/arts/enm_art_13.ab`).
- **Runtime:** `server/sim/content/arkpedia-enemy-lone-trail-traffic.js`. The Officer's Block debuff reuses the City Defender's `cityDefenderBlock`.
- **Tests:** `test/arkpedia-lone-trail-traffic.test.js`.
- **Bodies:** arkpedia-sd-assets commits 8849222a and 756ca6a3.

## Traffic Tower

- **Attack:** a Physical shot (`projectile_enemy_cbterm`: linear, speed 10, 10 s, one hit) from both its Attack and its blocked Combat. The Attack clip lasts 2.5 s with OnAttack at 1.2 s, played at most at 1×.
- **Block:** its root `_blockVolume` is 4, so it takes up four of its blocker's Block slots.
- **DEF and RES loss** (`enemy_cbterm_def_reduce`, not silenceable): each damage instance adds one count (`enemy_cbterm_t_1_cnt`, a stack that holds 100).
  - The two `AttributeModifierWithCertainBuffCount` nodes divide `def` and `magic_resistance` by `_maxCnt` (110; 115 for `_2`) per count, from two counts on (`_useOneAsMinCnt` false). This is the reviewed Arc Screenguard reading.
  - Each count is −50 DEF and −1 RES. At 100 counts that is −5,000 DEF and −100 RES.
  - The `change1..3_stack_cnt` branches (15, 45, 65) only swap visual effects.
- **Ejected Officer** (`enemy_cbterm_summon`, ON_OWNER_KILLED, not silenceable): `SummonEnemiesFollowMyRoute` of `passive.enemy_key`, one unit, 1.1 s after death.
  - The summon is owned by the wave scheduler and placed on a walkable tile where the Tower fell.
  - The Officer follows the Tower's remaining route.
- **Boom** (`projectile_on_killed`): unless the Tower is Silenced, it emits `projectile_enemy_cbterm_boom` at death.
  - The boom is a 1.25 circle that hits ground and aerial operators once each.
  - Damage is Physical SPLASH, `Boom.atk_scale` (2) × ATK, applyWay NONE.

## Traffic Officer

- **Attack:** an ordinary Physical melee (Attack 1.133 s, OnAttack 0.5 s).
- **Invisible** (`enemy_cbbgen_start`, `switch_mode_restart_fsm` to mode 1 'Start'): for `invisible_duration` (4 s; 5 s for the Captain) it is Invisible and has MOVE_SPEED MULTIPLIER `move_speed` (1.1, read as +110%).
  - The Start mode replaces the Move clip with its Start loop. Its Combat is the Default one.
  - When the buff ends, mode 0 is restored.
- **ReduceBlockCnt** (silenceable): the City Defender's `enemy_cbagen_t_debuff` with the same templates and values. Attacks take 1 Block for 3 s, or set Block to 0 on a Gravity Switch. See `docs/ENEMY-CITY-DEFENDER-REVIEW.md`.

## Block volume

The Offender (`_blockVolume` 3), the Traffic Tower and Sandwalker (`enemy_1302_ymtro[_2]`, both `_blockVolume` 4) were read as a gate: the blocker needed N Block but spent one slot. They now take up N slots, the reviewed reading of the root volume (`docs/REACTIVE-ENEMIES-REVIEW.md`), and their admission requires the pinned volume. Gate lines on enemies whose root volume is not in the evidence keep the required-Block reading.

## Inferences

- MOVE_SPEED MULTIPLIER 1.1 is read as +110% (×2.1), the same reading as the Arc Commando's +0.1. The handbook only says "accelerates".
- The Boom fires on death by damage only, as the teapot's does. Its 1.25 circle uses the circle radius without range scaling.
- The Officer appears 1.1 s after death and is rounded to the next simulation step.
- The Start loop is shown while the Officer walks during the buff; attacks use the Attack clip.
- The Tower's effect tiers and the Officer's invisibility effect are not reproduced.
