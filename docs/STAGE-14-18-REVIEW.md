# 14-18, the Kindling Revenant

14-18 "Roaring Inferno" is a boss stage built on one enemy and two devices that work only together. It needed:
- **Both forms of the Kindling Revenant** (PRTS 引火的死魂灵): `enemy_1553_lrdead_2` (the first form, the wave's enemy) and `enemy_1553_lrdead` (the second form, summoned by the first).
- **Torrent Beam Activator** `trap_160_lrlgun` (PRTS 洪流束激发器) and **Core Amplifier** `trap_159_lrcore` (PRTS 核心增幅器).
- **The beam system** `env_v050_mainline14_lrdeadP2Ctrl`, named by the level's `env_system_new` rune.
- **A branch that runs one phase at a time** (`MoveNextLevelBranch` on a spawn branch).

This batch publishes 14-18 and its adverse variant (1,183 available; main story 451 of 564). H14-3 uses the same enemy and devices with other numbers; it was opened on 2026-12-08 (below).

## The one rule that is not in the data

The beam system is compiled game code (`Mainline14LrdeadP2Manager` in GameAssembly). Its prefab holds effect names and `_enemyEffectStartCol` 5; its numbers come from the rune. The reach rule below is read from the native code (2026-12-08), replacing an earlier inference.

`revenantBeamReach` (`shared/arkpedia/stage-kindling-revenant-beams.js`):
- **Lead.** `_UpdateEffectCrossCol` (0x1805f78a0) takes d = ally triggers − enemy triggers, raw and uncapped.
- **Offset t.** It is `offsets[i]` where d is `difs[i]`. Past the last entry it is the exceed offset, set in `Init` as ally start − 5 + 2 (the prefab's 5, not the rune's `enemy_eff_start_col`): 8 on 14-18 and 9 on H14-3. Below the first entry it is 0.5 once the gold beams have ever fired, else −100.
- **Who is hit.** `_ValidEntityShoulTakeDamage` (0x1805f8c50) compares a unit's column with cross = ally start − t. Gold takes enemies at or past the cross; red takes allies before it. Neither end is bounded, and `enemy_eff_start_col` only places the visuals.
  - Before the first core skill the red beams cover every column.
  - Behind on energy, after a core skill, the cross sits at the guns (0.5).
- **The Revenant** (`enemy_lrdead[p2_mark]`) takes gold × `atk_scale_to_boss` when it stands at or past the cross, or anywhere once d is past the table. It stands at column 1, so on both stages that means 7 or more ahead; at exactly 6 the cross is column 4 on 14-18 (5 on H14-3). The first form (`enemy_lrking[mark][p1]`) is excluded.
- **Red ticks** only after the enemy beams have started, and gold only after the ally beams have (`OnTick`).
- **Cores** take red only with `enable_damage_to_lrcore`, which neither stage sets.

Still [inference]:
- Units are taken on the guns' five rows; the unit getter was not traced to a row filter.
- The lead moves the cross only once `_allyStartEffectDelay` (0.5 s) has passed (gold damage meanwhile uses the previous cross); here it moves at once.

The earlier H14-3 concern (the gold beams stopping short of the red start) does not arise: past the table the cross jumps to column 3 on both stages (11 − 8, 12 − 9) and the Revenant is hit anywhere.

## Devices

`shared/arkpedia/stage-kindling-revenant.js` reviews both from the pinned prefabs, the skill prefab `sktok_lrcore`, two beam projectiles and the records.

**Torrent Beam Activator** (enemy side; nothing can target it; 20,000 HP)
- **Beam:** 0.5 s after it is fired it runs down the gun's row to the left, through walls. Every second it touches each ally unit in the row that is not a device.
- **Damage:** only the unit with no other ally to its right takes Arts damage of the gun's ATK. That is the unit nearest the gun.
- **ATK:** the first form's ATK (150; 180 in the adverse variant), +20 for each absorbed Soul Maelstrom, +100 from the fourth Soul Echo on.

**Core Amplifier** (enemy side; operators can attack it; 5,000 / 15,000 / 22,500 / 30,000 HP by level, 200 DEF, 20 RES)
- **Always:** immune to Stun, Freeze, Silence, Cold and Disarm; cannot be healed; its own side cannot select it (ALLY_TARGET_FREE), so a Chalice of Regret beside it takes none of its damage.
- **Tiles:** nothing can be deployed on a gun's or a core's tile.
- **In the first form:** invincible until a Soul Echo exposes it; its HP cannot fall below 1; its skill is locked.
- **Soul Maelstroms:** a ground Soul Maelstrom within 0.7 of a core is absorbed.
- **In the second form:** full HP, takes no damage, gains 1 SP for each hit taken, and has taunt -1 while its SP is full.
- **Skill** (25 SP, starts at 25; the player activates it from the device panel): 1 ally energy. The first use starts the gold beams. The other cores are locked for 1.8 s.

## The first form

`shared/arkpedia/enemy-kindling-revenant-features.js` (`revenantFirstNative`); runtime `server/sim/content/arkpedia-stage-kindling-revenant.js`. It stands on its tile, invincible, and does not attack.
- **Soul Echo** (forced 0 s in, then 90, 80 and 60 s after the guns stop): the five guns fire and one core is exposed, in the order of the cores' skill levels.
- **Breaking a core:** every 0.5 s an exposed core at 1 HP is broken. It is invincible again, and the level branch `branch_1` runs its next phase. The fourth core names no branch.
- **The controller** checks every 1 s. After a break it stops the guns and times the next Soul Echo.
- **Absorbed-soul ATK** is cleared when the guns stop after the first, second and fourth Echo. The third gun mode has no clearing step, so that ATK carries into the fourth Echo.
- **All four broken:** the guns shut down and the cores stop absorbing. 5 s later the wave is released and the second form appears on the first form's tile.
- **Deadline:** 500 s in, unless the second form was called, 99 life points are lost.

**The branch.** `tools/arkpedia/stage-branches.mjs` now accepts a multi-phase branch bound by Core Amplifiers: one phase for each core that names it. The viewer lists such phases one after another, each starting at the previous phase's last spawn; the compiled phases keep their own clocks. Branch enemies are not counted.

**A builder fix found on the way.** `tools/arkpedia/build-stage.mjs` took a branch's routes and enemy records from its first phase only. A later phase's enemy then had no record (the Chalice of Regret spawned with placeholder stats) and no compiled path (it skipped its scripted wait). Every phase now counts. This also gives nine published chapter-13 stages (13-7, 13-11 adverse, 13-14, 13-18, 13-21 and their variants) the paths of their Altars' and Throne's later random phases.

## The second form

`revenantSecondNative`; runtime `server/sim/content/arkpedia-enemy-kindling-revenant.js`. 500,000 HP, a 3.95 × 4.95 body centred 0.5 left of and 2 above its tile, no attack.
- **Appearing:** it is not in play for its first 3 s [inference from `_delayToBorn`].
- **First cast** (3.84 s; the trigger 1.84 s in): the beams start with 1 enemy energy, and every core switches to its second mode.
- **Raging Souls:** first 12 s after that cast ends, then every 15 s (the trigger 2.84 s in). Each adds 1 enemy energy. The cooldown is counted from the cast's start [inference].
- **Low HP:** once, at 40% HP or less, one more cast.
- **Deadline:** 200 s after it appears, Arts damage of its ATK to every operator, then 99 life points are lost.
- **Death:** the beams stop; within 1 s the first form dies too.
- **Its tile-blocking token** (`trap_055_tileblock` in the prefab) is not modelled: no tile under its body (columns 0 to 3) can be deployed on.
- **Placed alone** (the enemy test stages have no guns or cores): the first form only stands there; the second form's casts reach no beam system, and its deadline still runs.

**Beam damage** (every 1 s, without a source):
- **Red:** min(400, 150 + 25 × (enemy energy − 1)) Arts damage to each ally unit in a red tile that is not a device.
- **Gold:** the same from the ally energy, as true damage, to each enemy in a gold tile. The Revenant takes it × 100 while the gold beams reach it (7 or more ahead, see above).

**H14-3 (opened 2026-12-08).** The controller reads every number from its rune, so `compileRevenantBeamRule` now accepts any rune with the reviewed reach table (`difs` 0–6, `offsets` 1–7) and a 1 s tick. It still refuses non-positive or inverted damage, a zero boss scale, and guns too close to the red start. H14-3's numbers compile: guns in column 12; red 50 and gold 200, each +50 per energy up to 500; boss ×60. Its other differences:
- **Cores.** Levels 5–8 take the table's own keyframes (HP 25,000 / 37,500 / 50,000 / 62,500; DEF 200, RES 20). All four name `branch_1` (the fourth by override), which has three phases. Each break runs the next phase (`MoveNextLevelBranch`, `_isLoop` false, now pinned), so the fourth break runs nothing.
- **`char_skill_cd_mul` ×1.5 on `trap_159_lrcore`.** The core skill costs `floor(25 × 1.5)` = 37 SP, floored like any character skill. Its starting SP stays 25.
- **A branch Nazgul route** has a reach offset of exactly y 0.5. Branch routes now drop offsets up to half a tile, as wave routes already drop all of theirs.

## Checked

`test/arkpedia-stage-14-18.test.js`:
- **Reviews:** the gun, core and system reviews pass. A faster beam, another core HP and a cheaper core skill are refused. The rule compiles 14-18's and H14-3's values and refuses a 2 s tick, zero damage, an inverted bound, a zero boss scale and guns too close to the red start.
- **Beam reach:** the native rule above for 14-18 and H14-3 numbers: red everywhere before a core skill, the cross at the guns when behind, the exceed offset and the Revenant hit anywhere past the table, and one enemy cast pushing the gold beams off it. In battle, six ahead leaves the Revenant untouched and seven deals gold × 100.
- **Compile:** 14-18 and its adverse variant; four cores with their levels and branches; five guns; the three branch phases; the second form carried by the stage. H14-3: guns at 12, core levels 5–8 with HP 25,000–62,500, 37 SP cores starting at 25, branch phases 7/8/4.
- **Soul Echo:** the guns fire 0.5 s in. In Wiš'adel's row only she is hit, once a second, for 150 before RES. With her gone the next unit takes it.
- **Breaking a core:** invincible again within 0.5 s, 19 Soul Maelstroms from the first phase (none counted), the guns stop, and the next Echo comes 90 s later.
- **Absorbing:** +20 gun ATK, cleared after the first and second Echo, kept after the third, +100 at the fourth.
- **Second form:** it appears 5 s after the last break on tile 1,1 with its body. Its first cast starts the beams 4.84 s later; Raging Souls follows on its clock.
- **Beams:**
  - Red damage to an operator.
  - A core skill: its cost, the 1.8 s lock, 1 SP for each hit, no damage taken, taunt -1 while full.
  - Gold true damage to an enemy; × 100 to the Revenant only 6 ahead.
- **The end:** the low-HP cast, then its death stops the beams, ends the first form, and the stage clears.
- **Deadlines** with the real 3 life points: defeat at 500 s (first form) and about 201 s after the second form appears.
- **Adverse:** the guns fire at 180 ATK; the core HP does not change. A helper-driven run absorbs Soul Maelstroms and brings out the second form with 600,000 HP.
- **Branch phases:** every phase of 14-18's branch and of 13-14's random branches has its paths and enemy records.
- **Chalice of Regret:** it arrives with its 100,000 HP, waits on 3,7, and takes nothing when the core beside it is hit.
- **An operator's own attacks** charge a second-mode core (Wiš'adel on the core at 5,9); deploying on a gun's tile is refused.

