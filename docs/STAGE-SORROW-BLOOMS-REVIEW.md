# 14-22, Theresia and Amiya

14-22 ("When Sorrow Blooms", `level_main_14-20`) is a scripted show fight. Amiya walks to Theresia and captures her. The player starts with Wisdel and her ward already placed and needs to deploy nothing. This batch publishes 14-22.

Sources:
- the prefabs, templates and projectiles of Theresia (`enemy_3007_lrssia`) and Amiya (`enemy_3008_lramiy`) (`data/arkpedia-enemy-native-abilities.json`, from `tools/arkpedia/extract-enemy-native-abilities.py`);
- their clip clocks (`data/arkpedia-sorrow-blooms-animations.json`, from `tools/arkpedia/sorrow-blooms-animations.mjs`, bundle `refs/arts/enm_art_19.ab`);
- the level's enemy overrides (HP, ATK, the immunities and the skill timings).

Review: `shared/arkpedia/enemy-sorrow-features.js`. Its header states the full native reading. Runtime: `server/sim/content/arkpedia-enemy-sorrow.js` (kinds `sorrowTheresia`, `sorrowAmiya`). Test: `test/arkpedia-stage-14-22.test.js`.

## Theresia (`enemy_3007_lrssia`)

- **No attack.** Every mode's attack never triggers. She holds `enemy_lrssia[mark]`, which Amiya's selectors look for.
- **Mode chain:**
  1. **switch2s1:** at 5 s, C2_Revive_Start for 1.33 s.
  2. **switch2s2:** the Animation channel, `revive_duration_p1` (5 s).
  3. **s1:** 0.1 s later, at about 11.43 s.
- **On entering s1 (`enemy_lrssia[AOE]`):**
  - 1000 Pure to every other unit of either side.
  - Enemy-side units are pushed with force 5.
  - Every unit gets move speed -1 for 1.5 s.
- **s1 skills:** each is cast once.
  - **summonShield (+5 s):** at the cast's attack event (0.867 s), four rings rise 0.3 s apart.
    - Radii 1–4; 5 motes each.
    - 80°/s; rings 2 and 4 turn clockwise.
    - Lives 13.4 / 12.8 / 12.2 / 11.5 s.
  - **cancelShield (+17.5 s):** the animation only.
  - **summonShield_2 (+20 s):** after a 1 s pre-delay, 15 burst motes 0.6 s apart.
    - Each circles her at radius 5, 60°/s, for 5 s.
    - It then flies at Amiya at 1.6 tiles/s and stops at the first unit it touches.
- **Motes:**
  - **Hit:** ATK x1 Arts to a unit of either side, except Theresia.
  - **Effects:** a push of force 1 (enemy side only) and a move speed change: -0.8 for 0.5 s from a ring mote, -0.95 for 1 s from a burst mote.
  - **Reuse:** a ring mote is spent for its `cooldown` after a hit.
- **Reborn (once):** her first defeat casts RebornP2 (5 s) into s2. There she is INVINCIBLE (`enemy_lrssia[p3_invincable]`).

## Amiya (`enemy_3008_lramiy`)

- **Defences:**
  - No attack.
  - Not blockable (`enemy_lramiy[mark]`, BLOCK_FREE).
  - Every damage to her is cancelled (`enemy_lramiy[block_spw_dmg]`).
- **Movement:** she flies, so pushes don't move her.
- **Heal:** first at the level's `initCooldown`, then every `cooldown`.
  - It uses the Attack clip (1.6 s); the heal lands at 0.7 s.
  - It heals ATK x1 to the unit with the lowest HP ratio that doesn't hold Theresia's mark.
- **CaptureLrssia:** starts when Theresia is within `range_radius` (1.2).
  - A 13 s channel.
  - At its start Theresia takes 1000 Pure (no source) every 1 s until she falls; the buff has no end of its own. That is what brings her down in a fight without operators.
  - At its end Amiya holds `enemy_lramiy[win]` for 3 s; when it finishes the game is won.

## The level's immunities

The level makes both of them immune to stun, silence, sleep, freeze, levitate and disarmed-combat, which their database records don't. `tools/arkpedia/build-stage.mjs` now applies a changed immunity flag like any other stat override. Before, it refused one.

## Movement (`data/arkpedia-stage-action-clock-review.json`, status `script-consistency`)

The level's movement is reviewed as movement-only at x0.5, the same reading as 15-2. Amiya's 0.3 tiles/s becomes 0.15.

## Inferences

- The s1 skills' first cooldowns run from her entering s1, as 14-21's Theresa's forms are read.
- **Mote contact:** a mote touches a unit when their centres are within the mote's collider, plus 0.25 for an operator. Ring motes start on the +x axis.
- **Directions:** pushes go away from Theresia. A burst mote flies from where its orbit ended.
- **Heal target:** if no unit is below full HP, nothing is healed.
- **Holding still:** casters stand still for the length of their clip, and Amiya for the whole channel.

## Autoplay result

Cleared with no deployments, 4/4 seeds and 4/4 timings, in 54.1 s:
- s1 begins at 11.5 s.
- Amiya reaches Theresia at 38.1 s.
- Seven capture ticks take her from 11.4k to 4.4k HP.
- The game is won 16 s after the capture began.
