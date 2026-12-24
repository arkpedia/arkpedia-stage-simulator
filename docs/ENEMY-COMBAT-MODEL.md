# Enemy combat model (data-driven ordinary behavior)

Ordinary enemy movement, blocking, target selection, melee/ranged attacks, projectile delivery and animation/hit synchronization are owned by shared simulation code (`server/sim/ai.js`, `server/sim/targeting.js`, `server/sim/units.js`, `server/sim/BattleCore.js`). Per-enemy differences belong in validated data parameters rather than copied timing loops.

Custom JavaScript is needed only for genuinely unique skills, state machines or boss phases.

## 1. Adding an ordinary enemy (no unique mechanics)

An enemy whose combat is fully described by its stats, movement (`WALK` / `FLY`), attack kind (`MELEE` / `RANGED` / `NONE`), damage type and immunities requires **no custom combat JavaScript**:

1. **Stats & metadata:** `data/arkpedia-enemy-records.json` (compiled from pinned game tables by `node tools/arkpedia/enemy-records.mjs`).
2. **Model artwork:** Adopt the verified skeleton/atlas in `arkpedia-sd-assets` and `data/arkpedia-enemy-artwork.json` (`node tools/arkpedia/enemy-artwork.mjs --commit <SHA> --ids '["enemy_..."]' --write`).
3. **Default attack clocks:** Regenerate `data/arkpedia-enemy-attack-clocks.json` with:
   ```sh
   node tools/arkpedia/extract-enemy-attack-clocks.mjs
   npm run check:arkpedia-enemy-clocks
   ```
   The extractor reads each prefab's verified `Default` `combat` (blocked) and `attack` (ranged) abilities from `data/arkpedia-enemy-clock-source.json` and joins them with Spine clip durations and `OnAttack` hit timestamps from `data/arkpedia-mvp.json` (falling back to SHA-256-verified pinned `.skel` blobs in `arkpedia-sd-assets` when inline metadata is absent). Missing clocks are never invented; multi-hit clips are not auto-admitted without review so cosmetic extra events cannot cause unintended extra strikes.
4. **Support admission:** Regenerate `data/arkpedia-enemy-support.json` with `node tools/arkpedia/enemy-support.mjs` and verify with `npm run check:arkpedia-enemies`.

At runtime in `StandardBattle(..., { nativeCombat: true })`, `installEnemyAttackClocks` attaches `{ combat, attack }` to `enemy.mem.nativeAttackClocks`. `server/sim/ai.js` automatically selects `combat` when blocked and `attack` when unblocked/ranged, scales the clip to `e.s.interval` via `scaleAttackClock`, emits `['atk', id, targetId, vis, { windup, animation, playbackScale, projectile }]` at swing start so `BattleActor` plays at the exact scaled rate (even for SD-fallback models without inline `hits` in `arkpedia-mvp.json`) and tracks `slowDownRate`, cancels pending swings and stand locks on control/death, and delivers damage or ranged projectiles at the scaled release time.

## 2. Supplying custom ordinary attack parameters (no custom loop)

When an enemy has ordinary attacks with reviewed parameters beyond the base stat table—such as multi-hit `releases[]`, distinct blocked melee vs. unblocked ranged damage types/scales, custom projectile speed/area/element, `noAir`/`groundOnly`, `attackMoves`, or target priority—declare a validated `EnemyAttackProfile` (`shared/arkpedia/enemy-attack-profile.js`) instead of setting `deferHit: true` or mutating `e.def`:

- **Via compiled runtime plan (`ENEMY_RUNTIME_INDEX`):** attach `{ kind: 'ordinaryEnemyAttack', params: profile }` (implemented in `server/sim/content/arkpedia-enemy-attack-clock.js`).
- **Or inline in an enemy record / test fixture:** pass `attackProfile: profile` on the enemy record (`server/sim/simdata.js` normalizes it, and `BattleCore.spawnEnemy` installs it via `applyEnemyAttackProfile` without mutating frozen `e.def`).

Example dual-mode ordinary enemy profile (pure JSON):

