# Stage simulator handover

Updated 2026-12-22. Older status and the list of completed batches are in [docs/HANDOVER-HISTORY.md](docs/HANDOVER-HISTORY.md).

## Where it stands

- **Story:** all 564 main story stages (episodes 0 to 17 with training and harder modes) and all 86 side operations load. TR-14 cannot be won until holes work, so the alpha leaves it out. Loading means every mechanic the stage needs is built. It does not certify that a clear matches the game.
- **Everything else:** counts by mode and what is missing are in [docs/REMAINING.md](docs/REMAINING.md), which is generated.
- **Release:** the first public version is the story alpha. [docs/STORY-ALPHA.md](docs/STORY-ALPHA.md) has its build, checks and known gaps.

## Goal and agreed direction

Build a lightweight, complete stage simulator from reusable mechanics, loading a stage's elements instead of hand-coding each stage. Story comes first, then events.

Standing decisions of the owner:

- Continue from one finished batch to the next without asking, commit and push regularly, and report each batch.
- Ask only about material architectural decisions.
- Main story stages before other content, earliest episodes first.

Already approved:

- Individual stages with configurable mode rules for Integrated Strategies, Reclamation Algorithm and multi-floor modes; not whole-run progression.
- Explicit shared-model aliases for byte-identical artwork.
- On-demand operator data and enemy/device behavior loading.
- Expansion of the shared native buff compiler into validated portable programs.

## Repositories

- **Simulator:** GitHub `arkpedia/arkpedia-stage-simulator`, branch `master`, remote `origin`. Work in a worktree under `.claude/worktrees/` and ship by PR. CI runs on pull requests and on `master`.
- **Assets:** GitHub `arkpedia/arkpedia-sd-assets`, branch `main`. Tools and some tests expect this checkout as the simulator's sibling `../arkpedia-sd-assets`.
- **Native extraction** needs the caches in `claude-sim/sim-master/.cache` on the owner's Mac, or the rebuild below.

### Rebuilding the ignored inputs on a fresh machine

```sh
set -e
npm ci
python3 -m venv .cache/arkpedia-venv
.cache/arkpedia-venv/bin/pip install -r tools/arkpedia/stages/requirements.txt
export ARKPEDIA_PYTHON=$PWD/.cache/arkpedia-venv/bin/python
node tools/arkpedia/cn-enemy-native-source.mjs --fetch
node tools/arkpedia/fetch-pinned-bundles.mjs 'battle/prefabs/[uc]projectiles.ab' --enemy-art
```

`extract-enemy-native-abilities.py` also reads four public tables into `.cache/arkpedia`, each checked against a pin in the script: `buff_template_data.json` (Global, `data/arkpedia-mvp.json` `behaviors.source`), `buff_template_data_cn-<commit>.json` (CN `zh_CN/gamedata/battle/buff_template_data.json`, the CN-only fallback), `range_table_cn-<commit>.json` and `cn-native-source/tables/buff_table.json` (CN, the commit in `data/arkpedia-cn-native-source.json`). Fetch them from `raw.githubusercontent.com` at those commits. Rerunning the extractor on unchanged scopes must leave `data/arkpedia-enemy-native-abilities.json` byte-identical; that is the environment check.

## Important implementation boundaries

### Shared programs and runtime loading

- Build/source bridge: `shared/arkpedia/native-buff-programs.js` reads retained native evidence and compiles once. Browsers receive portable component graphs/references, not source templates or the native compiler.
- `shared/arkpedia/behavior-native-compiler.js` accepts a strict native dialect. `shared/arkpedia/behavior-program.js` validates the full bounded graph and blackboard before execution.
- Prepared programs expose `requiredServices` and `validateServices(allowed)`. Every consumer must declare supported services before actor traits attach. Energy-only consumers must not silently accept SP programs.
- Resource operations currently include signed bounded integer `energyAdd` on the root owner and **nonnegative target-bound `spAdd`**, which now also lowers the silent (`_dontShowSpUI`) target variant; the native empty-key `CreateEffect` lowers to nothing. Signed SP and owner-bound SP have **not** been implemented in programs. Agenir's own round spending (`ModifySp` −1 on BUFF_SOURCE after `CheckHasSp`) is an exact-template gate over the `enemyAmmo` account, not a program.
- New guarded-stat lowering recognizes the exact native absence check followed by one permanent inert stat attachment. It does **not** implement arbitrary STACK merging. A present same-key buff suppresses creation; native `FinishBuffsById` removes all same-key instances. Supported modifiers are ATK percentage, DEF percentage and ASPD, with zero fallback and bounded signed operands. Shared damage operands retain their nonnegative domain.
- The runtime index is `server/sim/content/arkpedia-enemy-runtime-index.js`. Some legacy kinds still route through `enemies.js`; further startup reduction remains useful.
- `ammoAttack` is already implemented in standalone `arkpedia-enemy-ammo.js`, including reusable `enemyAmmo(max, initial)`, but its runtime-index entry still points through the legacy `enemies` module. Repointing it may help the next ammo enemy without duplicating the account. The same file now exports `ammoHitBuff`, an arrival buff that spends the source's rounds for flat DEF stacks; `programmedProjectileModes` composes it through optional `ammo`, per-mode `ammoHit` and per-mode `globalRange` parameters.
- `arkpedia-enemy-sp-link.js` (`selectedSpLink`) is the start-only selected periodic SP link: selection happens once, when the parent passive starts; derived buffs live on their receivers and finish with the parent.

