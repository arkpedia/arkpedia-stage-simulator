# Story alpha

The first public version of the simulator: the main story (episodes 0 to 17 with training and harder modes) and the side operations, 649 stages. Everything else in the library is left out of the build. The page carries a "Story alpha" label, says results can differ from the game, and links to this repository's issues.

## Build and publish

```bash
npm run build:story-alpha   # writes dist/stage-simulator/: static files, no server
```

`shared/arkpedia/release-scope.js` decides what the build contains. `dist/` has about 10,200 files (about 200 MB); Cloudflare's static hosting takes 20,000.

`wrangler.story-alpha.jsonc` describes a Cloudflare Worker that only serves `dist/`. The address is **`https://www.arkpedia.net/stage-simulator/`**. Cloudflare picks the most specific route, so `www.arkpedia.net/stage-simulator*` reaches this Worker ahead of the website's own `www.arkpedia.net/*`; the website needs no release for it. Publishing is the owner's decision. Then:

```bash
npx wrangler deploy --config wrangler.story-alpha.jsonc
```

The build puts every file and address under that path (`--base`). `shared/arkpedia/site-paths.js` holds it, and the build stops on an address written without it. The page shares the website's browser storage there, so a reader's saved Arkpedia account data is available without an import.

To take the page down again, remove the route in Cloudflare: the path then answers with the website's 404.

After the first deploy, open one stage from an early and a late episode on a phone and a computer, and check that files under `stage-simulator/data/arkpedia-stage-library/objects/` are served with the long cache time from `_headers`. That header has only been checked in the build, not on a host.

## The page

Three steps, kept in the address so Back and links work: episodes (`#episodes`), operations (`#ep-7`, `#training`), squad (`#squad`). A link with `?stage=` opens on the squad. Choosing an operation only previews it; going to the squad loads its page.

- **Episode art, stage previews and class branches** come from `data/arkpedia-episodes.json`. Rebuild it with `node tools/arkpedia/stage-select-data.mjs --images <arkpedia-image-assets> --data <arkpedia-data>` when an episode or branch is added.
- **Account import** reads Arkpedia's "Export everything" ZIP or a backup's text in the browser (`shared/arkpedia/account-roster.js`). The page keeps operator ids, levels, skill ranks, potential and trust, plus names it could not match. It keeps no Doctor name, id or wallet, and sends nothing. **Modules are not applied:** battles on the page run without them.

- **Replay** (`server/sim/arkpedia-replay.js`, `public/arkpedia/replay-bar.js`): a run is its seed, squad and commands with the tick each was given at. Skipping and going back build a fresh battle and give it the commands again, so the battle must stay deterministic, and the page may give a battle a command only through `battleRun.give` (`test/arkpedia-replay.test.js` checks both). The last run is kept in the browser. After a simulator change an old run can go differently; the page then says so.
- **Stage devices** (`shared/arkpedia/device-art.js`, `public/arkpedia/device-models.js`) stand as the client's own models from arkpedia-sd-assets, pinned in `data/arkpedia-device-art.json`. To take in a newer client, run `tools/arkpedia/export-device-models.py`, publish its folder there, then run `node tools/arkpedia/device-art-pin.mjs <checkout>` and `node tools/arkpedia/asset-pins.mjs --write`. A device without a model keeps the shape in `device-shapes.js`.
- **Battle effects** (`shared/arkpedia/client-effect.js`, `shared/arkpedia/shot-art.js`, `public/arkpedia/client-shots.js`, `public/arkpedia/client-acts.js`) are the client's own, from arkpedia-sd-assets, pinned in `data/arkpedia-shot-art.json`: shots and impacts, what a unit plays as it strikes, a skill's start and glow, conditions, and the marks Lemuen, Ines and Haruka leave on the board. Which effect belongs to what comes from the client's prefabs: the projectile's name says its skill, a skill says by number which mode its operator is in. To take in a newer client, run `tools/arkpedia/export-shot-effects.py`, publish its folder, then run `node tools/arkpedia/shot-art-pin.mjs <checkout>` and `node tools/arkpedia/asset-pins.mjs --write`. Until an effect has loaded, or where there is none, the simulator's own drawing is used. Not played: animators, sub-emitters, disturb and dissolve textures, and effects a skill names only in its logic. `tools/arkpedia/review-battle-effects.mjs` photographs them, and with `--sweep` casts every operator's skill.
- **Drones** (`shared/arkpedia/drones.js`): Lappland the Decadenza's wolves and the drones of Goldenglow, Kjera, Rockrock, Click, Timeslot and Minimalist wait beside their operator, leave for a target and strike there. Their kits report each strike as `droneStrike`; where each drone is comes from what the kit keeps. `export-shot-effects.py --only drones` exports them.
- **On the body** (`shared/arkpedia/body-mounts.js`): what a unit always shows (`wears` in the manifest: Exusiai the New Covenant's wings and halo, a boss's glowing eyes) and all else the client mounts on the muzzle or a special point sits on the bone that the client names (`mounts`), turns with it and is mirrored with the body. Drones hover at the point their ability names. `export-shot-effects.py --only wears` exports both tables; operators' bones need the client's `chararts` bundles. A unit missing from `mounts` keeps such effects at launch height.
- **Lines** from an attacker to its target are ours, only for attacks from afar of a unit the client's table does not know (`needsTrace`). Auras, talents and areas never get one.

