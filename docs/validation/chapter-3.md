# Episode 3 live gameplay validation

## 3-1 Bush camouflage

Both the live practice run and the corrected replay defeated all 83
enemies and retained all three life. Rangers occupied the lower bush
(row 2, column 6, with rows counted from the bottom). He remained at
full HP through the crossbowmen's approach and survived to fight the
last drones. In the baseline replay, ranged shots depleted all 780 HP
by about battle second 47 in the replay of the live inputs. All
three late leaks were lower-lane
drones.

The simulator now applies the existing camouflage flag on bush tiles.
Ranged attacks obey the existing target selection, and splash damage
keeps its normal behavior. The replay of the sampled deployment and
skill times clears with full life. The Lurkers were also visibly
untargetable until blocked in the live run.

The test checks ranged selection, splash damage and removal on leaving
cover. [Bush terrain](https://arknights.wiki.gg/wiki/Bush).

## 3-2 Two exits

The live practice and the replay both defeated all 67 enemies and
retained three life. The first sampled checkpoint matched at two
defeats. The live game had nine and sixteen defeats at the next two
deployment checkpoints, compared with ten and eighteen in the replay.
Wiš’adel held the right bush and Lurkers surfaced after being blocked.
The clear matches, with the mid-stage count difference still open.

## 3-3 Technical Scouts and Shu S2

The live run finished with all 50 enemies defeated and all three life.
The replay of the sampled inputs finished with 49 defeats and two
life. One light drone leaked in the replay, with the drone timing and
target selection left open.

Beside the upper Technical Scout, the live Invisible Crossbowman hit
Wis’adel while she stood on a bush. Her panel later showed 1,756 out of
1,786 HP. The updated replay records a 15-damage hit from the
Crossbowman. The previous Scout implementation bypassed camouflage
only for the Scout’s own targeting, while the Scout can expose an
Operator to nearby ranged enemies. The regression checks entering and
leaving the 3.3-tile detection radius and restoration when the Scout dies.
[Technical Scout detection](https://arknights.wiki.gg/wiki/Technical_Scout).

Bountiful Harvest increased Shu’s displayed ATK from 509 to 1,120 and
her block count from three to four. One cast showed simultaneous
1,120-point heals on Fang and Shu. The replay produced the same change
and two 1,119.8-point heal calculations in the same simulation tick.
