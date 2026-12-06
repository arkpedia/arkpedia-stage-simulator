# Chapter 2 game comparison

## 2-1 Mountain and the first waves

Mountain soloed the stage from row 3, column 8 facing west. He used Elite 2
level 60, potential 2, the Original branch and Sweeping Stance at Mastery 3.
Both the game and the simulator defeated all 50 enemies with 8 life.

| DP shown | Game defeats | Previous simulator | Reviewed simulator |
| --- | ---: | ---: | ---: |
| 51 | 8 | 10–11 | 8 |
| 97 | 19 | 20 | 19 |

Mountain was the only deployment and cost the initial 10 DP. With one DP
per second and no DP skills, each checkpoint covers a one-second interval.
The stage uses the original movement multiplier and action clock to reproduce
both intervals.

The live panel showed 2,578 HP and the following stance changes. The
in-game orange range contracted to Mountain's own tile. A new 5-SP gauge
charged while the stance was active, allowing the stance to be toggled off.

| Attribute | Game before | Game active | Simulator before | Simulator active |
| --- | ---: | ---: | ---: | ---: |
| ATK | 594 | 1,069 | 594 | 1,069.2 |
| DEF | 420 | 336 | 420.2 | 336.16 |
| Block | 1 | 2 | 1 | 2 |

The focused Mountain tests cover the 7% maximum-HP regeneration per second,
attacking multiple enemies on the same tile, and the five-SP toggle. The
live run verifies the stat changes and the full solo clear.

## 2-2 Mountain and Steward

The live run cleared with two stars. The HUD showed six processed enemies
at 45 DP just before Steward deployed, then sixteen processed with one leak
at 76 DP. The previous clock produced seven early defeats and a full-life
clear for all seven tested seeds. The reviewed clock produced six early
defeats and reproduced the later checkpoint in six of seven seeds
(fifteen defeats and one leak). Those six seeds finished at four life,
with a Rioter Leader leaking at 84.33 seconds. The live leak's identity
and precise time remain unmeasured.

## 2-3 roadblock routing

Roadblocks at row 4, column 5 and row 2, column 5 redirected both entrances
to the west. Mountain held row 3, column 4 in Sweeping Stance, supported by
Wiš’adel facing north from row 2, column 3. The live game and corrected
simulator handled 21 enemies by the 86-DP checkpoint and defeated all 52
with 5 life. Both roadblocks were still standing at the last live battle
checkpoint. The previous movement sent enemies through the blocked route
and lost all five life after 18 defeats.
