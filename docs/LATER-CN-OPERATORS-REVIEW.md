# Operators of the CN client 26-12-16

Added after the first pinned CN client: Herdbells, Ольга, Renature, Caleido, Homebound, de Toledo and Roland,
and the six-stars Talulah, Clementia, Территория, Тоска and Morpheus.

## Sources

- Numbers, ranges and text: `data/arkpedia-cn-release-26-12-16.json`, the client's own tables.
- Clip lengths, hit times, projectile speeds and buff logic: `data/arkpedia-native-operators/<id>.json`, from the client's
  prefabs and skeletons. `tools/arkpedia/later-cn-operators.mjs` gathers the clocks and pins the art.
- Battle effects: `effects/shots/26-12-16-16-43-14-34448931/` in arkpedia-sd-assets, exported from the CN client by
  `tools/arkpedia/export-shot-effects.py --operators`. What only a skill's logic names is linked in
  `shared/arkpedia/later-cn-effects.js`.

The kits are in `server/sim/content/arkpedia-later-cn.js`, those of the six-stars in `arkpedia-later-cn-<name>.js`; the header
of each lists the readings the client's data does not settle.

## How effects are drawn

An effect file lists the particle systems, trails and meshes of the client's prefab. A material can have, next to its
picture and second picture:

| Field | Meaning |
| --- | --- |
| `cut`, `cut2` | A mask picture: opacity is `(value - amount) / edge`. `fade` ties it to the particle's own opacity. |
| `wave` | A picture that shifts where the others are read, by `by`. |
| `flow` | How far a picture moves in a second. |

`data` gives a particle its own mask amount, ripple and picture offsets over its life. An animator's clip becomes `move`
(the part's matrix), `paint` (material values) and `shown` (switched on or off); `span` is how long the clips take.

Two things are drawn by the simulator: the outline of Территория's Kingdom (the client uses a line renderer) and the Kalton's
body. Every clip of the Kalton keys all its parts fully transparent and its prefab does not say how the client shows it, so
`revealHidden` in `public/arkpedia/battle-actor.js` draws it slightly translucent.

Not drawn: sub-emitters, collisions, legacy animations, the ripple weights of 151 materials.

## Checks

`test/arkpedia-later-cn.test.js`, `test/arkpedia-later-cn-six.test.js`, `test/arkpedia-client-shots.test.js`, and
`tools/arkpedia/review-battle-effects.mjs --only herdbells,roland,toledo,homebound,caleido,talulah-1,talulah-2,talulah-3,clementia-2,clementia-3,
territoria,territoria-3,toska-1,toska-3,morpheus-1,morpheus-2,morpheus-3`.
