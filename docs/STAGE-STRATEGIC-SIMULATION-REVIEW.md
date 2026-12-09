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

144 of the 180 single conditions build, and 258 of the 360 sets. The conditions that do not build are shown greyed out with the compiler's reason. They need mechanics not built yet:

- **Environment buffs:** `env_gbuff_new_with_verify` (e.g. `enemy_attr_up_no_enemy_in_range`).
- **Hidden groups:** groups switched on and off together.
- **Operator rules:** character `attack_speed` rules; additive enemy `max_hp`; token cost additions; `cbuff_excluded`; a cost-recovery rule with class targeting.
- **Enemy skills and tiles:** skill multipliers for some enemies; `map_tile_blackb_mul`.

## Tests

`test/arkpedia-strategic-simulation.test.js` covers:
- **Set rules:** sets, the URL form and refusals.
- **The decoded addition:** every rule of the alias changes, only shared keys, and selectors are ignored.
- **15-10 condition 1a:** Guards excluded, basic multipliers raised, and the library entry.
