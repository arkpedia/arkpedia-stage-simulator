# Lone Trail gravity and Planetary Debris review

Lone Trail (act25side, CW) turns gravity on vertical maps. A hidden controller sets the gravity direction. Gravity Switches turn it. Planetary Debris (`enemy_1334_ristar`) rides yellow rails under gravity and when it is hit.

## Evidence

- `data/arkpedia-gravity-source.json`, written by `tools/arkpedia/extract-gravity-source.py` (`--check` verifies it):
  - pinned CN bundles: `pkgrps/btl_pfb_tokens_1.ab` (`trap_121_gractrl`), `battle/prefabs/[uc]skills.ab` (`sktok_gractrl`) and `battle/enm_pfb_13.ab` (`enemy_1334_ristar`, with its trigger `CircleCollider2D` components);
  - the controller's character and skill rows from the pinned CN tables;
  - the 33 buff templates matching `gractrl`, `ristar` or `cstlrs`.
- The disassembled `GravityButtonTile`, `CheckDirection`, `HasTileAlongDirection`, `RistarMove`, `MapUtil.TryGetFarthestTilePositionAlongTheDirection`, `RistarRecordDirection`, `HpNoLessThanCertainPercentModifier`, `RemainingRatioToAttributeModifier` and `UniformRandomTrigger`. String keys were resolved from `global-metadata.dat`.
- arknights.wiki.gg, 'Planetary Debris': confirms the hit range, that it cannot be blocked or shifted, Slow immunity, the 0.6 contact radius, the +100 % start speed and the -128 % slow start.

## Controller (`shared/arkpedia/stage-gravity.js`, `server/sim/content/arkpedia-stage-gravity.js`)

- `trap_121_gractrl` is a hidden token at (0,0). Its facing is the gravity direction.
- `compileGravity` refuses:
  - a second controller, a scheduled one, or one placed anywhere but (0,0);
  - a direction other than UP or DOWN;
  - other than exactly one UP and one DOWN Switch;
  - an unknown Switch blackboard key (`cd_min` / `cd_max` included);
  - the cw-p steering extra (`act25side_extra`);
  - a Ristar other than level 0;
  - a map with both Crossroads and rails, unless the Crossroads Ristar parts pass their review (below).
- **Switch** (`tile_grvtybtn`, every 0.1 s, the `UniformRandomTrigger` default):
  - An operator or token on it presses it when its current Block ≥ `activate_block_cnt` (1). Otherwise a WALK enemy of weight ≥ 3 on it does.
  - The first held Switch sets `button_signal` and turns gravity to its `source_direction`. The other Switch cannot turn it until the first is released.
  - Releasing a Switch never turns gravity back.
  - Each turn adds `trap_gractrl_shake` (3.3 s) and the Ristar slow start.
- **Operators** (every 0.25 s): facing with gravity, ATTACK_SPEED +25; facing against it, -25; facing sideways, nothing (dot product of facing and gravity).
- **Enemies** (every 0.1 s): a WALK enemy whose last walk was with or against gravity gets MOVE_SPEED FINAL_SCALER = mass factor × `move_speed` (1.2 with gravity, 0.6 against).
  - Mass factors, with gravity: 0.9, 1.0, 1.1, 2.0, 2.2 by MASS_LEVEL (≤0 … ≥4). Against gravity: 1.5, 1.1, 1.0, 0.6, 0.5.
  - The Ristar uses `mass_ristar` instead: 2.0 / 0.9 at controller level 1, 0.9 / 1.5 at level 2.
  - The value is taken when the buff starts. A turn replaces the buff; a sideways walk removes it.

## Planetary Debris (`shared/arkpedia/enemy-ristar-features.js`, `server/sim/content/arkpedia-enemy-ristar.js`)

Default mode only. The Star Ring modes (StarP1, StarP2, AfterBoom) are entered only through the boss Cstlrs (`enemy_1543_cstlrs`), which is not implemented, so its stages stay blocked.

- **RistarMove(dir):** the Ristar goes to the far end of the unbroken run of rails that starts next to its tile.
  - Occupancy is not checked.
  - The route becomes a straight MOVE there, then WAIT 99999 s.
  - The hit count clears.
- **Gravity fall** (`gractrl_s_ristar`, every 0.1 s): RistarMove along gravity, unless anti-gravity holds it. Anti-gravity lasts `anti_duration` after a push (0 at level 0).
- **Hit counter** (`enemy_ristar_hit_counter`, every 0.03 s):
  - HP never drops (`min_hp_ratio` 1). A landed hit is clamped to 0 but still counts.
  - Each hit records a direction:
    - a non-enemy source: its facing;
    - an enemy source: away from it, and the count restarts.
  - While the Ristar stands, each hit adds 1.
  - At `max_hit_count` (20), with a rail next to it in the recorded direction, it moves that way and gets:
    - 0.2 s INVINCIBLE;
    - MOVE_SPEED +100 %;
    - anti-gravity.
  - A push it refuses (it cannot be shifted) sets the count to the maximum.