### Shared SP and channels

- `server/sim/content/arkpedia-device-sp.js` owns the existing-gauge adapter and now also `selectedDeviceSpTargets`. Channels and death auras import the filter here, not the death-SP behavior.
- `registerDeviceSp` currently accepts any live battle unit, despite the name; it has no kind check. The selector itself selects tagged devices. `addDeviceSp` currently accepts nonnegative additions only and delegates to a registered provider or `SkillRuntime.gainSp`.
- `channelledSpEmitter` composes the ordinary projectile sequence with `timedEnemyCasts`.
- `timedEnemyCasts` gained optional spec `start`, `visual`, `finish` callbacks, receiving the existing ability state as the last argument. `beforeCast` also receives state as its fourth argument. Existing specs retain their behavior.
- Caster entry checks absence of `vgctrl_s[aura]`; gaining the marker during an active channel does not cancel it. Channel cooldown runs from actual cast start, independently of its duration.
- There is also an older `arkpedia-enemy-channel.js` targeted travelling-pulse channel. Its link/target lifecycle and begin + pulse + recovery timing differ from the new fixed-budget SP channel; do not conflate them.

### Limos and child dependencies

- `blockedDeathSummons` in `arkpedia-enemy-blocked-death.js` captures blocking in the existing `killed` dispatch, before ordinary removal unblocks the unit. It uses existing `scatterFragments`, route and ground-placement helpers.
- It bypasses both before-zero branches when `e.mem.deathByFall` is true. Actual regular displacement sets this before invoking its fall callback, which may call ordinary `kill` while the blocker pointer still exists. A real-hole regression covers this.
- Queued requests hold victory and survive host removal. The normal/elite child IDs are `enemy_1277_sgman` / `_2`; their actual admitted behavior is loaded and used.
- `SPAWN_COUNTS` in `shared/arkpedia/enemy-runtime-plan.js` now recognizes `blockedDeathSummons: 'cnt'`. Its flat `params.key` exposes the dependency; missing child records are refused before module imports.
- Parent death passive and killed-log attachment are independent. Unblocked destruction records `sgcar_boom_direct`; both killed modes record `killed` while the corresponding native log remains attached.
- The death clip mapping is applied by an owned death hook after common ordinary-attack cleanup: `Die_1` normally, `Die_2` after entering the special mode.
- The special mode installs an **immediate passive**. Do not substitute the retained Die_2 OnAttack artwork event for that installation.

## Likely next work, not yet implemented

**How to pick the next family.** Rank unadmitted enemies by how many blocked stages list them (`data/arkpedia-content-inventory.json` blockers) and prefer families whose base and `_2` records share one mechanism. Only 108 blocked stages are blocked by enemies alone; most also need stage mechanics, so stages become ready mostly in the stages phase. Report the inventory's ready count per batch.

