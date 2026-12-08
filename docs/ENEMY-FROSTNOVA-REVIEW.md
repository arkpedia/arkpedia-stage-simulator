# FrostNova

`enemy_1505_frstar` has two database levels with the same talents:
- level 0: 25,000 HP, 420 ATK, 250 DEF, 50 RES; Ice Nova every 8.5 s, Ice Shield every 30 s on 2 tiles; used by 4-10;
- level 1: 35,000 HP, 620 ATK, 350 DEF, 50 RES; Ice Nova every 7 s, Ice Shield every 21 s on 3 tiles; no stage uses it yet.

She is admitted from her pinned CN prefab and the Global buff templates. Her extraction scope is new, together with `projectile_frstar` and `projectile_frstar_s1`; only her prefab changed.

`shared/arkpedia/enemy-frostnova-features.js` pins:
- every component reachable from her abilities (31);
- the `empty` template and both projectiles;
- the clip clocks from `refs/arts/enm_art_16.ab`:
  - Attack: 1.6 s, strike events at 0.57 s and 0.93 s;
  - Skill (Skill_1): 3 s, strike at 1.83 s.

The runtime is the new `frostNova` kind, attached through `skill:IceShield`, which claims both skill wrappers and the common sleep-immunity ability. `talent:reborn` defers to her contract through the form-boss list.

"FrostNova, 'Winter's Scar'" (`enemy_1510_frstar2`) is a different record. Every one of her stages also needs a missing branch program, so she would unlock nothing yet.

PRTS refused automated access this time. The rules not fixed by the data come from the English wiki (arknights.wiki.gg, `FrostNova/Enemy`).

## Kit

- **Attack.** A speed-10 projectile for 100% ATK Arts damage at the Attack clip's first event, within 2.0 (the engine's normal ranged attack).
- **Ice Nova (`ArcticBlast`).** Cooldown 8.5 s (7 s on level 1), first at the same delay, priority 1.
  - Target: the ground operator within `range_radius` 2.5 with the highest hatred (highest taunt, then the latest deployed).
  - She plays the Attack clip; after the 0.93 s pre-delay, the 0.1 s `projectile_frstar_s1` lands on the target.
  - Every operator within its 2.0 collider takes 150% ATK Arts damage and gets `arctic_blast`: -50 attack speed for 8 s.
- **Ice Shield (`IceShield`).** Cooldown 30 s (21 s), first at the same delay, priority 2, so it goes before Ice Nova.
  - Up to `max_cnt` (2; 3 on level 1) random deployable tiles within its 2.0 collider, not sealed already. The trigger needs at least one tile.
  - At the Skill_1 strike (1.83 s), the unit on each tile is defeated (InstantKill). The tile becomes a Sealed Floor (`trap_004_iceblock`): it can no longer be deployed on, through the engine's `noDeployTiles`.
- **Casts.** She stands through each cast and does not attack meanwhile. The cooldowns run from the cast start.
- **Revive.** On the first knock-out, a 5 s revive (`reborn.duration`). She comes back at full HP with ATK +50% (MULTIPLIER, `reborn_up`).
- **Sleep.** Her common `frstar_c` buff (sleep immunity) is not retained through the revive. Afterwards she can be put to sleep, as the wiki notes. Stun, silence, freezing and levitation immunity come from her record.

## Verification

`test/arkpedia-frostnova.test.js`:
- **Admission.** Both levels are admitted. Each of these is refused: a changed revive ATK, a third tile on level 0, a changed Ice Nova pre-delay, and two revives.
- **Ice Nova.** It casts at 8.5 s on the operator in reach with the highest hatred. At the 0.93 s release it hits the target and an operator within 2 of it, not one farther away, for 150% ATK Arts. The -50 ASPD lasts 8 s.
- **Ice Shield.** At 30 s it picks two tiles within 2; the operator on one is defeated and both tiles are sealed. With both skills ready, Ice Shield goes first.
- **Revive.** 5 s, full HP, ATK ×1.5, the sleep immunity gone. The next knock-out is final.
- **Compiled 4-10.** With a Myrtle beside her, she casts Ice Nova and Ice Shield and seals tiles. She revives to full HP, with no battle errors.

The library rebuild published exactly one more stage, 4-10 (1,017 available). No other stage's bundle changed. `check-stage-library.mjs` smoked every graph with no failures, the browser review passed, and 4-10 loads in the preview with no console errors.

## Boundaries

- **Revive HP.** Full HP; the native `_hpRechargeRatio` is 0.5, read the same way as the earlier bosses whose revive HP the owner or PRTS confirmed. This is an in-game check.
- **Revive length.** It uses the record's 5 s; the Reborn clip (Skill_2) is 7.2 s long.
- **Sealed Floor.** Modelled as a permanent ban on deployment for the rest of the battle. No ice-block unit is placed, and `trap_004_iceblock` has no record in the pinned tables.
- **Ice Nova target (native).** `_postFilter` 4 is HATRED_DES, decoded from `FilterUtil.Filter`'s jump table (0x180769490) and `_Filter_HatredDes` (0x180770010). Operator hatred (`Character.UpdateHatred` 0x1807f3640) is the taunt level, then the deploy time: the highest taunt wins, then the latest deployed, then the lower instanceUid. It is not the nearest; a test checks both orders.
- **Ice Nova area.** It hits flying operators within 2 of the target as well; the projectile's target options are not otherwise restricted.
- **4-10 Challenge (`ebuff_skill_radius`), settled from native code (2026-12-08).** The stage applies `ebuff_attack_radius` and `ebuff_skill_radius`, both `range_scale: 1.49`; only FrostNova has skills. In the EN `GameAssembly.dll` (REA link, `linked-battle-methods.json`):
  - `Runes.Internal.ESkillRangeMul.DoPreprocessEnemySkill` (`0x180a3ad80`) reads the rune's `scale` or `range_scale` (the same two key slots as `EAttackRangeMul`). For each enemy skill it then reads the skill blackboard's `range_radius`. If present, that becomes `range_radius × scale`; if absent, `range_radius` is set to the bare scale.
  - `EnemySkill.AssignData` (`0x183a033b0`, with `_GetRangeRadius` inlined) passes `blackboard.GetFloat("range_radius", owner default)` to the trigger as its radius. That is why Ice Nova already targets within 2.5 rather than its 2.0 collider.
  - `Projectiles.SelectorHitBehaviour.Init` scales its selector only by the projectile blackboard's own scale key, never by `range_radius`. So Ice Nova's 2.0 splash is unchanged.
  - **Result.** Ice Nova targets within `f32(2.5 × 1.49)` = 3.725 and still splashes 2.0. Ice Shield, which has no `range_radius`, picks tiles within 1.49, narrower than its normal 2.0. This literal reading of the code is pinned by `test/arkpedia-stage-skill-radius.test.js`. Her ordinary attack range is 2.98 through the separate attack-radius rune. Winter's Scar has no reviewed mapping and still refuses the rune.
- **Presentation.** The ice effects are not reproduced.
