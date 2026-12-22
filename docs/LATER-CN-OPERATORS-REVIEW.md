# Operators of the CN client 26-12-16

Added after the first pinned CN client: Herdbells, Ольга, Renature, Caleido, Homebound, de Toledo and Roland.

## Sources

- Numbers, ranges and text: `data/arkpedia-cn-release-26-12-16.json`, the client's own tables.
- Clip lengths, hit times, projectile speeds and buff logic: `data/arkpedia-native-operators/<id>.json`, from the client's
  prefabs and skeletons. `tools/arkpedia/later-cn-operators.mjs` gathers the clocks and pins the art.
- Battle effects: `effects/shots/26-12-16-16-43-14-34448931/` in arkpedia-sd-assets, exported from the CN client by
  `tools/arkpedia/export-shot-effects.py --operators`. What only a skill's logic names is linked in
  `shared/arkpedia/later-cn-effects.js`.

The kits are in `server/sim/content/arkpedia-later-cn.js`; its header lists the readings the client's data does not settle.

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

Not drawn: sub-emitters, collisions, legacy animations, the ripple weights of 151 materials.

## Checks

`test/arkpedia-later-cn.test.js`, `test/arkpedia-client-shots.test.js`, and
`tools/arkpedia/review-battle-effects.mjs --only herdbells,roland,toledo,homebound,caleido`.
