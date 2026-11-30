# Chapter 17 (main story): review

Chapter 17 turns on the Leak Source (PRTS 泄漏源, `enemy_10211_murad`): an unseen enemy that fires rays. A ray that hits an operator poisons it; a ray that hits another enemy makes that enemy do its "affected by a Leak Source" effect. Most of the chapter's enemies have such an effect, and some make or seek Leak Sources.

- **First batch:** the chapter's system, and the two Experimental Samples that only react to a Leak Source. Publishes 17-2 and its six-star variant (1,261 available; main story 518 of 564). No Leak Source is built yet, so only levels in which none can appear are accepted.

## The system `env_v073_mainline17_ctrl`

Every level of the chapter names it. Its stored configuration says one thing: how a Leak Source is put on a tile (one tile, harmless, not counted as defeated), which the Sample that leaves one behind when it dies uses.
- **Review** (`shared/arkpedia/stage-mainline17.js`, `mainline17NativeReviewed`): two parts, the enemy named, one tile, harmless, uncounted, no delay, no buff. The level's rule may carry only the system's name.
- **The gate** (`mainline17Supported`): a level passes only with the enemies built so far, no device, no supplied card, no branch and ordinary tiles. So a Leak Source, a Leak Marker, or an enemy that makes or seeks one keeps a level blocked.
- **Extraction:** `tools/arkpedia/extract-stage-environments.py` now keeps the system in `data/arkpedia-environment-native-source.json`.

## The two Experimental Samples (17-2)

Review `shared/arkpedia/enemy-leak-features.js`, runtime `server/sim/content/arkpedia-enemy-leak.js`. Each has an ability the game calls `MuradPollut`; `affectedByLeakSource(b, unit)` is the one entry that runs it, and nothing calls it yet.
- **Experimental Sample F-009** `enemy_10201_muinf` and its stronger form (kind `leakHeal`): heals 20% of its max HP each time.
- **Experimental Sample R-044** `enemy_10202_mubow` and its stronger form (kind `leakArtsShot`): its next shot deals Arts damage; with that shot it is itself again and its attack interval starts over.
- **In 17-2** neither effect can happen: the level has no Leak Source and nothing that makes one. Both are ordinary enemies there.
- **Tests** (`test/arkpedia-stage-17-2.test.js`): the system's review and its refusals; the gate; both reviews at both forms and their refusals; the heal (20% each time, capped at full); one Arts shot then Physical again with a full interval; 17-2 and its six-star variant to the end with PRTS's total (28) and no effect ever run.
- **Simplification:** the game restarts R-044's attack when it changes mode; the simulator only changes the next shot's damage type.
- **Not checked:** nothing in game or in the browser.

## Left in chapter 17

Everything else: the Leak Source itself and the Leak Marker device, then the Samples that make, seek or feed on Leak Sources (`mumag`, `mudia`, `mufly`, `muveg`, `mubrut`, `mucow`, `mubag`, `muwiz`), and the bosses. PRTS lists stages beyond 17-18 that the stage data here does not have yet.
