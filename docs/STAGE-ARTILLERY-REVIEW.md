# Londinium Secondary Defense Artillery: original instances

Date: 2026-11-23. Device: `trap_058_gunctrl` (伦蒂尼姆城防副炮), skill `sktok_gunctrl`.

## What changed

Before this change, the artillery was a plain spec, and every artillery ran with level-1 values (cost 120, starting SP 0). The device list also included a hidden instance as a live gun. Both were wrong on published stages:

- **Skill levels.** The pinned CN tables (`data/arkpedia-device-source.json`, which now includes the artillery) give three skill levels:

  | Level | SP cost | Starting SP | Gain |
  |---|---|---|---|
  | 1 | 120 | 0 | +1/s |
  | 2 | 90 | 40 | +1/s |
  | 3 | 120 | 60 | +1/s |

  10-6, 10-7, 10-12 and 13-5 (normal and adverse) use level 3. TR-20 uses level 2. The others use level 1.
- **Hidden instances.** 10-4 places two artillery on one tile: `#1`, visible at level 1, and `#2`, hidden at level 3. The simulator ran both, so the stage fired twice as often. 10-4 adverse's `level_predefines_enable` rune turns `#1` off and `#2` on, so the stage starts with one level-3 gun at 60 SP.
- **Activations in a disabled hidden group.** AW-1's only artillery is hidden. It is activated by an `ACTIVATE_PREDEFINED` action in the `raid` hidden group, which normal AW-1 switches off. In the game it never fires there, but the simulator had it firing from the start.

## How it works now

- **Instance review.** The spec is now `staticLevelReview` with `skillLevels` 1 to 3. `selectStaticDeviceInstances` keeps only the instances that are active, from the original `hidden` flag or a `level_predefines_enable` toggle. Actions in a hidden group that the stage's rules switch off are ignored. A hidden artillery is kept when the actions that run switch it on by its own alias (`ACTIVATE_PREDEFINED trap_058_gunctrl#1`). It carries `scheduledActivation`, its alias joins the wave program's device aliases, and the battle keeps it off (no ticks, no charge) until the action runs. From then it charges from its own starting SP. Any other activation is still refused. AW-1 Challenge (`raid` on, wave 0) and `victoria_camp_r_23` (wave 2) are such stages.
- **Values.** `artilleryDefinition` (`shared/arkpedia/stage-artillery.js`) validates the instance (level 1, skill level 1 to 3) and reads the skill: `AUTO`, no blackboard, `INCREASE_WITH_TIME`, increment 1. The compiled device carries the instance. The battle sets each gun's starting SP and its own cost. `chargeStageArtillery` caps at that cost.
- **Unchanged.** The 3000 True blast and its shape (PRTS).

## Target, mark and HUD (2026-12-08, native)

Read from the EN prefab dump (`pkgrps/btl_pfb_tokens_0.ab`) and GameAssembly.dll:

- **HUD.** `trap_058_gunctrl` is a `BossHudTrap`, like `trap_092_vgctrl`: the game shows a boss-style bar with the gun's avatar and an SP slider (`_enableSpSliderWarning`), and no HP. The simulator's `stageArtilleryHud()` gives each live gun's SP, cost, gain, marked unit and shot count. The renderer draws that as a bar under the timer (a warning style at 90% SP and above) and puts a red reticle on the marked unit, which pulses when the shot is near.
- **Target order.** The shot and talent `1` share an `AdvancedSelector` with `_postFilter` 42. That is BLOCK_COUNT_DES, decoded from `FilterUtil.Filter`'s jump table (0x180769490) and `_Filter_BlockCountDes` (0x18076c0a0). The key is the block-count stat (`AttributeType.BLOCK_CNT`, buffs included), not the number of enemies blocked now. Ties go to hatred: the highest taunt, then the latest deployed (`Character.UpdateHatred` 0x1807f3640), then the lower instanceUid. The earlier reading (the operator blocking the most enemies) was wrong.
- **Mark.** Talent `1` is a `GloballUniqueBuffAbility` with a global range. It keeps `gunctrl_mark` (template `gunctrl_alert`) on the current target at all times, which is the warning effect over the next victim. The simulator keeps `markId` on every tick.
- **Shot.** `sktok_gunctrl` fires `projectile_gunctrl` with `_immediatelyReach` 1 (no flight), on range `x-2` (both sides, ignoring target-free). A test on the compiled 10-12 checks the mark, the 3000 True hit on the marked operator, the hits on enemies in the cross, and the shot count.

