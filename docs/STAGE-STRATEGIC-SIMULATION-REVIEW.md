# Strategic Simulation (six_star) review

## What it is

From Episode 15, each story stage has Adverse Combat and, on top of it, Strategic Simulation. In the stage table the stage is `main_15-09` (difficulty NORMAL, `diffGroup` NONE) and its copy is `main_15-09#s` (difficulty SIX_STAR). Both use the same level file, `level_main_15-09`. There is no `easy_`/`tough_` twin from Episode 15 on, and no `diffGroupTable` row.

The copy turns on the level's SIX_STAR runes. Its page shows `sixStarBaseDesc`, the stage's fixed condition, plus four optional conditions:
- `advancedRuneIdList1`: `_1a`, `_1b`;
- `advancedRuneIdList2`: `_2a`, `_2b`;
- `sixStarRuneData` gives each one's text and its key, `rune_level1_1` … `rune_level2_2`.

At most one condition per level can be chosen. This rule comes from the player; the native code does not show it. The game's selection logic sits in the UI/Lua layer, and the only trace in GameAssembly is the string `STAGE_SIX_STAR_RUNE_CANNOT_SELECT_TIP_FORMAT`.

**The page labels** follow the game: Adverse Combat / Strategic Simulation from Episode 15; Standard Environment / Adverse Environment in 10–14; Normal / Challenge Mode in 0–9.

## The conditions' runes

A level's `optionalRunes` hold each condition's runes, all SIX_STAR, each tagged `six_star_rune_alias` with its key. Almost every condition also has an `add_other_rune_blackb` rune naming the basic condition, usually `sixstar_basic_attribute`. That rune adds ATK +0.1, DEF +0.1 and HP +0.2 to the basic condition's multipliers.

`add_other_rune_blackb`, decoded from GameAssembly (`ROtherRuneBlackboardAdd::PreprocessRuneData` 0x180a43d20, `Blackboard::AddBlackboardStrictly` 0x1821649d0):

- **When it runs.** It runs when the level loads, before any rune takes effect (`BattleController::LoadGameWithRune` → `RuneManager::PreprocessRuneData`).
- **Which runes it changes.** Every rune whose `rune_alias` equals its own, of any kind. The other pre-processing runes (target mask 0x80: add, assign, exclude) are skipped.
  - On 17-3, the operators' HP x0.8 shares the alias. One condition makes it x1.0, while the enemies' x1.2 becomes x1.4.
- **Which numbers it changes.** It walks the target's numeric keys; each key the addition also has becomes target + addition. A key the target lacks is ignored. The addition's selectors (`enemy`, `enemy_exclude`) are never read.
- **Order.** Several additions commute, so their order does not matter.

The compiler drops the tag and applies the additions in `withStrategicConditions` (`shared/arkpedia/stage-rules.js`). The other runes compile as the level's own SIX_STAR rules.

## Build and play

- **Compiling the sets.** `planStage` compiles the whole stage again for each of the 8 allowed sets: each condition alone, and the 4 level-1 + level-2 pairs. Each set is a stage of its own because conditions switch hidden enemy groups, which the build compiles into the waves.
- **The library entry** carries `strategic`, holding the condition texts and, for each set, its bundle or the reason it does not build. Shared components are stored once.
- **The page.** The briefing shows the condition and the picker. A choice is the URL parameter `ss=1a,2b`; `applyStage` loads that set's bundle, and the battle note names the chosen conditions.
- **Text.** The texts live in `data/arkpedia-strategic-simulation.json`: the global client's English for all 45 stages, from ArknightsAssets/ArknightsGamedata (`en/gamedata/excel/stage_table.json`). The CN stage table pins the stage and condition identities the levels use. The Kengxxiao global mirror stopped at 2025-11-13 (before Episode 16 reached global), so it is not the text source.

## State

All 180 single conditions build, and all 360 sets. Every set runs 600 s in battle with no engine error (`sssmoke.mjs`).

Mechanics added for them, each checked against the client:
- **Hidden groups:** `Scheduler.Init` (0x1806d8ed0) adds the enabled groups, then removes the disabled ones, so a group both switched on and off stays off.
- **DP cost additions:** `CCostAdd.DoPreprocessChar` (0x180a36f90) adds to the unit's cost before battle, clamped at 0; redeploy increases apply on top. Tokens too.
- **Operator rules:** `attack_speed` multipliers and additions (deploy buffs and PRTS static forms); `cbuff_excluded` class bans; class-targeted cost recovery.
- **Enemy rules:** additive `move_speed`; skill blackboard additions (`enemy_skill_blackb_add`); all-skill cooldowns; talent and skill values declared per feature.
- **Tiles:** `map_tile_blackb_mul` on infection tiles.
- **Static-form range:** `char_talent_blackb_assign` on a PRTS static trap's attack range (15-12 1b).
- **Enemy-side buffs** (`env_gbuff_new_with_verify`, `LGlobalBuffNewWithUnitVerify`). The prefabs and templates are pinned in `data/arkpedia-native-stage-rules.json`. The rune's `enemy` / `enemy_exclude` / `char` lists pick the units:
  - `enemy_attr_up_no_enemy_in_range`: every 0.3 s, ATK up while no other Enemy is within range.
  - `enemy_period_hp_recover`: heals a share of max HP every interval.
  - `enemy_damage_scale_filter_hp_ratio[out]`: damage dealt to targets below the HP ratio is scaled.

## Tests

`test/arkpedia-strategic-simulation.test.js` covers:
- **Set rules:** sets, the URL form and refusals.
- **The decoded addition:** every rule of the alias changes, only shared keys, and selectors are ignored.
- **15-10 condition 1a:** Guards excluded, basic multipliers raised, and the library entry.
- **Enemy-side buffs:** the native review, and the compiled lists and values for 15-10, 15-14, 15-12 and 15-7; the 15-12 static-form range.
- **Coverage:** every condition and pair builds.
