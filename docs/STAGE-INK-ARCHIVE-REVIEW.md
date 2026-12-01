# Ink-Stained Archive (CCB#5-1, `level_crisis_v2_05-01`): the base level, and 旺财

The Contingency Contract level of the ink event, opened as its **base level**: what the original level does with no contract chosen. The mode itself stays closed; this one level is opened by id. The printing, its characters, the Writing Knife and the event's enemies are in `docs/STAGE-INK-REVIEW.md`.

- **Sources:** the level file at the pinned game-data commit (`zh_CN/gamedata/levels/obt/crisis/v2/level_crisis_v2_05-01.json`, receipt `data/stage-rules/level_crisis_v2_05-01.json`); its stage record and geometry in arkpedia-data (the data pin was moved to `621ead96` for it); `cc-stages.json` for its code.
- **Code:** `build-stage.mjs` (`CONTRACT_BASE_LEVELS`, `stageModeOpen`, `contractStageSource`), `stage-ink.js` (`compileInkRule`'s three more keys, `inkContractBranch`), `stage-rules.js` (`char_cost_add`), `stage-branches.mjs` (the contract branch as a no-op), `enemy-wealth-features.js` and `arkpedia-enemy-wealth.js` (旺财).
- **Opens:** `level_crisis_v2_05-01` (1,358 available).

## What the base level is

- **Field:** 8 by 12, with tunnels, a hole and a fence. Character tiles: two Wealth, one Mountain, the rest empty. Life 3, 10 DP at the start.
- **Printing:** 18 of 38 SP at the start (first stamps at 20 s, then every 38 s). A Soldier tile summons one 操戈, not two (`camp_tile_summon_cnt`).
- **Cards:** the Writing Knife for 10 DP (20 less 10, the level's `char_cost_add`), and the six character cards.
- **Enemies sent:** 12 Serious 'Bitey' (`enemy_1123_spsbr_2`), 10 拔山, 9 挟潮·来, 4 云中墨贼·蚀, 4 浪里玄条: 39 in all. Their records are rewritten by the level: 操戈 3,500 HP / 300 ATK / 180 DEF, 挟潮 10,000 HP / 50 RES, 浪里玄条 29,000 HP, Serious 'Bitey' 3,500 HP / 330 ATK / speed 1.2, and a 饷事 gives 5 DP. Serious 'Bitey' also starts with neither of its two attributes here (`yinyang.dynamic` -1: its native start gives one only for 0 or 1). Nothing on this field gives an attribute, so its hits are never scaled by one: it is a plain enemy in this level.
- **Not sent without a contract:** the level's five hidden groups (`thief1`, `thief2`, `bashan`, `fish`, `frog`: 3 + 2 more 云中墨贼, 2 more 拔山, 6 more 浪里玄条, and all five 旺财) and its branch `cai_fish` (one 浪里玄条).

## 旺财 (`enemy_10058_cjfrog`, and 招财 `_2`)

Only the level's contracts send it, but the level lists its record, so it is built.

- It starts with one coin. With the coin its attack is a shot: ATK x 2 Physical (the Archive rewrites it to x 1.5, range 3.75) at a unit of the players' side on the ground within its range (2.5), landing 0.567 s into the 1.633 s clip.
- Once a shot was fired it has no coin: it only fights what blocks it, at 100% ATK.
- Its skill Prey (first after 2 s, then every 4 s, the clock running from the start): a 无谓 or 饮啄 within 1.5 is removed, and when the 2 s cast ends it has a coin again. Neither of those two is built, and the Archive has none.

## Inferences, for the owner to check

- **The base level.** A Contingency Contract level is never played with no contract in the game's ranking sense; this is the level as its file runs when no contract adds anything. Hidden groups are off unless a rule switches them on, as in every other level.
- **`cai_fish`.** Nothing in the level or the printing system runs this branch, and no pinned buff template names it, so it is read as one of the contracts'. The site's contract archive (not a pinned source yet, see below) agrees: the contract 环境：浪中大鳞 (`char_tile_summon_1`) runs it each time a 饷事 reaches the objective, summoning one 浪里玄条. It never runs in the base level.
- **`crisis_v2_comment` 1** in the rune changes nothing (a mark for the mode's own text).
- **The name** "Ink-Stained Archive" is written in the simulator (`CONTRACT_BASE_LEVELS`): the data's `cc-stages.json` row has the code `CCB#5-1` and no name. If the row gets a name, that one is used.
- **旺财:** it picks the latest-deployed unit in range (an enemy's ordinary order); the coin is spent when the shot is released, and kept if the target is gone before that; a removed 无谓/饮啄 is counted as killed, where PRTS says "as if it reached the end".
- **浪里玄条 and tunnels:** its search for the next tile does not know tunnels. In this level its routes reach their checkpoints over the tiles themselves (checked by running the level).

## The contracts (first slice: 19 of 64)

- **Source.** `data/arkpedia-ccb-contracts.json`: the level's slice of arkpedia-data `source/data/ccb/archive.json` at commit `3b6473b5b0` (branch `feat/ccb-helper-season5`), copied by `tools/arkpedia/ccb-contracts.mjs` with its origin and a digest. The archive is not on arkpedia-data `main`, so it cannot come through the stage library's data pin; when it is, read it from there and drop the copy. That commit is pushed and immutable, but a rebase of its branch could leave it unreachable. The slice was compared with the archive's own upstream (`pfyy/OpenBachelorS` `data/crisisV2/crisis_v2_season_5_1.json`): for this level a selector only ever carries its class mask, tile-kind mask and height mask, so nothing is lost.
- **How a contract is compiled.** A contract is a list of runes. `shared/arkpedia/stage-contracts.js` turns each into a level rune (`contractRune`: the selector its kind is known with, or a refusal) and the one rule compiler reads it. At build time every contract is compiled against the level's own rules, and the stage carries the result (`stage.contracts`): each contract is `built`, with its runes, or carries the reason it is not.
- **How a selection is applied.** `applyStageContracts(stage, ids, compileStageRules)` at battle creation: it recompiles the level's rules with the chosen contracts' runes and rewrites the stage's battle numbers, rules and token costs. It refuses an unknown id, a contract twice, two contracts of one group, two that exclude each other, a contract that is not built, and any changed rule it does not know how to hand to the engine. In the client the selection is the address parameter `contracts=` with the contracts' rune ids, comma-separated (for example `?stage=level_crisis_v2_05-01&contracts=global_lifepoint_1,char_hp_2`).
- **Built:** Life Points 1 (`global_lifepoint_1`); natural DP at 1/1.333, 1/2, 1/4 of the rate (`global_costrecovery_1` to `_3`); squad of 10 or 7 (`global_squadnum_1`, `_2`); deployment limit less 2 or 4 (`global_pcharnum_1`, `_2`); redeployment time x1.75 (`char_respawntime_p2`); Guards and Supporters, or Casters and Specialists, at twice the DP (`char_cost_guard_1`, `char_cost_mage_1`); the Knife +10 DP (`tjgsd_cost_1`); the Mountain card +20 DP (`highland_losthp_1`); 3 or 6 tiles that take nothing (`forbid_location_1`, `_2`); every unit's HP or ATK less 20% or 30% (`char_hp_1`, `_2`, `char_atk_1`, `_2`).
- **Readings [inference]:** the HP and ATK contracts scale operators and their summons as they are deployed, not the Ridge; "risk" in the client is the sum of the chosen contracts' scores, without the groups' bonuses.

## Not built yet: 45 contracts

What is left needs more than the rule compiler: enemy numbers (the build writes them into each enemy's record), the hidden groups' waves and 旺财's record (not in the base stage), the printing's own contracts, and fourteen buffs whose definitions are client assets not extracted yet. In the source: the five hidden groups are five contracts' `level_hidden_group_enable` (`bashan`, `thief1`, `thief2`, `fish`, `frog`; the last also makes 旺财's range 1.5 times), and the rune kinds are `enemy_attribute_additive_mul`, `enemy_attribute_add`, `char_attribute_additive_mul`, `enemy_dynamic_ability_new`, `enemy_talent_blackb_add`, `enemy_weight_add`, `enemy_abnormal_immune`, `enemy_life_reduce_add`, `enemy_mode_range_extendable`, `enemy_reuse_existent_selector`, `enemy_change_select_target_source`, `assign_other_rune_blackb`, `map_tile_blackb_assign`, `global_lifepoint`, `global_cost_recovery_mul`, `global_deploy_cost_post_delta`, `global_squad_num_limit`, `global_placable_char_num_add`, `global_forbid_location`, `char_respawntime_mul`, `char_cost_mul`, `char_cost_add`, `level_hidden_group_enable`, and `env_gbuff_new_with_verify` with fourteen different buffs. The pinned buff table already has their templates (`crisisv2_05_cjfrog_switch_mode_multiple_times`, `crisisv2_05_tjgtsz_check_erase_mode`, `crisisv2_05_stun_on_hit_by_print`, `crisisv2_05_sp_recovery_down`, `crisisv2_05_withdraw_surrounded_character` and others).

## Checks

- `test/arkpedia-stage-ink-archive.test.js`: the rune's three keys; the Knife's cost rune; the contract branch's shape; the mode open for this level only, with its code and name; the base level's rules, rewritten records, cards and the exact 39 enemies of a whole run; one 操戈 for a Soldier tile and 5 DP for a carrier; 旺财's source review, its rewritten shot, its one coin, its melee state and Prey.
