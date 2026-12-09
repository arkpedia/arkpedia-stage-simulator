# Blood Debt (Vengeful Mafioso) and the Siracusan Civilian

Il Siracusano's Blood Debt has two parts:

- The hidden `trap_092_vgctrl` controller ("Vengeful Mafioso"). Its SP gauge is Blood Debt.
- The neutral `enemy_3004_speople` (Siracusan Civilian), which drains Blood Debt while it lives.

**Files**

- Evidence: `data/arkpedia-vgctrl-source.json`, written by `tools/arkpedia/extract-vgctrl-source.py`. It holds:
  - the device prefab (`pkgrps/btl_pfb_tokens_0.ab`);
  - the `sktok_vgctrl` skill prefab (`[uc]skills.ab`);
  - the civilian prefab (`battle/enm_pfb_20.ab`);
  - the character and skill rows;
  - the templates `vgctrl_call_bro`, `vgctrl_call_log`, `speople_t` and `modify_sp[start]`.
- Review: `shared/arkpedia/stage-vgctrl.js` (`vgctrlNativeReviewed`, `vgctrlController`, `compileVgctrl`) and `shared/arkpedia/enemy-siracusan-civilian-features.js`.
- Build: `tools/arkpedia/stage-vgctrl.mjs` turns the original level into the stage's `vgctrl` program. The `vgctrl_bro` branch joins the looping sequence branches (`stage-branches.mjs`).
- Runtime:
  - `server/sim/content/arkpedia-stage-vgctrl.js` (`battle.stageVgctrl`);
  - `server/sim/content/arkpedia-enemy-siracusan-civilian.js`;
  - signed device-SP changes in `arkpedia-device-sp.js` (`removeDeviceSp`).
- HUD: the Blood Debt bar under the status plate (`#blood-debt` in `public/arkpedia/app.js`). It shows "Blood Debt n/500", and "Vengeance · Ns" while Vengeance lasts.
- Tests: `test/arkpedia-vgctrl.test.js`.

Behaviour was decoded from the EN `GameAssembly.dll`, its metadata and the pinned prefabs. Points marked *inferred* were not traced to the end.

## Controller

- **The device.** An enemy-side TRAP_OR_ITEM token tagged `vgctrl`. It is invincible and cannot be healed (`vgtrl_passive`), never attacks, and cannot be clicked. In the sim it is a hidden device (`mem.effectOnly`) with block count 0, so it blocks nobody and is not drawn on the map.
- **Gauge.** Maximum SP is 500.
  - Initial SP is 0, 300 or 400 by skill level. Every stage uses level 1, except IS-TR-1, which uses level 2.
  - The base SP/s is the skill's `increment` of 3, not the table's 1.0. It grows in whole points, one every ⅓ s.
  - With no other input, the first Vengeance comes 166.7 s after the device appears.
- **SP changes.** Integer changes, clamped to 0..500.
- **Vengeance.** An AUTO cast at 500 SP. SP goes to 0 (*inferred*: the standard cost reduction; the call site was not traced). For 35 s:
  - `vgctrl_s[aura]` gives every enemy-side DEFAULT unit ATK +20% and DEF +15% (HP +0%). Enemies born during the 35 s get it at birth. Neutral civilians, devices and the controller do not get it. It is removed from everyone at the end.
  - SP recovery stops (`_allowSpRecoveryWhenAffecting` 0). Time gain and every positive gift are dropped: Capo, Soldier and civilian kills. Losses still apply.
  - `vgctrl_call_bro` runs `MoveNextLevelBranch` on `vgctrl_bro` with loop. Each Vengeance plays the branch's next phase, wrapping to the first. IS-8 and IS-S-1 alternate two phases; every other stage repeats one.
  - The branch's spawns are ordinary wave units. Whether they hold the battle open is *inferred* to follow the existing branch policy. The native `blockGameFinish` is false for the coroutine itself.
  - There is no randomness anywhere in the controller.
- **Visuals.** The game shows a boss-style bar with the device avatar and the Blood Debt slider (no HP), and a countdown while Vengeance lasts. The sim's bar carries the same reading and turns dark red during Vengeance. The full-screen `screen_revenge` effect is not drawn.

## Siracusan Civilian

- **Side and blocking.**
  - It is neutral (`_sideTypeIndex` 2), with block volume 1 and no `NeutralTag`.
  - Operators' targeting asks for ENEMY, which from the player side excludes neutral units, so operators never target it.
  - Enemy selectors asking for ENEMY include neutral units, so Famiglia can attack it.
  - It is blockable like any walker. Operator blocking of neutral walkers was not decoded (*inferred* from the absence of `NeutralTag`).
- **Blood Debt.**
  - From 1 s after birth, every second, it changes the single `vgctrl`-tagged device's SP by −1.
  - When killed, it changes it by +40. Walking off at the exit costs nothing and gives nothing.
  - Three civilians therefore exactly cancel the gauge's +3/s.
- **Waves.** Every civilian spawn is `isUnharmfulAndAlwaysCountAsKilled`: it never costs life and is not a counted kill.

## Not implemented

- **Hidden controllers activated later** (`ACTIVATE_PREDEFINED`, IG-2 and IG-12) are refused at build: "Scheduled Blood Debt controller is not implemented".
- **Stages with more than one controller** are refused.
- **KR-3 and IS-10** stay blocked by other blockers.
- **The civilian's body** is not yet published to the asset repository. It is listed as `not-yet-published` in `data/arkpedia-enemy-artwork-gaps.json`, so the board draws it as a named marker.

## Challenge rules of the Il Siracusano stages

- **Capo gift.** The Capo's Blood Debt gift is the talent `AuraVG.sp`, a ModifySp integer.
  - IS-S-2 Challenge doubles it to 80.
  - CG-6 Challenge adds 80 to every Capo, giving 120. This is a global `enemy_talent_blackb_add`: it applies to every enemy whose talent carries the key, like the global multiplier.
- **Father Agenir.** IS-S-2 (every difficulty) doubles `Passive.attack@def`, the flat DEF each paid hit removes: −300 becomes −600.
- **Raid group.**
  - IS-EX-1 Challenge switches off the `raid` group that its normal difficulty switches on (`level_hidden_group_disable`, FOUR_STAR).
  - A variant in which the same group is both switched on and off is refused, because the outcome would depend on rule order.
  - IS-S-4 Challenge switches the group on with a Defender|Medic class mask. A hidden-group rule acts on the waves, not on characters, so the mask is read as filtering nothing (*inferred*, as for the enemy runes).