## Board view and firing without a target (2026-12-09)

- **No board body.** Like the Blood Debt controller, the gun is a BossHudTrap. The board no longer draws its device marker (the charge ring in the corner); its state is the bar at the top (`stage-device-markers.js` treats it as a controller).
- **Blast area.** The ground layer draws the 21 tiles the next shot hits (range `x-2`: a 5×5 without its corners, `artilleryTiles`), centred on the marked operator's tile, with the reticle on that operator. It fills in as the gun charges and pulses in the last 10%.
- **Firing without a target.** It doesn't. In game a full gun with no operator deployed holds at full and fires the moment one is deployed (observed in play). The prefab's `_allowNoTarget` 1 is not read as firing into nothing. The bar reads "ready · waiting for a target".
- **Target order.** The block count stat with every bonus, then taunt, then the most recently deployed, then the earlier unit. This matches the game: the operator blocking the most, and the newest on a tie.
- **Reborn Creations raise it.** Touch and Gift of the Sanguinarch (`dzoms`, `dzomg`) give their blocker one stack of the shared `enemy_bloodsucker_block_cnt` (+1 Block) while blocked, and take it off when unblocked or dead. All creations share the key, so `max_valid_stack_cnt` 6 caps them together on one operator; past the cap a stack counts for nothing until an earlier one ends. The simulator used to cap each creation alone (seven creations gave +7); it now caps them together (`blockerBlockUp`).
- **Chargers in battle.** On the compiled stages, with operators deployed:
  - 10-12: Artificer links add 1 SP a second, 20 per link, and three Artificers link at once.
  - 10-14: drones add 1 SP per attack.
  - 13-5: both kinds charge.
  - The gun fires on the tick a charge fills it.

## Verification

`test/arkpedia-artillery-levels.test.js`:
- **Skill levels.** The three levels match the table above. A level-2 instance, a skill level of 4 and missing instances are refused.
- **Instance selection.** Without the rune, 10-4's selection keeps `#1`. With it, the selection keeps `#2`, the level-3 gun. With `raid` off, the gun is dropped. With it on, the gun is kept hidden and switched on by its alias. An activation by the bare device key is refused.
- **Switched-on guns.** On the compiled AW-1 Challenge and `victoria_camp_r_23`, the one gun starts off at 0 SP and refuses charge. It stays at 0 until its wave action, then gains about 5 SP in 5 s.
- **Compiled stages.** One gun on each of 10-4, 10-17, 10-12, 13-5, TR-20 and 10-4 adverse:

  | Stage | Cost | Starting SP |
  |---|---|---|
  | 10-4 | 120 | 0 |
  | 10-4 adverse | 120 | 60 |
  | 10-12 | 120 | 60 |
  | 13-5 | 120 | 60 |
  | TR-20 | 90 | 40 |
  | 10-17 | 120 | 0 |

  On each, SP rises at least 1/s up to the cost, and a large charge caps at the cost. AW-1 has no artillery.

`test/arkpedia-stage-devices.test.js` now takes its 10-14 blast check from the compiled library stage. The frozen standalone `data/arkpedia-stage-10-*.json` files predate instances and are not served.

The library rebuild published 10-4 adverse, AW-1 Challenge and `victoria_camp_r_23` (1,070 available, none withdrawn). The frozen standalone files for every published artillery stage take the library's artillery entries (instance, alias, switch-on), so the legacy catalogue smoke runs the same devices. Every artillery stage changed bundle: 10-4, 10-6, 10-7, 10-8, 10-11, 10-12, 10-14, 10-15, 10-16, 10-17, 13-2, 13-4 and 13-5 (all normal and adverse), plus H10-1, H10-2, H10-3, TR-20 and AW-1.