```json
{
  "combat": {
    "clock": { "clip": "Combat", "duration": 1.0, "releases": [0.4], "maxAnimScale": 1 },
    "applyWay": "melee",
    "dmgType": "phys",
    "damageScale": 1.2
  },
  "attack": {
    "clock": { "clip": "Attack", "duration": 1.2, "releases": [0.5], "maxAnimScale": 1 },
    "applyWay": "ranged",
    "dmgType": "arts",
    "damageScale": 0.6,
    "noAir": true,
    "projectile": {
      "speed": 6,
      "lifetime": 5,
      "visual": "lob",
      "minDistance": 0,
      "area": { "kind": "circle", "radius": 1.2 },
      "element": { "type": "burn", "ratio": 0.5 }
    }
  }
}
```

Supported profile parameters (strictly validated by `validateEnemyAttackProfile`):

- `combat` / `attack`: blocked and unblocked/ranged mode definitions, or `modes: [...]` + `initialMode` for multi-mode enemies.
- `clock`: `{ clip, duration, releases: [t1, ...], maxAnimScale?, preDelay? }` (single-hit or multi-hit; omit `maxAnimScale` for unscaled authored clocks, set `-1` for uncapped native scaling, or a positive cap such as `1` / `1.1`).
- `applyWay` (`'melee' | 'ranged'`), `dmgType` (`'phys' | 'arts' | 'true'`), `damageScale`, `maxTargets`, `noAir`, `groundOnly`, `strikeInReach`, `attackMoves`, `globalRange`, `interruptOnDetach`.
- `projectile`: `{ speed, lifetime?, visual?, explodeKind?, minDistance?, hitDead?, area?, element? }` where `area` is `null` (single target), `{ kind: 'circle', radius }`, `{ kind: 'box', width, height }` or `{ kind: 'tiles', offsets: [{ row, col }] }`.
- Enemy-level targeting: `targetPriority` (`'lowestDef' | 'lowestHp' | 'named' | 'tag' | 'withoutBuff' | 'withBuff'`), `priorityTag`, `priorityBuff`, `priorityNames`.

## 3. Extending special skills without duplicating timing

Unique skills, passive auras, phase transitions and boss controllers attach through `server/sim/content/arkpedia-enemy-ability-runtime.js` hooks (`spawn`, `tick`, `fire`/`cd`, `before`, `attack`, `hitOut`, `hitIn`, `taken`, `dealt`, `blocked`, `unblocked`, `killed`, `death`, `status`, `burst`).

To combine a custom skill with shared ordinary attacks:

- Attach `ordinaryEnemyAttack(profile)` alongside the custom skill ability (or call `applyEnemyAttackProfile(e, profile)` in `spawn`).
- Switch between indexed attack modes cleanly with `setEnemyAttackMode(e, index)` (handles `globalRange` and `interruptOnDetach` without cloning `e.def`).
- Keep custom `deferHit` / `ordinaryEnemyAttackSequence` adapters only where a skill genuinely needs custom per-release callbacks or legacy visual form-clip behavior; `ordinaryEnemyAttackSequence` and `arkpedia-enemy-projectiles.js` share the same `scaleAttackClock`, `validateEnemyAttackClock` and `fireEnemyProjectile` implementations.

## 4. Current boundaries & remaining gaps

- **Default clock coverage:** `data/arkpedia-enemy-attack-clocks.json` covers 703 prefabs (including 186 enriched from SHA-256-verified pinned `arkpedia-sd-assets` skeletons). Remaining prefabs (including 56 of 208 currently supported basic-tier enemies) are skipped for unpinned models, non-zero `_preDelay`, non-zero `_timeMode`, multi-holder/non-event abilities, or multi-hit clips that require explicit review.
- **Unreviewed enemies:** Enemies with unreviewed skills, talents, handbook lines or native prefab components remain gated by `shared/arkpedia/enemy-support.js` until reviewed.
- **Migrated & legacy adapters:** Blazing/Pyric Originium Slugs (`enemy_1305_mhslim`, `enemy_1305_mhslim_2`), Mortar Gunners (`enemy_1024_mortar`, `enemy_1024_mortar_2`), and Matterllurgists (`enemy_1090_mdsnpr`, `enemy_1090_mdsnpr_2`) run on `ordinaryEnemyAttack`, and The Abandoned / The Cursed (`enemy_1440_dselec`, `enemy_1440_dselec_2`) use `applyEnemyAttackProfile` without per-tick `e.def` cloning. Older per-family adapters that mutate `e.def.attackAnim` or rely on `regularFormVisual` remain supported for backward compatibility and are migrated incrementally rather than rewritten all at once.
