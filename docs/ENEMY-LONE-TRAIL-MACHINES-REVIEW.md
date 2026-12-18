# Lone Trail machines: Arc Commando and Offender

`enemy_1327_cbrokt[_2]` ('Arc Commando') and `enemy_1330_cbrush[_2]` ('Offender') react to their own Movement Speed, so Lone Trail gravity drives them.

- **Review:** `shared/arkpedia/enemy-lone-trail-features.js` pins every component reachable from their abilities, the ten buff templates, the `projectile_enemy_cbrokt` prefab and the spine clocks (`data/arkpedia-lone-trail-machines-animations.json`, from `refs/arts/enm_art_13.ab`).
- **Runtime:** `server/sim/content/arkpedia-enemy-lone-trail-machines.js`.
- **Tests:** `test/arkpedia-lone-trail-machines.test.js`.

## Arc Commando

- **Attack:** a Physical shot (`projectile_enemy_cbrokt`: linear, speed 10, 10 s, one hit) from both its Attack and its blocked Combat. The ground clip is Attack_1 and the flying clip Attack_2 (both 1.167 s, OnAttack at 0.5 s).
- **Passive:** `enemy_cbrokt_t` stores the raw MOVE_SPEED at start.
- **Take-off check:** `enemy_cbrokt_s` triggers every 0.2 s, the first after 0.2 s.
  - It counts when MOVE_SPEED is above the stored speed, or above `fly_speed` (0.9).
  - While it also moves by itself, `fly_count` gains 0.2 (float32). At 1, which is five triggers or 1 s, it casts TakeOff unless Silenced, and the buff ends.
  - Sped up but not moving by itself, the count resets. Not sped up, the count stays.
- **TakeOff:**
  - It interrupts the current attack and plays Takeoff (1.467 s, no events) while standing.
  - At ON_SPELL_END (`_runActionOnEvent` 5; the AbilityStandard.Event order is ON_ATTACHED, ON_DETACHED, ON_CAST_START, ON_CAST_END, ON_SPELL_ON, ON_SPELL_END):
    - mode 1 (Fly);
    - MOVE_SPEED MULTIPLIER +`move_speed` (0.1);
    - Fly's Ability0 then releases it from its blocker and gives motion FLY, its Low-Altitude Hovering: aerial for targeting and blocking, on the same ground route.
- **Fly range:** Fly's attack circle is 1.79 against the ground one's 1, both scalable, so it flies with 1.79 × its range (2.506 tiles).
- **Crash:** both mode buffs are durable and disabled by Stun, Silence, Freeze and Levitate.
  - `[fly]` then stuns it for 0.5 s and ends, back to WALK. The switch ends, back to mode 0 and range 1.4.
  - The passive has ended, so it never takes off again.

## Offender

- **Attack:** an ordinary Physical melee (Attack, 2 s, OnAttack at 1.067 s). Its root `_blockVolume` is 3, so it takes up three of its blocker's Block slots: only an operator with three free slots stops it.
- **Rush:** every operator whose body enters its 0.3 circle gets `enemy_cbrush_t_rush`, removed when the operator leaves. At its start, if the Offender moves by itself and the operator stands on low ground, two Physical packets:
  - `rush_damage` × ATK (0.4; 0.5 for `_2`);
  - DamageViaAttr: MOVE_SPEED × `atk_scale` (800; 1000 for `_2`). The disassembly of `Nodes+DamageViaAttr.Execute` shows that `_getAttrFromTarget` reads the entity named by the node's `_sourceType`, so this is the Offender's own current Movement Speed.
- **Combat:** every 0.2 s, `[a]` clears a `[trigger]` while it is Stunned or UNMOVABLE, then `[b]` sets the trigger while it is not blocked. Each Combat hit consumes the trigger for the same two packets, so its first hit after moving freely carries them.
- **Fast mode:** `enemy_cbrush_t_switch_mode` switches to the Fast mode after 1 s sped up while moving by itself, and back when not sped up. Fast differs only in its walk clip (Move_2), so it is not modelled.

## Inferences

- IfEnemyIsMovingBySelf is read as walking its own route: not pulled (attract) or shifted. Fear counts as moving by itself.
- The disabling flags for the Arc Commando's mode buffs are taken as Stun (including Freeze, Sleep and Levitate in the simulator's stun flag), Silence and Levitate. Ground Bind (`isGroundBoundable`) is not modelled.
- `[a]`'s UNMOVABLE check is not modelled; only Stun clears the trigger.
- The Takeoff clip uses the FROM_ATTACK_SPEED rule with `_maxAnimScale` 1: it lasts min(clip, attack interval).
- The Offender's Rush selector takes target motion 3 (ground and air) and category 1, then keeps operators standing on LOWLAND.
- The rush and DamageViaAttr packets are not attacks (no on-attack effects). The speed packet gives no SP (`_ignoreForSp`).