## Light enough for weak devices

The browser runs the whole battle, so what it downloads, draws and works out each picture is kept small.

- **Pictures a second** (`public/arkpedia/frame-care.js`): at most about 90, and 4 while a paused battle is left alone. `FrameCare` lowers the picture's resolution where the graphics card cannot keep up, and takes it back if that did not help. `WorkCare` watches the page's own work and, where that is too much, animates every body on every second picture.
- **The board** (three.js) is drawn only when something on it changed. The gates, which always pulse, are drawn over a copy of it (`board-copy.js`), so a pulse does not redraw the stage.
- **Bars, ranges and marks** are `Sketch`es (`sketch.js`): describe them anew each picture, and they are rebuilt only if the description changed.
- **Fires, smoke and rain** move about 30 times a second.
- **Evidence stays out of the page.** Rules that a review compares with the client's files (devices, enemies) are compiled into small tables beforehand: `npm run content:devices`, `node tools/arkpedia/device-reviews.mjs` and `node tools/arkpedia/enemy-support.mjs`. Do not import a `*-review.json` or an `enemy-*-features.js` from code the page loads.

## What "available" means

Every mechanic a stage needs is built and the stage starts. It is not a promise that a squad which clears it here clears it in the game.

- **Smoke test:** all 1,553 stages in the library run ten seconds without an error (`npm run content:library:check`).
- **Player check:** `tools/arkpedia/review-story-player.mjs` plays the built page like a reader, on a phone and a computer. `review-battle-replay.mjs` plays a stage by hand, then replays it and takes over.
- **Auto-play sweep (2026-12-22):** a program with invented, maxed rosters tried all 650 stages. It cleared 532. No attempt crashed, and no stage's best attempt reported an engine error. Two rosters and several search settings were mixed, so the number is not comparable with earlier sweeps.

| Stages | Cleared |
| --- | --- |
| Normal | 241 of 268 |
| S | 46 of 48 |
| Challenge | 100 of 121 |
| H | 20 of 34 |
| Adverse | 71 of 104 |
| Six-star | 31 of 45 |
| Training | 23 of 30 |

A stage the program lost is not known to be broken. It plays badly where a stage starts with little DP and one life, needs its own devices, or wants an exact order. The losses that looked odd were traced and followed the game's rules, except the two faults below.

## Known gaps

- **Holes.** The game sends ground enemies around a hole and kills any that enter one ([PRTS, 作战机制](https://prts.wiki/w/作战机制)). Here a hole costs nothing to cross and only some pushes drop an enemy into it. TR-14 cannot be won because of this, so it is **not in the alpha**. In 14-9 and its adverse mode one lane cuts across a hole. The fix has three parts that must land together: the path cost, the two stored paths, and the fall. The Dublinn Flying Soldiers of 9-11 have checkpoints on holes and must survive.
- **Walking speed.** 587 of the 650 stages walk stored paths at the preview's speed (0.65). The other 63 use the level's own checkpoints and speed (0.5), which matched recordings of the game where they were compared. Moving the rest over changes the timing of every one of them.
- **Training stages without a known clear here:** TR-9, TR-S-1 and TR-S-2. A short random search did not find one. TR-8 and TR-10 clear with their own squads, and TR-15 has a [written replay](TR-15-REPLAY.md).
- **Art.** Around half the pictures and most operator models still load from GitHub, because the art copy does not hold those revisions yet. After arkpedia-data copies them, run `node tools/arkpedia/media-delivery.mjs --write`.

## Fixed for the alpha

A Roadblock the player put on an enemy's way did not redirect it: the stored path pinned the enemy to its tiles, so it broke the Roadblock instead. It now takes the open detour. With no Roadblock on the way nothing changes: enemy positions over the first 60 seconds are identical on all 650 stages.