**In the browser:** the stage opens with Wiš'adel placed, four cores and five guns as markers; the guns' rows are tinted while they fire; a core's panel shows "Exposed · 5000 HP" with Activate disabled in the first form. In the second form (reached with a temporary hook that broke the cores, since removed) the red tiles cover columns 4 to 10; a real click on Activate started the gold beams and left the core at "0 / 25 SP", disabled as "charging"; after four skills the tiles showed red on columns 4 to 6 and gold on 7 to 10. No console errors.

## Not checked

- In game.
- **Inferences**
  - **The beam meeting rule** (above). This decides how hard the second form is.
  - **The 3 s appearance** of the second form: untargetable and invincible meanwhile.
  - **Raging Souls' cooldown** counted from the cast's start.
  - **Core SP:** every hit an opposing unit lands gives 1 SP, including hits that deal no damage. Necrosis-type injury gives none.
  - **Wiš'adel's summoned shadows** count as units for the guns, so a shadow can be the first unit in its row.
- **Simplifications**
  - The first form's Soul Echo takes effect when it is forced; its attack animation's event time is not retained.
  - The first form can be targeted (it is invincible), as the data has it.
- **No art:** the guns and cores draw as markers, the beams as coloured tiles. The Revenant's own cast animations are not played.
- **With no player input** Wiš'adel breaks the first core and then falls to the guns; the three Infused Soul Husks leak at about 210 s.
