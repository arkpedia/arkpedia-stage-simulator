# The ink event's printing (TA stages): stamps, Wealth, Soldier and Stamp characters, first five enemies

The first part of the ink event (PRTS 辞岁行, stages TA, client id `act49side`): the printing system `env_037_act49side_print_manager`, the character tiles `tile_character` / `tile_characterf` (PRTS 字格) with the characters Wealth (`Fortune`, PRTS 财), Soldier (`Camp`, PRTS 兵) and Stamp (`Trigger`, PRTS 印), and the enemies 操戈 `enemy_10164_tjgxb`, 挽弓 `enemy_10165_tjggb`, 拔山 `enemy_10166_tjgdlb`, 挟潮 `enemy_10167_tjgsfj` and the friendly 饷事 `enemy_3012_tjgcb`.

- **Review:** `shared/arkpedia/stage-ink.js` (`inkNativeReviewed`, `compileInkRule`, `inkSupported`) and `shared/arkpedia/enemy-ink-features.js` (one native check for each enemy). Runtime: `server/sim/content/arkpedia-stage-ink.js` (`b.stageInk`) and `server/sim/content/arkpedia-enemy-ink.js`.
- **Sources:** the pinned client system, prefabs, templates and records; the attack clip's events (`tools/arkpedia/ink-animations.mjs`); PRTS's pages for the event, the tile, the units, and the levels' own pages (TA-2, TA-3, TA-5, TA-6, TA-EX-1, TA-TR-1), whose "special terrain" section states the print's rules. The system's rules are compiled code, so they are read from PRTS and marked `[PRTS]` in the code.
- **Opens:** TA-1, TA-2 and TA-3 (1,341 available). Every other TA level waits for a character, card or enemy that is not built yet.

## What it does

- **Character tile:** low ground, melee units only, everything walks over it. The level writes a character on it, or none.
- **The stamps:** the system gains 1 SP a second from the level's starting SP (TA-1: 35 of 40, so 5 s, then every 40 s). Full, the stamps drop on every character tile: a unit of the players' side standing on one takes 1,000 True damage, a neutral or enemy unit 3,000.
- **Print:** 0.3 s later each tile's character takes effect, bottom row first, then leftmost column.
  - **Wealth:** one 饷事 appears on the tile. It is friendly (a neutral unit), attacks nothing, walks to the objective and gives 7 DP there. It costs no Life Point and is not counted.
  - **Soldier:** two of the level's 操戈 for each tile. All Soldier tiles of the field summon in one line, tile by tile, 0.3 s between each soldier. They walk to the objective as enemies, are not counted among the level's enemies, and each costs a Life Point if it gets through.
  - **Stamp (the Trigger character):** being printed does nothing. It has its own clock, one for the whole field (5 of 10 SP at the start, 1 SP a second). Full, it waits; once a unit that is no device stands on a Stamp tile, the print's SP is filled: the stamps drop at once, and both clocks start again.
- **What stops a print:** an operator (or summon) of the players' side, or a 拔山, standing on a character tile stops that tile and every character tile joined to it (up, down, left, right) from being printed. The damage still falls.
- **操戈:** another ground enemy (normal or elite, never a 操戈) within 0.8 with fewer than 3 layers gets one layer, and the 操戈 dies. A layer is 30% of the giver's ATK, 100% of its DEF and 100% of its RES; each further layer repeats the first one's numbers.
- **挽弓:** three shots an attack, at the clip's three events (0.733, 0.767 and 0.8 s of 1.167 s). At equal taunt it picks a unit standing on a character tile first.
- **拔山:** takes 40% of the stamp's damage, and stops prints as above.
- **挟潮:** checks once a second. Standing on an empty character tile it stops and casts (1.167 s); at the clip's event (0.667 s) the tile, if still empty, becomes a Soldier tile. It writes once in its life.
- **Not built yet:** the characters Highland (山), Food (食), Anchor (友) and the two that cannot be taken; the Writing Knife and the character cards; the Ridge; the other enemies of the event. A level with any of them stays closed (`inkSupported`).

## Inferences, for the owner to check in the game

- What a character summons appears on that tile and walks to the nearest objective.
- The characters take effect 0.3 s after the stamps, if nothing stops them at that later moment.
- A 饷事 does not stop a print, and it sets a Stamp tile off like any other unit.
- The Stamp tile's clock stops at full and waits for a unit.
- 挟潮 neither moves nor attacks while it writes.
- Each of 挽弓's shots lands as it is released (the projectile flies 10 tiles a second over at most its 1.9 range).
- A 操戈 that a Soldier tile summons gives its layer like any other.

## Corrected on 2026-12-01

The first commit (`c0a5b199`) had two readings wrong; the levels' pages on PRTS settle both:

- A 饷事 (a neutral unit) on a character tile takes 3,000 from the stamps, not 1,000. That is all its HP.
- Soldier tiles do not summon side by side: the whole field is one line, 0.3 s between each soldier.

## Checks

- `test/arkpedia-stage-ink.test.js`: the reviewed sources and the rune; which levels open; stamp times and damage; the Wealth carrier, its delay, exit and exact DP; Soldier summons and their one line; the Stamp tile's clock; what stops a print, patch by patch; 操戈's layers and limits; 挽弓's three shots and preference; 挟潮's write.
