# Story auto-player

`tools/arkpedia/story-autoplay/` plays the normal-mode main story headlessly with squads drawn from an
Arkpedia account backup (`arkpedia-data-*.zip` → `arkpedia-player-data.json`). It exists to find mechanics
defects: thrown content errors, `battle.errors`, stalls and stages a strong roster cannot clear.

```bash
node tools/arkpedia/story-autoplay/run-story.mjs --account <arkpedia-player-data.json> \
  [--stages 4-4,13-8 | --chapters 9-11] [--attempts 10] [--search 60] [--out .cache/story-autoplay/results.json] [--resume]
node tools/arkpedia/story-autoplay/debug-stage.mjs <arkpedia-player-data.json> <stage> [attempt]
```

It uses only legal player actions: deployment once DP, cooldown and the deployment limit allow it, redeployment of
fallen operators, manual skill activation when SP is full (an active skill is never toggled off), and ready stage
devices through the same `error(id)` / `activate(id)` API as the device panel.

**Account builds.** Owned operators keep their elite, level, potential, skill level and masteries. The export has no
trust or module data: trust is 100 (the stat cap) and modules are ignored.

**Planning.**
1. A recon run with no deployments and unlimited life records where every enemy walks or flies and when it reaches a
   protection point. Stationary enemies keep their traffic but define no arrival.
2. Squad: one flagbearer, Pioneers, Defenders/Guards, Snipers and Casters, two Medics. Stages with many fliers take
   more Snipers, including one cheap enough to be down before the first drone.
3. Lanes (spawn → protection point) are covered in arrival order by the sturdiest blocker affordable before the lane's
   first arrival. Ranged units cover the most traffic, weighted towards blocked tiles; Medics cover the blockers.
4. Retries vary choices and reinforce lanes that leaked. A stage that still fails gets a local search over tiles,
   facings and deployment order.

A failed stage is not, by itself, a mechanics defect: the planner cannot play every stage's gimmick (escorts,
Bloodcalling Altars' revive loop, timed objectives). Check a failure with `debug-stage.mjs` before changing the
simulator. Results stay under `.cache/` and are not committed.
