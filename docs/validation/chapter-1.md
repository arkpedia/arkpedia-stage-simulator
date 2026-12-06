# Chapter 1 game comparison

The comparisons use the English game at 1× speed in LDPlayer. The simulator
replays the observed placements and skill inputs through its normal battle
entry point. Consecutive DP ticks anchor capture time to battle time while
the game is moving. Estimates at visible spawns are within about 0.15 seconds
unless otherwise stated.

| Stage | Live and simulator result | Verified checkpoint |
| --- | --- | --- |
| 1-1 | 33 defeats, zero leaks, 10 life | First Slug α appeared around 39.6 s and the first Rioter around 46.6 s. The reviewed clock schedules them at 39.50 s and 46.60 s. |
| 1-2 | 41 defeats, zero leaks, 10 life | First Soldier appeared around 74.2 s. The reviewed clock schedules it at 74.27 s, compared with 73.00 s on the previous clock. |

## 1-1 skill checks

The stage used Fang, Rangers, Shu, and Wiš’adel. The six-star operators used
Elite 2 level 70 and Mastery 3 with the original branches selected in-game.

- Shu's Bountiful Harvest raised the visible ATK from 509 to 1,120 and block
  count from three to four. The simulator applied the corresponding 1,119.8
  ATK, four block, and the 25-second duration. The in-game panel displayed
  zero SP during the active skill.
- Wiš’adel's Explosive Dawn raised the visible ATK from 786 to 2,201, added
  two Shadows to the existing one, and loaded six rounds. The simulator
  produced the same counters and 2,200.8 ATK. The first round was spent
  around 71.9 s in the game and at 72.0 s with the reviewed movement and
  action clocks. With the previous timing, that shot was delayed until the
  next suitable target at about 121.4 s. Shadow placement and subsequent
  target acquisition can vary with the random seed.

## 1-2 fixed squad

The game supplies all eight operators at level 10. The in-battle story
dialogue was skipped on this already-cleared stage. Plume's Swift Strike α
raised her displayed ATK from 253 to 268. The simulator applied 268.18 ATK,
the rank-one attack-speed bonus, and the 25-second duration. The two route
groups were covered by the supplied operators on both sides.
