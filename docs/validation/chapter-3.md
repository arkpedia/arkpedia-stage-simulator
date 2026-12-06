# Episode 3 live gameplay validation

## 3-1 Bush camouflage

Both the live practice run and the corrected replay defeated all 83
enemies and retained all three life. Rangers occupied the lower bush
(row 2, column 6, with rows counted from the bottom). He remained at
full HP through the crossbowmen's approach and survived to fight the
last drones. In the baseline replay, ranged shots depleted all 780 HP
by about battle second 56 and all three late leaks were lower-lane
drones.

The simulator now applies the existing camouflage flag on bush tiles.
Ranged attacks obey the existing target selection, and splash damage
keeps its normal behavior. The replay of the sampled deployment and
skill times clears with full life. The Lurkers were also visibly
untargetable until blocked in the live run.

The test checks ranged selection, splash damage and removal on leaving
cover. [Bush terrain](https://arknights.wiki.gg/wiki/Bush).
