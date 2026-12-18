# Lone Trail gravity and Planetary Debris review

Lone Trail (act25side, CW) turns gravity on vertical maps. A hidden controller sets the gravity direction. Gravity Switches turn it. Planetary Debris (`enemy_1334_ristar`) rides yellow rails under gravity and when it is hit.

## Evidence

- `data/arkpedia-gravity-source.json`, written by `tools/arkpedia/extract-gravity-source.py` (`--check` verifies it):
  - pinned CN bundles: `pkgrps/btl_pfb_tokens_1.ab` (`trap_121_gractrl`), `battle/prefabs/[uc]skills.ab` (`sktok_gractrl`) and `battle/enm_pfb_13.ab` (`enemy_1334_ristar`, with its trigger `CircleCollider2D` components);
  - the controller's character and skill rows from the pinned CN tables;
  - the 33 buff templates matching `gractrl`, `ristar` or `cstlrs`.
- The disassembled `GravityButtonTile`, `CheckDirection`, `HasTileAlongDirection`, `RistarMove`, `MapUtil.TryGetFarthestTilePositionAlongTheDirection`, `RistarRecordDirection`, `HpNoLessThanCertainPercentModifier`, `RemainingRatioToAttributeModifier` and `UniformRandomTrigger`. String keys were resolved from `global-metadata.dat`.
- arknights.wiki.gg, 'Planetary Debris': confirms the hit range, that it cannot be blocked or shifted, Slow immunity, the 0.6 contact radius, the +100 % start speed and the -128 % slow start. It also gives the level 2 collisions used in CW-P: 40 % of 3000 on operators and 320 % on enemies.
- The cw-p steering: the disassembled `Torappu.Battle.Act25SideExtraManager` (`Init`, `_OnTileClicked`, `_OnUnitBorn`, `OnTrigger`) and the `env_006_act25side_extra` prefab, decoded from the local EN bundle `battle/prefabs/[uc]envsystems.ab` (the CN bundle is not cached). Its `[env]block_gractrl` template is in the pinned source.

## Controller (`shared/arkpedia/stage-gravity.js`, `server/sim/content/arkpedia-stage-gravity.js`)

- `trap_121_gractrl` is a hidden token at (0,0). Its facing is the gravity direction.
- `compileGravity` refuses:
  - a second controller, a scheduled one, or one placed anywhere but (0,0);
  - a direction other than UP or DOWN;
  - other than exactly one UP and one DOWN Switch;
  - an unknown Switch blackboard key (`cd_min` / `cd_max` included);
  - a cw-p steering rune or map tag without the other, a second rune, a rune with other targeting, or other than one Planetary Debris spawn (below);
  - a Ristar level other than 0, 1 or 2, or a stage's own Ristar talent blackboard;
  - a map with both Crossroads and rails, unless the Crossroads Ristar parts pass their review (below).
- **Switch** (`tile_grvtybtn`, every 0.1 s, the `UniformRandomTrigger` default):
  - An operator or token on it presses it when its current Block ≥ `activate_block_cnt` (1). Otherwise a WALK enemy of weight ≥ 3 on it does.
  - The first held Switch sets `button_signal` and turns gravity to its `source_direction`. The other Switch cannot turn it until the first is released.
  - Releasing a Switch never turns gravity back.
  - Each turn adds `trap_gractrl_shake` (3.3 s) and the Ristar slow start.
- **Operators** (every 0.25 s): facing with gravity, ATTACK_SPEED +25; facing against it, -25; facing sideways, nothing (dot product of facing and gravity).
- A level's `overrideSkillBlackboard` on the controller may retune a numeric key the skill already has (cw-s-3-b: operator ASPD ±60). An unknown key, a repeated key, a non-number or a `valueStr` is refused.
- **Enemies** (every 0.1 s): a WALK enemy whose last walk was with or against gravity gets MOVE_SPEED FINAL_SCALER = mass factor × `move_speed` (1.2 with gravity, 0.6 against).
  - Mass factors, with gravity: 0.9, 1.0, 1.1, 2.0, 2.2 by MASS_LEVEL (≤0 … ≥4). Against gravity: 1.5, 1.1, 1.0, 0.6, 0.5.
  - The Ristar uses `mass_ristar` instead: 2.0 / 0.9 at controller level 1, 0.9 / 1.5 at level 2.
  - The value is taken when the buff starts. A turn replaces the buff; a sideways walk removes it.

## Planetary Debris (`shared/arkpedia/enemy-ristar-features.js`, `server/sim/content/arkpedia-enemy-ristar.js`)

