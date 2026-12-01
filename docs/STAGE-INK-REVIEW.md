# The ink event's printing (TA stages): stamps, Wealth and Soldier characters, first four enemies

The first part of the ink event (PRTS 辞岁行, stages TA, client id `act49side`): the printing system `env_037_act49side_print_manager`, the character tiles `tile_character` / `tile_characterf` (PRTS 字格) with the characters Wealth (`Fortune`, PRTS 财) and Soldier (`Camp`, PRTS 兵), and the enemies 操戈 `enemy_10164_tjgxb`, 挽弓 `enemy_10165_tjggb`, 拔山 `enemy_10166_tjgdlb` and the friendly 饷事 `enemy_3012_tjgcb`.

- **Review:** `shared/arkpedia/stage-ink.js` (`inkNativeReviewed`, `compileInkRule`, `inkSupported`) and `shared/arkpedia/enemy-ink-features.js` (one native check for each enemy). Runtime: `server/sim/content/arkpedia-stage-ink.js` (`b.stageInk`) and `server/sim/content/arkpedia-enemy-ink.js`.
- **Sources:** the pinned client system, prefabs, templates and records; the attack clip's events (`tools/arkpedia/ink-animations.mjs`); PRTS's pages for the event, the tile and the four units. The system's rules are compiled code, so they are read from PRTS and marked `[PRTS]` in the code.
- **Opens:** TA-1 and TA-2 (1,340 available). Every other TA level waits for a character, card or enemy that is not built yet.

## What it does

- **Character tile:** low ground, melee units only, everything walks over it. The level writes a character on it, or none.
- **Stamp:** the system gains 1 SP a second from the level's starting SP (TA-1: 35 of 40, so 5 s, then every 40 s). Full, the stamps drop: every unit standing on a character tile takes True damage, 3,000 for an enemy and 1,000 for a unit of the players' side.
- **Print:** 0.3 s later each tile's character takes effect.
  - **Wealth:** one 饷事 appears on the tile. It is friendly, attacks nothing, walks to the objective and gives 7 DP there. It costs no Life Point and is not counted.
  - **Soldier:** two of the level's 操戈 appear on the tile, 0.3 s apart, and walk to the objective as enemies. They are not counted among the level's enemies; each costs a Life Point if it gets through.
- **What stops a print:** an operator (or summon) of the players' side, or a 拔山, standing on a character tile stops that tile and every character tile joined to it (up, down, left, right) from being printed. The damage still falls.
- **操戈:** another ground enemy (normal or elite, never a 操戈) within 0.8 with fewer than 3 layers gets one layer, and the 操戈 dies. A layer is 30% of the giver's ATK, 100% of its DEF and 100% of its RES; each further layer repeats the first one's numbers.
- **挽弓:** three shots an attack, at the clip's three events (0.733, 0.767 and 0.8 s of 1.167 s). At equal taunt it picks a unit standing on a character tile first.
- **拔山:** takes 40% of the stamp's damage, and stops prints as above.
- **Not built yet:** the characters Trigger (印), Highland (山), Food (食), Anchor (友) and the two that cannot be taken; the Writing Knife and the character cards; the Ridge; the other enemies of the event. A level with any of them stays closed (`inkSupported`).

## Inferences, for the owner to check in the game

- What a character summons appears on that tile and walks to the nearest objective.
- The stamp's damage falls the moment the SP is full; the characters take effect 0.3 s later, if nothing stops them at that later moment.
- A 饷事 standing on a character tile takes the allied damage (1,000) and does not stop a print.
- Each of 挽弓's shots lands as it is released (the projectile flies 10 tiles a second over at most its 1.9 range).
- A 操戈 that a Soldier tile summons gives its layer like any other.

## Checks

- `test/arkpedia-stage-ink.test.js`: the reviewed sources and the rune; which levels open; stamp times and damage; the Wealth carrier, its delay, exit and exact DP; Soldier summons; what stops a print, patch by patch; 操戈's layers and limits; 挽弓's three shots and preference.