**Order: bosses that unlock stages first (owner's decision, 2026-11-17). Since 2026-11-23 the owner wants batches to continue one after another without asking first; report each batch.** 95 blocked stages are blocked by enemies alone, and 66 of them wait on a single family each (39 families, mostly story bosses): ~~Emperor's Blade `enemy_1520_empgrd` (5 stages)~~ (done), ~~Andoain `enemy_1527_martyr` (5)~~ (done), ~~The Leader `enemy_1536_ncrmcr` (4)~~ (done), ~~Mandragora `enemy_1523_mandra`~~ (done), ~~'Awaken' `enemy_1531_bbrain`~~ (done), ~~Mephisto `enemy_1514_smephi`~~ (done), ~~The Big Ugly Thing `enemy_1512_mcmstr`~~ (done; 3 each), ~~Manfred `enemy_1528_manfri`~~ (done; 4 of 5, H10-3 waits on its aura), ~~Theresa `enemy_1554_lrtsia`~~ (done; 2 of 3, H14-4 waits on Patriot and its environment), ~~Patriot `enemy_1506_patrt`~~ (done; 7-18 and its Challenge; his other stages wait on other work), ~~Talulah `enemy_1503_talula`~~ (done; H8-2, JT8-2 and its Challenge; the Fighter `enemy_3002_ftrtal` is a parked neutral route actor), ~~FrostNova `enemy_1505_frstar`~~ (done; 4-10; its Challenge waits on the `ebuff_skill_radius` rune). The story-boss list above is done, and so are the cheap single-stage unlocks (~~Lost Colossus `enemy_2003_rockman`~~, ~~Jetman `enemy_2004_balloon`~~, ~~Wandering Puppet `enemy_2013_csbot`~~; done, ISW-DF b-1, b-2, b-4). 36 stages are now blocked by enemies alone (inventory, 2026-11-23). Next by stage count: ~~`enemy_1183_mlasrt`~~ (done; AW-S-1, VEC-SP03), ~~`enemy_1305_mhslim`~~ (done; VEC-A), ~~the Nethersea pair `enemy_1233_dsshtr`/`enemy_1231_dsrunr`~~ (done; SN-1/SN-2), then the multi-family stages (~~TG-8~~, ~~HE-EX-1~~, ~~BP-EX-3 Challenge~~ done; ~~BP-5, BP-EX-3~~ done with the Heralds). Next, the single-family ones: ~~Basorobeast `enemy_1307_mhrhcr`~~ (done with Gravorobeast; TG-7 and its Challenge), ~~Hard-Snouted Fieldmus `enemy_1395_dhxts_2`~~ (done with Fieldmus; VEC-SP04, VEC-SP05), the miner guerrilla `enemy_3010_mcreep` (CG-3, two variants; it is an ALLY-side route actor, `_sideTypeIndex` 2, so it waits for the allied-route-actor concept below), then single stages: ~~Trimounts City Defender `enemy_1326_cbagen`~~ (done with the Captain; CW-1), ~~'Crossroads' Production Model `enemy_1331_cbsisy`~~ (done with the Prototype; CW-6; debris pushing refused on `tile_ristar*` stages), ~~Toxocellular Drifter `enemy_1435_dsflys`~~ (done with the Allotropic Drifter; BP-1; its straight-alpha body art waits on a reviewed straight-alpha model path, so BP-1 shows a labelled marker). 463 unsupported records appear in no blocked stage. Parked until their engine concept is built: attached enemies (talisman trio `enemy_2101_dyspll`/`2103_dykens`/`2102_dytmbr`), allied route actors (`enemy_10061_cjglon` with `enemy_10062_cjblon`, `enemy_3004_speople`), the Mobile Tactical Hangar (`enemy_1141_merbow*`). `enemy_2102_dytmbr` absorbs a talisman (`便符`) that `enemy_2103_dykens` attaches; do them together. CN-only records are now admissible through the template fallback. `enemy_2119_dyshhj*` blocks 154 but has five mechanisms. **Tactical Crossbowmen** (`enemy_1141_merbow*`, 63 stages) are one chain with the Mobile Tactical Hangar device and the Scrap drones: `AirSupportAtk` (once, before the first attack) selects the unit carrying `trap_airsup_base` anywhere and summons `enemy_1145_atkspd` (`_2` for the Leader) from it; 46 of their 50 stages place the Hangar. Do them with the Hangar in the stages phase.

**Main story first (owner, 2026-11-23).** Unblock main story stages (`0-*` to `17-*`, `h*`, `tr-*`, their Challenge/adverse variants) before other content, earliest chapters first. On 2026-11-25: 409 of 572 available (inventory ids matching `^(\d+-|h\d|tr-)`) (6-7 and H5-4 via Faust, 5-10 and its Challenge via Mephisto, 6-16, its Challenge and H6-4 via Winter's Scar, H7-4 via the sparse-level skill overlay, 11-9/11-14/11-18 adverse via two rune forms, 10-6/10-14/13-5 adverse via the artillery charge, H10-3 via Manfred's aura, 10-4 adverse via artillery instances, 10-5/11-1/11-13 and its adverse via unnamed hidden groups, TR-8 via its hidden supply card, H8-4 and JT8-3 via the Black Snake, 0-6 Challenge via `cbuff_initial_cost`: 11 starting DP, checked in game by the owner on 2026-11-24, H11-2, H11-4 adverse, 11-20 and its adverse via the Steam Knight, 11-19 via Steam Knight S and placed Guards, 12-2/12-6/12-8/12-17 and their adverse variants, TR-22 and TR-23 via the chapter-12 sight and identification, then 12-3/12-4/12-7/12-10/12-12/12-13/12-14/12-18 and adverse variants via the Sentry Spy, 12-5/12-9/12-15/12-19 and adverse variants and H12-2 adverse via the Armed Spy, 12-16 via Eblana and the Damazti Cluster, 12-20, its adverse and H12-1/H12-3/H12-4 adverse via the 'Damazti Cluster' boss). M8-6 and its Challenge followed via the Shieldguard on 2026-11-25, then R8-3, R8-8 and their Challenges via Talulah, the Fighter, then 13-12 and its adverse via the Bloodcalling Altar, then 13-7, 13-20, their adverse and TR-24 via the bombs, then 13-10 and its adverse via the Boneguard bomb stop, then 13-14 and its adverse via the Blood Collectors (426 of 564 by mode), then H13-2 adverse via the Boneguard Fluxcasters (sub mode; SE-7 and VEC-SP07 are activity stages), then 13-17, 13-18 and their adverse via Commander Ulšulah (430 of 564 by mode; SE-8 too); then 13-8, 13-11, 13-15, 13-16, 13-19 and their adverse via the Altar instance shapes (440 of 564; H13-1 adverse too); then 13-21 and its adverse via Duq'arael and the Throne of Blood (442 of 564; chapter 13's main story complete); then 14-12 and its adverse via Light of Glory and the slug alias (444 of 564); then 14-10 via Charles Lynch, the storm shrink, deck cards and successor actors (445 of 564); then 14-11 and its adverse via Logos's preset module (447 of 564); then 14-20 and its adverse via the presentation-only enemy sign environment and Duq'arael's 30% Sanctuary (449 of 564; H14-4 adverse too); then 14-18 and its adverse via the Kindling Revenant, its guns, cores and beam system (451 of 564; chapter 14 left: 14-22, a non-interactive scripted scene set aside for the owner's decision, and H14-3 on the same boss, waiting for the owner's in-game check of the beam rule); then 15-4 via the PRTS control system accepted where a level gives it nothing to do (452 of 564); then 15-9 and 15-15 via the Intrusive Call's grab orders for ordinary enemies (454 of 564); then 15-10, 15-17 and 15-18 via the Weakening Node and the hand's activate order (457 of 564); then 15-5, 15-6, 15-8, 15-12, 15-13, 15-14, H15-1 and H15-2 via the static forms (463 of 564; chapter 15 left: 15-2, 15-3, 15-7, 15-11, 15-19, 15-20, H15-3, H15-4, TR-26); then the six-star variants of 15-4, 15-5, 15-9, 15-10, 15-12, 15-13, 15-15, 15-17 and 15-18 via the base conditions (472 of 564); then 15-3, 15-7, 15-11 and six-star 15-3 and 15-11 via the level-placed drink machines (477 of 564; chapter 15 left: 15-2, 15-19, 15-20, H15-3, H15-4, TR-26 and six-star 15-6, 15-7, 15-8, 15-14, 15-20); then TR-26 via the grabbed squad and six-star 15-6, 15-7, 15-8 (481 of 564); then H15-3 (sub mode, so main stays 481 of 564); then 15-20 and its six-star variant via PRTS, Source Code and the Mimic Machine (483 of 564; H15-4 too); then six-star 15-14 via the Originium crystal bursts (484 of 564; chapter 15 left: 15-2 and 15-19, both scripted scenes for the owner's decision); then 16-2 and its six-star variant via the Miner Guerrilla and the idle pollution system (486 of 564; CG-3 and its Challenge too); then 16-3 and its six-star variant via Toxic Pollution, its three devices and the Army Infiltrator (488 of 564); then TR-27, 16-4 and its six-star variant via the Army Shieldguards, Crossbowmen and Phantom (491 of 564; CG-S-2 too); then 16-5 and 16-7 with their six-star variants and 16-6 via the Army Commanders, Artillery and Fortbreaker (496 of 564); then 16-8 and 16-10, 16-11, 16-14, 16-15 with their six-star variants via the Abnormal Originium Slug and Manglerbeast (505 of 564); then six-star 16-6 via a rule fix (506 of 564; H16-1 and H16-3 too, side mode); then 16-17 with its six-star variant and 16-18 (509 of 564); then 16-12 with its six-star variant via the Rampaging Abnormal Manglerbeast (511 of 564; H16-2 too, side mode; then six-star 16-8 via the barrier-size stage multiplier `BARRIER_SIZE` in `enemy-abnormal-features.js`: 1,254 available, main 512 of 564); the id pattern above does not count the `m8-*`/`r8-*`/`jt8-*` stages, so use the inventory's `main` mode as well. Open, with no source answer yet:
- **Allerdale's Guard fixed (2026-11-24):** the card now aims at the ally it faces, shields its 3x3 for 10 s about 3.2 s after deployment, then leaves (it used to shield its own 3x3 at once, forever). 24 stages republished. `docs/STAGE-ALLERDALE-GUARD-REVIEW.md`; not yet checked in game.
- **11-19 done (2026-11-24):** Steam Knight S (`enemy_1534_stmkgt2`), placed Allerdale's Guards keyed by alias, the checkpoint branch; `lk-dp-d` and `vi-5` opened too (single-activation interval). Chapter 11 is complete. **Chapter 12 (started 2026-11-24):** the sight system and identification are built for the Pathfinder Spy and Norport Civilian; 12-2, 12-6, 12-8, 12-17 (and adverse), TR-22, TR-23 published. The Sentry Spies and `wdnjd_2` followed (12-3, 12-4, 12-7, 12-10, 12-12, 12-13, 12-14, 12-18 and adverse variants). Then the Armed Spy and `wdfmr_2` (12-5, 12-9, 12-15, 12-19 and more). Then 12-16 (`wdncr`, `wdslms`) and 12-20, its adverse and H12-1 adverse (`wdslm` family). Then H12-3/H12-4 adverse (the hard-level summon `P1SummonHLevel` on `branch_3`; H12-4's 35 s burst). Chapter 12 is complete. `docs/STAGE-CHAPTER12-IDENTIFICATION-REVIEW.md`.
- **6-17** is a training cutscene (`isTrainingLevel`, no deployment, 1 life point; Amiya, Ch'en and Swire appear on script between story lines) with the story-only FrostNova S (`enemy_1510_frstar2_s`). Parked: no gameplay to simulate.
- **4-10 Challenge** `ebuff_skill_radius` (×1.49, global). FrostNova's selectors are not scalable and her blast range is the blackboard `range_radius`, so which radii scale is not settled (see `docs/ENEMY-FROSTNOVA-REVIEW.md`).

- **Artillery charge (fixed 2026-11-23):** the Sarkaz drones and Heirbearer Artificers now charge `trap_058_gunctrl`; 14 published stages became harder and closer to the game. See `docs/ENEMY-ARTILLERY-CHARGE-REVIEW.md`.

The largest main-story unlocks still ahead are the chapter-15 controller `env_v060_mainline15_prtsCtrl` (sole blocker of 23 stages: 15-4/5/6/8/9/10/12/13/15/17 and their six-star variants, 15-19, H15-1, TR-26) and the chapter-12 sight system (41).

**Chapter-15 controller research (2026-11-23).** The controller is the prefab `env_v060_mainline15_prtsctrl` in the CN bundle `battle/prefabs/[uc]envsystems.ab` (md5 `6e5b86ee21792929fa22dff115ca0009`, cached under `.cache/arkpedia/cn-native-source/bundles/`). Its config:
- PRTS is the hidden enemy `enemy_10072_mpprhd`. It drags units from `tile_mpprts_enemy_born` tiles (spawn check 0.01). The tile it drags from gets the portal effect, and the target position gets a crosshair.
- `_enemyTrapKeyPairs` turn a dragged enemy into an enemy-side trap on high ground. Catapult `mpcata` becomes `trap_229`, or `trap_230` for the `_2` tier. Grounder `mpgrou` becomes `trap_231`/`232`. Mage `mpmage` becomes `trap_233`/`234`. The Weakening Node enemy `mpweak` becomes the ally-side `trap_227_mpweak` on either tile height.
- Buffs `enemy_mpprhd_action_end` and `enemy_mpprhd_subaction_fail` go to PRTS.
- There is a "PRTS error" event and UI, and a writer that prints one line per 0.15 s, 25 lines at most.

PRTS wiki `弱化节点(装置)` describes the node:
- `trap_227_mpweak`, ally camp, 10,000 HP, cost 10, range x-4, skill 弱化 at 30 SP.
- When PRTS activates it, operators nearby get −50% DEF and RES for 20 s.
- The player can pay 10 DP to activate it instead, giving enemies nearby −50% DEF and RES for 30 s.

Still missing: how PRTS chooses what to drag, where it drops it and when (compiled controller code), and the three trap families' attacks. This needs its own multi-part batch: the traps, the node device, and then PRTS's drag AI, the last needing a source for its rules.

**Straight Shot, remaining.** The crossbowmen and Mateo's first two guards are done. Captain Mateo (`enemy_1551_bolicp`, 2 levels) and his ammo guard `enemy_1409_bdguad_3` block only about 3 stages each, and Mateo is a large boss batch (inspected 2026-11-16, nothing extracted): two forms with `Reborn` at another location; `CrossAttack` of 10 bolts whose last one lowers DEF (`def` −100/−150) after a Begin/Loop/End channel; `SmokeBomb` smoke fields that make enemies invisible for 30 s (one use); `Shotgun` stuns for 6 s using ammo (SP 6, no recovery); `CallBdguad` gathers the guards and holds them for 30 s; `DmgResist` and `Attack` talents. Reuse `straightShotTargets`, `fireStraightBolt` and explicit `releases`. Expose (`enemy_1402_tgshd*`, `enemy_1407_hummbd*`) applies `enemy_tgshd_exposed_mark`, which the selection already honours.

Father Agenir (`enemy_1284_sgprst`) is done, and so are the Blood Debt controller and the Siracusan Civilian (below). `data/arkpedia-enemy-support.json` lists every unadmitted record with its missing reasons; 126 records have a single missing reason.

### April Fools (FunLive) target collectors, inspected but not started

Ten records have a single missing reason, an unclaimed native ability: `enemy_5012_mstntd`, `5014_dmanfd`, `5017_dwarfd`, `5019_hmotfd`, `5020_hslrfd`, `5022_smbone`, `5023_smbtwo`, `5024_divmfd`, `5025_bmbdfd`, `5026_icedfd`. All have ATK 0 and range 0. Findings from the pinned prefabs and Global templates (inspection only, nothing retained or admitted):

- Nine carry a `FoolsCollector` ability (script `-4234909118878081699`, immediate buff, no selector). It is never self-triggered: the mode's `funlive_collect_info` buff calls `TriggerAbility('FoolsCollector')` on a photographed unit and records a non-rare target when the unit has no such ability. The ability's buff judges once at start and calls `CollectTargetInfoFunLiveModeOnly` with a rare flag: `judge_not_moving` (dwarfd, smbone, smbtwo), `judge_is_moving` (hmotfd, divmfd, bmbdfd, icedfd), `judge_in_water` on `tile_deepsea` (hslrfd), `checkpoint` back-to-front index 1 (dmanfd). The collecting mode controller is stages-phase work, like the Blood Debt controller. A faithful enemy-side component is an externally triggered collector with a registered mode sink and no effect without one; it must not be claimed as an inert visual.
- `IfEnemyIsMovingBySelf` and the back-to-front checkpoint index need a stated reading; the engine's `e.moving` is the nearest fact for the first. Neither was established from method bodies.
- Wrinkles per record: dwarfd swaps its animation keys (Idle plays `Attack`, Attack plays `Idle`); hmotfd has block volume 3 and a limited `buff_swim` marker with lifetime 0; hslrfd keeps the Dockworker `Drown` talent component (`enemy_hvyslr_drown`) without a record talent, and its collector is a common ability; divmfd has two modes; bmbdfd and icedfd attack through `MockCombat`; mstntd has no collector, only visual passives and a death-audio buff (`funlive_mstntd_death[audio]`). smbone and smbtwo are the plain cases: ordinary melee packet, collector, and an `NpcEffect` buff (17 s and 32 s) that on finish leaves a 30-second `funlive_npc_angry_effect` marker.
- Bodies resolve to existing skeletons (for example `enemy_1159_swfmob`, `enemy_1163_hvymot`, `enemy_1259_durwar`), so the clock wrapper must name the source skeleton, as `funlive-caster-animations.mjs` does, and the models import as explicit aliases.

### Hui-Ming (yin-yang) family: account and tile controller built, five records left

The user approved building the shared attribute system on 2026-11-16. `arkpedia-hui-ming.js` holds the account and sixteen records are admitted (six plain, the Fury pair's opposite-attribute scale as an optional `bonus`, the 'Stabby' pair's opposite-attribute target preference, the 'Blindey' pair's same-attribute blocking through `pairedBlockerBuffs` with several pairs, the 'Smarty' pair's blasts through `huiMingBlast`, and the 'Envy' pair's charged tile shift through `huiMingChargedShift`); see `docs/ENEMY-HUI-MING-REVIEW.md`. The remaining five `talent:yinyang` records: the 'Envy' variant `15081_dqmage` (inspected: its prefab has `Trace` and `TargetSelector` components and neither the `ChargeAttack` nor the `YinYang` object, so it belongs with the Trace-mode family), the 'Free' boss (`1517_xi`, `5054_dqxi`), and `15008_dqspsb` and `15082_dqklr`, which carry extra `Trace` and `TargetSelector` components of another mode (24 records list `talent:Trace` as missing). Extend `'talent:yinyang'` in `enemy-features.js` per family; `huiMingAccountNative` and `huiMingBlackboard` are exported for that. Operator attributes come from stage tiles and devices, which is stages-phase work.

The 'Smarty' pair is admitted; its source facts and boundaries are in `docs/ENEMY-HUI-MING-REVIEW.md`.

**Hui-Ming tiles (user approved building the tile system, then wiring it into stage compilation, on 2026-11-16).** `arkpedia-hui-ming-tiles.js` is the battle-level controller. Stage compilation now installs it: `data/arkpedia-hui-ming-tile-source.json` retains the three tile prefabs (`tools/arkpedia/extract-hui-ming-tiles.py`, `--check`), `tools/arkpedia/stage-hui-ming.mjs` gates them by digest, `shared/arkpedia/stage-hui-ming.js` compiles a geometry's tiles into `stage.huiMing`, `compileStage` requires the program, and `StandardBattle` installs it. See `docs/STAGE-HUI-MING-TILES-REVIEW.md`. 30 of 34 source geometries compile; four are refused for unknown tile data. **No original Hui-Ming stage is published yet**: the 'Who is Real' stages still need reviewed alias contracts for their stage-local enemy variants (`tools/arkpedia/stage-enemy-aliases.mjs`, `FEATURE_ALIAS_CONTRACTS`), the `trap_026_inverter` device, and the per-stage original level caches (`content:rules`), which are missing on the Mac. The pinned stage library and the content inventory were not regenerated. The 'Free' boss has not been inspected.

The private inspections named in earlier versions of this file lived in the old container's ignored cache and are gone. Re-extract with `tools/arkpedia/inspect-native-enemies.py` when needed; they were inspection aids, **not admission**.

### Blood Debt (done 2026-12-09)

The Vengeful Mafioso controller (`trap_092_vgctrl`) and the Siracusan Civilian (`enemy_3004_speople`) are implemented and admitted. See `docs/STAGE-VGCTRL-REVIEW.md`: what was decoded, what was inferred, and the remaining refusals (scheduled IG-2/IG-12 controllers, multiple controllers). 32 Il Siracusano stages became available.

Other previously inspected, still gated families include racing actors, Carnevale conditional targetability, Blighted-area pollution actors, dream tile/link actors, and special scenario dummies. Empty handbook text is not evidence that their native controllers are inert.

## Reproduction and guardrails

- **Never edit `tools/arkpedia/public-review-server.mjs`.** Verified SHA-256:
  `127fb1b74be89d0a35e6bfa4e3d35927d170fa4d3129287f6c523114c5bcaa22`.
- Preview is `http://127.0.0.1:3185` (`HOST=127.0.0.1 PORT=3185 node scripts/start-arkpedia.mjs`).
- Python: the venv built above (`.cache/arkpedia-venv/bin/python`). Animation wrappers need `ARKPEDIA_PYTHON` set to it; system Python lacks Unity extraction dependencies.
- Canonical source data: the sibling `arkpedia-data/source/data` checkout; native bundles: `.cache/arkpedia/cn-native-source`.
- Prefabs are pinned CN; retained buff templates are pinned Global. Since 2026-11-17 (owner's decision) a template key Global does not ship is taken from the CN table pinned at the prefabs' commit; Global stays authoritative for every key it has, and each fallback key is listed in `cnTemplateKeys` of `data/arkpedia-enemy-native-abilities.json`. Never replace a Global template with CN.
- `nativeComponents` groups only non-referenced components by name. Use `$ref` and `$siblings` for referenced components. `$ref` ignores file ID, so source gates must explicitly require local references where appropriate.
- Source gates/clock files must be added to the support/runtime-plan input hash lists.
- Generators run sequentially:

```sh
set -e
node tools/arkpedia/enemy-support.mjs
node tools/arkpedia/enemy-runtime-plans.mjs --write
node tools/arkpedia/native-buff-programs.mjs --write
```

- If a shared source contract used by device compilers changes, their source digest may become stale. An enemy-only talent helper was deliberately kept in `enemy-talent-binding-contract.js` so adding it did not invalidate device compilation through `enemy-outcome-contracts.js`.
- Natural buff expiry calls `onExpire`, not `onRemove`; `_tickBuffs` invokes a due pulse before expiry. A five-second/one-second buff can emit five pulses.
- Independent same-key buffs need an explicit high `maxStacks` when they must coexist; default max is one and can evict the older instance.
- Use `grid.setTile` to replace a tile in tests; legend tile objects are frozen/shared.
- Node `--test` can ignore nonexistent file arguments. Find actual test paths with `rg --files test` before running a batch.
- Avoid printing/diffing huge compact JSON or grepping a full one-line JSON document. Parse it and print bounded summaries.
- Do not rehash historical review receipts after later source changes. Their hashes describe their reviewed commit. Later broad-test completion may be added as a separate verification field without rewriting source hashes.
- Use `set -e` for check/commit command sequences. Do not stage ignored native caches, virtual environments, temporary logs or credentials.

### Focused checks and broad baseline

```sh
set -e
node --test test/arkpedia-famiglia-limos.test.js
node --test test/arkpedia-enemy-runtime-plans.test.js test/arkpedia-enemy-runtime-loading.test.js
node tools/arkpedia/enemy-support.mjs --check
node tools/arkpedia/enemy-runtime-plans.mjs --check
node tools/arkpedia/check-stage-library.mjs
```

Broad suite when justified by shared changes:

```sh
node --test --test-concurrency=2 test/sim/*.test.js test/content/*.test.js
```

### Native inspection, models and browser review

```sh
$ARKPEDIA_PYTHON tools/arkpedia/inspect-native-enemies.py \
  --enemies enemy_1284_sgprst --out .cache/arkpedia/agenir-native-inspection.json
```

For a new family, add exact retention scopes to `extract-enemy-native-abilities.py`, extract, then create an animation wrapper using verified skeleton IDs and the actual art bundle. Recent Famiglia bodies use `refs/arts/enm_art_11.ab`; prefab bundle numbering does not imply art bundle numbering.

```sh
$ARKPEDIA_PYTHON tools/arkpedia/extract-native-enemy-models.py \
  --ids .cache/arkpedia/FAMILY-ids.json \
  --out .cache/arkpedia/FAMILY-models --native-bindings
```

Import into the asset repo with `scripts/import-original-models.mjs`, validate with `scripts/validate.mjs`, commit/push main, then publish the exact commit in the simulator:

```sh
node tools/arkpedia/enemy-artwork.mjs --commit ASSET_COMMIT \
  --ids .cache/arkpedia/FAMILY-ids.json --write
```

Artwork publication also updates MVP/operator metadata and writes new enemy definition objects. Include those generated files, but do not republish pinned stage graphs during the enemies phase.

The old container's ignored review helpers are gone. Committed replacements: `tools/arkpedia/review-enemy-artwork.mjs` for galleries (`ARKPEDIA_REVIEW_ORIGIN`, `ARKPEDIA_REVIEW_CHROME`, `ARKPEDIA_REVIEW_IDS_FILE`, `ARKPEDIA_REVIEW_OUT`) and `tools/arkpedia/review-father-agenir.mjs` as the template for a controlled battle fixture: it serves the app through `public-review-server.mjs`, injects one compiled enemy record before the battle starts, deploys a benched operator as the target and drives the battle from the page. A plain ally-side device is not a valid enemy target. Run them headless against the preview on port 3185; on macOS set `ARKPEDIA_REVIEW_CHROME` to the Chrome binary. Inspect the screenshots explicitly.

The public native research checkouts under `/tmp` belonged to the old container. If they are cloned again: prefer small known `git show` paths; broad promisor searches can trigger large fetches. Declaration dumps are not method bodies, archived static evidence is not fresh native extraction, and neither establishes live hotfix/frame parity.
