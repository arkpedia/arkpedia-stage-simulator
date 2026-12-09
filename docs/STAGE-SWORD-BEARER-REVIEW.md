# 15-2, Theresis, the Shadows of the Lord and Ascalon

15-2 is a scripted show fight. The player does one thing: use Theresis's skill when it is charged. This batch publishes 15-2.

Sources:
- the prefabs of the three devices (`trap_228_mptxs`, `trap_761_skzthx`, the skill `sktok_mptxs_1`), their buff templates and projectile (`data/arkpedia-sword-bearer-native-source.json`, from `tools/arkpedia/extract-sword-bearer-native.py`);
- the clip clocks (`data/arkpedia-theresis-device-animations.json`, `data/arkpedia-lord-shadow-animations.json`);
- Ascalon's and the Eyes of Priestess's prefabs and templates (`data/arkpedia-enemy-native-abilities.json`).

Reviews: `shared/arkpedia/stage-sword-bearer.js` and `shared/arkpedia/enemy-ascalon-features.js`. Runtime: `server/sim/content/arkpedia-stage-sword-bearer.js` and `server/sim/content/arkpedia-enemy-ascalon.js`. Test: `test/arkpedia-stage-15-2.test.js`.

## Theresis (`trap_228_mptxs`)

- **Appearance:** the level's first action switches her on. She holds `trap_mptxs_mark` (UNDEADABLE), and nothing harms her.
- **Disarmed at first:** for 22 s after she appears.
- **Attack (C1_Attack):** every 22 s after that. At its attack event (3.23 s) her sword-qi leaves to the right:
  - 10 tiles/s for 10 s, radius 0.5, through everything;
  - ATK x1 Physical.
- **Aura (`trap_mptxs_aura`):** an enemy-side ground unit about to be hit by a holder of the mark dies instead (InstantKill). Ascalon is the exception. A flying unit takes the hit.
- **Skill (`sktok_mptxs_1`, 13 SP, none at the start):**
  - **SP:** she gains 1 SP for each hit Ascalon lands on her (the hits are cancelled), and none while the skill runs.
  - **At the cast:** the level's branch `summon_trap` brings out the four Shadows.
  - **The slash:** the skill channels for 10 s. Its End clip's attack event comes 7.73 s after the cast, and her sword-qi leaves again then, carrying `trap_mptxs_s`, which finishes Ascalon's shield before the hit.

## Shadows of the Lord (`trap_761_skzthx`)

- Each Shadow is invincible and blocks nothing.
- **Hack:** 1.5 s after it appears, a channel of the rune `char_talent_blackb_assign`'s `duration` (8.5 s). Its End clip's attack event sends the same sword-qi in the Shadow's facing (ATK x1.5, with the same aura kill). It lands at the same moment as Theresis's.
- **Leaving:** it withdraws `live_duration` (10 s) after it appeared.

## Ascalon (`enemy_1566_mpascl`)

- **No ordinary attack.**
- **Descent (GlobalAttack):** 30 s after she appears, and only once. After 2.5 s, 13 hits on Theresis 0.2 s apart (ATK x1 Physical, all cancelled). They fill Theresis's skill exactly.
- **Shield:** every modifier on her is cancelled while she holds it. When Theresis's skill slash finishes it, she takes 70% of her max HP as Pure damage.
- **Mark:** after the shield is gone, every modifier on her is still cancelled, and she takes 11% of her max HP as Pure damage instead. The skill slash itself is the first such hit, so she drops to 19%. Theresis's ordinary attacks then finish her.
- **When she dies:** the Eyes of Priestess (`enemy_3009_mpprss`: flying, uncounted, presentation only) are killed 2 s later.

## Movement (`data/arkpedia-stage-action-clock-review.json`, status `script-consistency`)

The level's `moveMultiplier` is 0.5, and 15-2 runs at it (`movementOnly`). Unlike the other entries, this one is not a game recording. The evidence is the script itself:
- At the default x0.65 clock, the lead Colossus of each scripted wave has walked past Theresis (x ≈ 1.2 against her x = 2) by the time her slash leaves. The stage is then lost whatever the player does.
- At x0.5 it is at x ≈ 2.7, and the slash catches it.

The level is built to be won by the one skill. Only the level's own multiplier makes that possible.

## Readings [inference]

- No normal attack starts while the skill runs. One that falls due meanwhile starts when it ends.
- A Shadow is on the players' side from its appearance. Its first 1.5 s on the enemy side change nothing: it is invincible, blocks nothing and does not attack.
- The skill's `_timeMode` 3 fits Begin + Loop + End into the duration. That places both the Theresis skill slash and each Shadow slash at cast or appearance + 7.73 s.

## Autoplay

With the user's roster, the autoplay clears 15-2: all enemies defeated, no leaks. Its one action is Theresis's skill, cast when a row of Colossi is in front of her.