- **Collisions** (HitEnemy / HitAlly, only while it moves by itself, each unit at most once per 2 s per circle):
  - Other WALK enemies within 0.6 + 0.1 take 3000 × 2.1 Physical and are knocked back with force 1 along its motion.
  - Operators on low ground within 0.6 + 0.25 take 3000 × 1.0 Physical.
  - The 0.1 and 0.25 bodies are the engine's collider conventions; the native target radii were not read.
- **Standing:** while it stands, its tile is obstacle-like for enemies and refuses deployment (`enemy_ristar_passable`).
- **Targeting:** only units on its tile or the 4 next to it can select it (`hitRangeId` x-5).
- **Status:** cannot be blocked or shifted, immune to Slow, aggression -1.
- **Slow start:** after a turn of gravity, two `enemy_ristar_gractrl_speed` buffs each apply MOVE_SPEED MULTIPLIER -0.64 × the remaining ratio of 2.2 s, while it moves vertically. This is the wiki's -128 %, which decays to 0.

## Crossroads against the Debris (`enemy_1331_cbsisy[_2]`, CW-8)

Evidence: the `enemy_1331_cbsisy` prefab is pinned in the same source file, with its trigger `BoxCollider2D` ranges (`PhysicsRange`). `crossroadsRistarReviewed` in `shared/arkpedia/enemy-ristar-features.js` checks it. Both variants share the tree. The ranges are in map axes (x = column, y = row) and meet the Debris's own 0.4 trigger circle.

- **AntiRistar** (aura on the Debris):
  - Range: a 0.3 × 2.0 box and a 1.5 × 0.3 box, centred on the Crossroads. Against the 0.4 body this reaches the 4 tiles next to it.
  - `enemy_cbsisy_block_gractrl` (overrideKey `gractrl_block`, the same as the gravity fall `gractrl_s_ristar`) holds the gravity fall while the Debris is in range.
  - `enemy_cbsisy_move_ristar` every 0.01 s records the direction from the Crossroads to the Debris. With a rail next to the Debris that way, RistarMove there, with no start buff.
- **RistarSpeedDown** (aura): MOVE_SPEED MULTIPLIER -0.7 inside a 0.3 × 0.3 box 1.05 above or below the Crossroads. Its overrideKey is also `gractrl_block`, so it holds the fall too.
- **AttackTriggerForRistar**: every 0.1 s, CloseAttackForRistar on the clip's next OnAttack event (preDelay 0, so no cap). It hits one Debris inside the AntiRistar cross, Arts, ATK × 1, ignoring the Debris's hit range.
- **FourDirAttackForRistar**: on the same 1 s cast as the lasers, four `projectile_enemy_cbsisy_2` lasers (speed 6, life 0.2, radius 0.2) that hit only a Debris, Arts, ATK × 1.
- **A Crossroads hit** on the Debris (the hit counter's `enemy_cbsisy_t` branch):
  - The count is zeroed and never increased.
  - With a rail next to the Debris in the recorded direction, RistarMove there plus the start buff. The direction is away from the Crossroads, or the laser's flight.
- The Debris's collisions skip the Crossroads (`enemy_cbsisy_t`).
- In CW-8 the Crossroads routes wait beside Debris that sit at a rail's end with plain ground beyond. A parked Debris blocks its tile, so routes detour around it. The pushes therefore matter once the player moves the Debris. The tests place a Crossroads directly.

## UI

- The HUD shows a gravity reading: an arrow, "held" while a Switch holds the lock, and a highlight during the 3.3 s shake.
- Gravity Switch tiles carry the game's own name and description.
- Rails are marked in the route tone, with our own wording; the game's tile table has no entry for them.

## Not implemented or not confirmed

- The Debris is drawn with the fallback marker. Its prefab is a mesh (`ristar_acti` / `ristar_stan`), not a spine. It is listed as `mesh-body` in `data/arkpedia-enemy-artwork-gaps.json`.
- Debris levels 1 and 2 overwrite the talent list, and level 2 lacks the collision damage. Their plans carry those values as null. The kit is inert without a controller and refuses such a level with one; `compileGravity` refuses their stages first.
- Command Panel upgrades (special operations) are not applied. The simulator plays with none selected.
- Cstlrs and the cw-p steering. Arc Commando and Offender: `docs/ENEMY-LONE-TRAIL-MACHINES-REVIEW.md`. Traffic Tower and Traffic Officer: `docs/ENEMY-LONE-TRAIL-TRAFFIC-REVIEW.md`.
- Crossroads:
  - Its auras act once per simulation step, not every 0.01 s.
  - How two buffs sharing the `gractrl_block` overrideKey interact is not disassembled. Both are taken to hold the fall while present, and the speed-down to apply.
  - CloseAttackForRistar's wait for the OnAttack event is taken as uncapped.
- An enemy hit records "away from the enemy" even for a projectile. The game uses the projectile's flight, which matches for a straight shot.
- A displacement does not count as an enemy's last walk direction. Not confirmed.
- The exact first Switch tick and whether its random interval draw uses battle randomness.
- `ParseDirection` tie-breaking on exact diagonals: the dominant axis is used, and a tie goes to the column axis.