- **Levels:** levels 1 and 2 list only part of the talent blackboard. They are read as an overlay on level 0, the project's convention for sparse enemy levels; the wiki's CW-P numbers confirm it for level 2.
  - Level 1 (CW-EX-8, CW-S-4) lists only the `StarMark.*` keys, so its Default mode equals level 0.
  - Level 2 (CW-P) lists only the hit keys: enemies take 3000 × 3.2 with force 3 and a 2 s stun; operators take 3000 × 0.4; `max_hit_count` 10; `anti_duration` 2.5.
  - A sparse level that lists keys outside its set, or a level 0 that differs from its reviewed values, is refused.

The Star Ring modes (StarP1, StarP2, AfterBoom) are entered only through Kristen (`enemy_1543_cstlrs`); they are described in the next section.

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

## Steering (cw-p, `env_006_act25side_extra`)

The two CW-P training levels let the player steer the one Planetary Debris by tapping rail tiles.

- **Compile:** the `env_system_new` rune naming `env_006_act25side_extra` (key only, every profession and tile) must come with the `act25side_extra` map tag and exactly one Debris spawn. `_OnUnitBorn` binds one Debris and logs an error for a second.
- **Tap** (`_OnTileClicked`, UI event 6). Nothing happens unless all of these hold:
  - the tile is `tile_ristar_road` or `tile_ristar_road_forbidden`;
  - nothing stands on it (`Tile.GetCharacter`);
  - the Debris has neither `[env]block_gractrl` nor `[env]block_gractrl_delay` (`_cantMoveMark`);
  - its route cursor is not at `_movingCursorIndex` 0. That index is the spawn wait or a RistarMove's move, so it cannot be steered until its first fall ends or while gravity moves it.
