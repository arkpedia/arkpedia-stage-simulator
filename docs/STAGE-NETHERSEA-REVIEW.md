# Nethersea Brand (溟痕)

The Stultifera Navis Brand: Brand tiles that spread across the map, the hidden `trap_061_creep` controller that spreads
them, and what standing on Brand does.

- Evidence: `data/arkpedia-nethersea-source.json`, written by `tools/arkpedia/extract-nethersea-source.py`.
  - The device prefab (`pkgrps/btl_pfb_tokens_0.ab`) and the `sktok_creep` skill prefab (`[uc]skills.ab`) come from the pinned CN bundles.
  - The skill and character rows and the buff templates come from the pinned CN tables.
  - The two tile prefabs (`tile_creep`, `tile_creepf`) come from the decoded EN client prefab dump, pinned by its SHA-256. The CN tile bundle ships only inside a 340 MB archive.
- Review: `shared/arkpedia/stage-nethersea.js` (`netherseaNativeReviewed`, `compileNethersea`).
- Build: `tools/arkpedia/stage-nethersea.mjs` turns the original level into the stage's `nethersea` program.
- Runtime: `server/sim/content/arkpedia-stage-nethersea.js` (`battle.stageNethersea`). The map draws Brand tiles in deep teal, dormant ones faintly.

The tile and device behaviour below was decoded from the EN `GameAssembly.dll` (CreepTile, DynamicBuffTile, TileSelector, GlobalAuraAbility, Buff and BuffContainer, ApplyElementDamage). Points marked *inferred* were not traced to the end.

## Tiles

- **Two modes.**
  - Mode 0 is dormant: no buff.
  - Mode 1 is Brand: it gives `buff_creep[tile]` to ground units of either side standing on it.
  - A mode switch re-applies the buff to whatever already stands on the tile.
- **Starting mode.** A tile starts in the mode its level blackboard sets (`mode`, default 0), so most tiles start dormant and a few levels seed Brand tiles.
- **Protection.** Each tile has a `cooldown` (default 10 s; some seeds use 12 or 25). Each tile also has a `block_volume` (default 0).
  - A tile that becomes Brand cannot spread until `cooldown` seconds have passed.
  - Level seeds count from time 0 (*inferred*: the map is initialised at play time 0).
- **Spreading.** When the controller triggers a Brand tile, it spreads if three things hold:
  - its protection time is over;
  - no allied character or obstacle stands on it (with `block_volume` > 0, only one whose block count is at least that value stops it);
  - every **dormant** Brand tile among its four orthogonal neighbours (range `x-5`) then becomes Brand at once.
- **What spreading does not do.**
  - It is not random and has no count limit.
  - It never changes a tile key.
  - It never touches non-Brand tiles.
  - The source tile stays Brand and is not protected again.
- **The two tile keys** behave identically. `tile_creep` is melee-buildable; `tile_creepf` is not buildable.
- **Carapaces.** An Excrescent Carapace platform switches its tile back to dormant every 0.5 s (`clearTile`, docs/STAGE-CARAPACES-REVIEW.md).

## Controller

- **Placement.** `trap_061_creep` sits off the battlefield at (0,0). It is enemy-side and is no unit in the simulator.
  - Levels predefine up to three controllers, at skill levels 1, 2 and 3.
  - Hidden ones never spawn. A level action that would activate one is refused until it is implemented.
- **Skill.** Its `sktok_creep` is AUTO, with SP +1/s from 0 and an SP cost of 12 (24 at level 3).
- **Picking a tile.** Each cast picks one uniformly random `tile_creep` tile with the battle RNG, whatever its mode or occupant. `tile_creepf` is picked only when the map has no `tile_creep` at all.
  - The cast then triggers that tile.
  - Picking a dormant, protected or occupied tile wastes the cast.
  - So a `tile_creepf` Brand tile never spreads while any `tile_creep` exists. SN-EX-1's only seed is such a tile.

## Effects

- **Where the values come from.** A `UnitDataFlowConfig` copies the controller's own skill-level values into its two hidden talents:
  - `damage` and `element_damage` into talent 1;
  - `ep_damage_scale` into talent 2.

  | Level | damage | element_damage | ep_damage_scale |
  |---|---|---|---|
  | 1 | 120 | 20 | 2 |
  | 2 | 24 | 0 | 2 |
  | 3 | 120 | 20 | 2 |

  Each talent's aura passes those values to its buff when the buff is added.
- **Talent 1 (`creep_t_1`).** Applies to an allied ground character on Brand. Each second, starting one second after the Brand reached it:
  - `damage` Arts damage, with no source and no SP;
  - `element_damage` Nervous Impairment, fixed and with no source. It is reduced only by the target's elemental-injury resistance (`ep_damage_ratio` is not used on this path).
- **Talent 2 (`creep_t_2`).** A ground enemy on Brand deals ×`ep_damage_scale` elemental injury. The Brand's own Nervous Impairment has no source, so the bonus does not scale it.
- **Several controllers.** Their buffs share one override group (`independentCharacterSource` 0, DEFAULT override). Only the oldest buff is enabled; the others wait disabled with frozen timers. So the first controller's values apply. That the first controller's buff is the oldest is *inferred*: all auras use the same 0.1 s interval.
- **Seaborn enemies.** The Nethersea Spewer's selector and the Predator's block-free check (docs/ENEMY-NETHERSEA-REVIEW.md) read the same Brand state.

## Not yet covered

- Enemies that create Brand: Brand on death, or Brand along their path.
- The Hand of the Saint's cleaning mode (`trap_060_bouncy` / `trap_157_bounc2`).
- Activated or scheduled controllers (IG-3).
- Tiles with other blackboards (IS rogue maps, `HP_RECOVERY_PER_SEC_BY_MAX_HP_RATIO`).

All of these are refused or stay blocked by their own entries.

## Verification

`test/arkpedia-nethersea-brand.test.js` covers:
- the native review and its refusal of a changed field or data-flow;
- per-level controller values;
- the SN-EX-1 compile, checked against the board;
- spread to the four neighbours only, after protection;
- an operator stopping the spread;
- a wasted cast inside a seed's 25 s cooldown;
- the one-second Arts and Nervous Impairment ticks, with the first controller's values winning;
- the ×2 elemental injury of a grounded enemy on Brand.