- **Route:** with two or more checkpoints, the first two move to the tile; otherwise a MOVE there and a WAIT 99999 s are created. The old tile's options are restored, the routes rebuilt (`Enemy.ReconstructRoute`, the map's pathfinding) and `map_038_sign_glow_01` placed on the tile.
- **`[env]block_gractrl`** (the env's "move" status, infinite, trigger 0.05 s, `duration_protect` 0.4):
  - Start: `ristar_immune_gractrl_speed` (overrideKey `gractrl_speed`: no gravity speed aura) and two slow-start buffs, each MOVE_SPEED × -0.63 × the remaining ratio of 2.2 s, derived so they end with it. Unlike the turn of gravity, no direction condition.
  - Its overrideKey `gractrl_block` is the gravity fall's, so the fall waits.
  - Every 0.05 s, once the Debris reached checkpoint 1 (`CheckEnemyWhetherReachedSomeCheckPoint`): `[env]block_gractrl_delay` for 0.4 s, two fresh 2.2 s slow-start buffs, the glow ends (`OnTrigger`), and the block ends. Gravity then takes it along the rails again.
- On these maps a turn of gravity does not ask for the slow start (`trap_gractrl_shake` checks the map tag).
- **UI:** a tap on an empty rail tile, with no card waiting to be placed, steers. The target tile glows until the Debris arrives, and the gravity reading says when it can be steered.

## Kristen and the Star Rings (`shared/arkpedia/enemy-cstlrs-features.js`, `server/sim/content/arkpedia-enemy-cstlrs.js`)

Evidence: the CN `battle/enm_pfb_18.ab` prefab of `enemy_1543_cstlrs` (its whole object closure, the scoped templates and projectiles are pinned), the Debris prefab's Star Ring objects (pinned path ids), and the `refs/arts/enm_art_17.ab` skeleton (`data/arkpedia-kristen-animations.json`, written by `tools/arkpedia/kristen-animations.mjs`). Both Kristen levels (CW-10; CW-EX-8 and CW-S-4) and all three Debris levels pass the contract. The wiki's text matches every line of her abilities.

**First form**
- Attack: one Arts projectile (speed 10) at one target. Attack_A is 2 s and hits at 0.933 s.
- `enemy_cstlrs_immune_p1`: immune to Stun, Freeze, Cold and Sleep. A Debris collision deals × (1 - the Debris' `HitEnemy.damage_resistance`) to her.
- BecomeStar (cooldown 30 s, first after 10 s, only while an available Debris exists): Skill_A for 2 s, standing still. At 0.8 s the Debris with the highest taunt, then the farthest from her, is marked. Once it no longer moves by itself (checked every 0.2 s) it becomes a StarP1 Ring.

**Both forms**
- Each Ring gives her `enemy_ristar_boss_buff`: +1 block volume and damage taken × (1 - `StarMark.damage_resistance`) (0.3 at level 0, 0.35 at level 1). A blocker over capacity lets go.
- Every 1 s (while she is not reviving) each Ring casts CloseAttack (StarP1) or CloseAttack2 (StarP2): Arts at ATK × the scale on every operator in its 3 × 3 square. CloseAura slows their ASPD by 25.
- A Ring has taunt +1 over the Debris' -1. Its hits count up to 100. From the second count its DEF and RES fall by `StarMark.def` / `magic_resistance` × count / `max_stack_cnt`. A StarP2 Ring also has +50 % max HP.
- A hit that would destroy a StarP1 Ring is cancelled: it returns to Default with full HP and 0.5 s INVINCIBLE.
- CW-S-4 Challenge adds -35 to `CloseAura.attack_speed` and +0.1 to `StarMark.damage_resistance` (`enemy_talent_blackb_add`). Level 1 does not list the aura key, so the addition is made over its level-0 base: -60 ASPD and a 0.45 damage cut.

**Heat Death and the second form**
- Her first knock-out (Reborning, 5 s): at its start every Ring blasts (RistarBoom: Arts at the Debris' ATK × 7, or × 9 at level 1, on every operator, 2 s later) and returns to Default, unmovable and invincible for 2.5 s.
- At its end she returns at full HP with 5 s INVINCIBLE, the current wave is released (FinishCurrentWave, no tracking), and every available Debris is captured into StarP2 with 5 s INVINCIBLE.
- Second form: ATK +20 %, two targets, Attack_B (2 s, hit 0.8 s), and the immunities are gone. She no longer casts BecomeStar.
- A StarP2 Ring destroyed blasts, goes to AfterBoom, and gives every other enemy +10 % movement speed (stacking per Ring).
- Her death in the second form, unless Silenced: 1 s later every StarP2 Ring blasts and goes to AfterBoom.

**Uncertain or not implemented**
- Abnormal flags 13 and 25 in her immunity are not identified; the wiki lists Silence and Levitate. Neither is applied.
- RistarBoom's damage is taken at its 2.0 s pre-delay; the wiki says 2.5 s, which matches the invincible window instead.
- `enemy_cstlrs_block_cnt[effect]` carries UNBALANCE_IMMUNE, which has no counterpart here. Its shield visuals per Ring count are not drawn.
- Kristen's body is her original `enm_art_17` skeleton (arkpedia-sd-assets 1ec7d4f8): the first form on the `*_A` clips, BecomeStar on Skill_A, the revive on Revive_1, Revive_2 held and Revive_3 (timed to end with it), the second form on `*_B`. The Debris keeps the fallback marker (a mesh body).
- On CW-EX-8 a Crossroads Prototype parked under a two-tile rail holds that Debris at the edge of its push aura, so the Debris keeps moving and a capture on it waits until it stops. This follows from the reviewed auras acting once a step; not confirmed in game.

## UI

- The HUD shows a gravity reading: an arrow, "held" while a Switch holds the lock, and a highlight during the 3.3 s shake.
- Gravity Switch tiles carry the game's own name and description.
- Rails are marked in the route tone, with our own wording; the game's tile table has no entry for them.

## Not implemented or not confirmed

- The Debris is drawn with the fallback marker. Its prefab is a mesh (`ristar_acti` / `ristar_stan`), not a spine. It is listed as `mesh-body` in `data/arkpedia-enemy-artwork-gaps.json`.
- Command Panel upgrades (special operations) are not applied. The simulator plays with none selected.
- Steering: the route's MOVE is walked with the simulator's pathfinding; whether RistarMove's straight line applies to a steered route was not disassembled. A hit-counter push during steering rewrites the route as RistarMove does.
- Arc Commando and Offender: `docs/ENEMY-LONE-TRAIL-MACHINES-REVIEW.md`. Traffic Tower and Traffic Officer: `docs/ENEMY-LONE-TRAIL-TRAFFIC-REVIEW.md`.
- Crossroads:
  - Its auras act once per simulation step, not every 0.01 s.
  - How two buffs sharing the `gractrl_block` overrideKey interact is not disassembled. Both are taken to hold the fall while present, and the speed-down to apply.
  - CloseAttackForRistar's wait for the OnAttack event is taken as uncapped.
- An enemy hit records "away from the enemy" even for a projectile. The game uses the projectile's flight, which matches for a straight shot.
- A displacement does not count as an enemy's last walk direction. Not confirmed.
- The exact first Switch tick and whether its random interval draw uses battle randomness.
- `ParseDirection` tie-breaking on exact diagonals: the dominant axis is used, and a tie goes to the column axis.
