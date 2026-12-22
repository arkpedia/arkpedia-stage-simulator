// SPDX-License-Identifier: GPL-3.0-or-later
// Simple solid shapes for stage devices that have no model in the client's device files (the game builds a turret, an
// altar or a pillar into the stage's scenery). They are the simulator's own drawings: they show what stands on a tile
// and which way it faces. A few enemies are such objects too: bombs, flames, a storm. public/arkpedia/device-models.js builds them on the board.
//
// A part is [shape, size, position, options]: x is forward (the way the device faces), y is to its left, z is up, one
// tile is 1. Shapes: box [x, y, z], cylinder [top radius, bottom radius, height, sides], gem [radius, height].
// `glow` parts shine in proportion to the device's charge; `loaded` parts only show while it is charged.
const STEEL = 0x8b979c, DARK = 0x3b464b, WOOD = 0x8a6a48, STONE = 0x8f8d84, ORE = 0xf08a3c, ICE = 0x8fd8ff, RED = 0xd8453a, BLOOD = 0xb3263a, BRASS = 0xc9a25a;
const base = (color = DARK, r = .36, h = .1) => ['cylinder', [r * .9, r, h, 8], [0, 0, h / 2], { color }];
const box = (size, position, color, more = {}) => ['box', size, position, { color, ...more }];

const SHAPES = {
  ballista: [base(), ['cylinder', [.08, .12, .3, 8], [0, 0, .24], { color: STEEL }],
    box([.8, .13, .1], [.02, 0, .44], WOOD), box([.12, .2, .16], [-.32, 0, .44], STEEL),
    box([.09, .46, .07], [.2, .2, .46], STEEL, { turn: .42 }), box([.09, .46, .07], [.2, -.2, .46], STEEL, { turn: -.42 }),
    box([.72, .045, .045], [.1, 0, .53], 0xe9e2cf, { loaded: true }), ['gem', [.075, .2], [.5, 0, .53], { color: RED, glow: true, forward: true, loaded: true }]],
  altar: [base(STONE, .4, .12), base(DARK, .28, .22), ['gem', [.2, .62], [0, 0, .5], { color: ORE, glow: true }], ['gem', [.1, .3], [.2, .12, .28], { color: ORE, glow: true }], ['gem', [.09, .26], [-.16, -.18, .26], { color: ORE, glow: true }]],
  crystal: [['gem', [.17, .72], [0, 0, .36], { color: ICE, glow: true }], ['gem', [.11, .46], [.2, .1, .22], { color: ICE, glow: true }], ['gem', [.1, .4], [-.18, .12, .2], { color: ICE, glow: true }], ['gem', [.09, .32], [.02, -.22, .16], { color: ICE, glow: true }]],
  bloodAltar: [base(STONE, .42, .12), box([.5, .5, .2], [0, 0, .2], 0x5c4648), ['cylinder', [.26, .16, .16, 12], [0, 0, .38], { color: BRASS }], ['cylinder', [.22, .22, .02, 12], [0, 0, .46], { color: BLOOD, glow: true }]],
  coil: [base(), ['cylinder', [.12, .16, .5, 8], [0, 0, .33], { color: STEEL }], ['cylinder', [.22, .22, .05, 12], [0, 0, .3], { color: BRASS }], ['cylinder', [.2, .2, .05, 12], [0, 0, .44], { color: BRASS }], ['gem', [.15, .28], [0, 0, .7], { color: 0xffe066, glow: true }]],
  sensor: [base(), ['cylinder', [.05, .07, .5, 8], [0, 0, .35], { color: STEEL }], ['cylinder', [.24, .06, .1, 12], [0, 0, .62], { color: STEEL }], ['gem', [.08, .16], [0, 0, .72], { color: 0x63c7ef, glow: true }]],
  pillar: [base(STONE, .38, .12), ['cylinder', [.22, .26, .8, 8], [0, 0, .5], { color: 0xa09c90 }], ['cylinder', [.3, .24, .1, 8], [0, 0, .94], { color: STONE }], box([.1, .1, .16], [.12, .1, 1.04], STONE)],
  rock: [box([.86, .86, .5], [0, 0, .25], 0x76736b), box([.5, .56, .22], [-.1, .1, .58], 0x86827a), box([.3, .34, .16], [.24, -.2, .56], 0x6a675f)],
  roadblock: [box([.3, .88, .16], [0, 0, .08], DARK), box([.14, .88, .38], [0, 0, .34], 0xe0b13c), box([.15, .16, .38], [0, .22, .34], DARK), box([.15, .16, .38], [0, -.22, .34], DARK)],
  crate: [box([.56, .56, .46], [0, 0, .23], WOOD), box([.6, .1, .5], [0, 0, .25], STEEL), box([.1, .6, .5], [0, 0, .25], STEEL)],
  bombs: [box([.6, .6, .12], [0, 0, .06], DARK), ...[[-.14, -.14], [.14, -.14], [0, .13]].map(([x, y]) => ['cylinder', [.1, .1, .36, 10], [x, y, .3], { color: RED }]), ['gem', [.08, .2], [0, 0, .58], { color: 0xffc45a, glow: true }]],
  tunnel: [['cylinder', [.42, .46, .06, 14], [0, 0, .03], { color: 0x6b5f50 }], ['cylinder', [.33, .33, .02, 14], [0, 0, .07], { color: 0x0a0d0f }]],
  machine: [box([.5, .56, .74], [0, 0, .37], 0xb8453c), box([.04, .4, .3], [.26, 0, .5], 0xcfeaf2, { glow: true }), box([.05, .3, .1], [.26, 0, .16], DARK), box([.54, .6, .06], [0, 0, .77], STEEL)],
  facility: [base(DARK, .42, .1), ['cylinder', [.2, .28, .6, 10], [-.08, 0, .38], { color: 0x6d7466 }], ['cylinder', [.09, .09, .8, 8], [.22, .14, .46], { color: STEEL }], ['gem', [.1, .2], [-.08, 0, .76], { color: 0x9bd538, glow: true }]],
  node: [base(DARK, .38, .08), ['cylinder', [.05, .3, .26, 6], [0, 0, .2], { color: 0x54486b }], ['gem', [.17, .46], [0, 0, .56], { color: 0xb36bff, glow: true }]],
  cannon: [base(DARK, .42, .14), box([.42, .5, .26], [-.06, 0, .27], 0x6a4d4d), ['cylinder', [.09, .13, .74, 10], [.24, 0, .42], { color: STEEL, forward: true, tilt: .3 }], ['gem', [.09, .18], [-.12, 0, .5], { color: RED, glow: true }]],
  bomb: [base(DARK, .34, .08), ['cylinder', [.2, .24, .4, 10], [0, 0, .28], { color: RED }], ['cylinder', [.25, .25, .07, 10], [0, 0, .28], { color: BRASS }], ['gem', [.11, .26], [0, 0, .58], { color: 0xffc45a, glow: true }]],
  flame: [['cylinder', [.3, .36, .06, 10], [0, 0, .03], { color: 0x3a2420 }], ['gem', [.26, .9], [0, 0, .5], { color: 0xff7a2e, glow: true }], ['gem', [.15, .56], [.2, .14, .32], { color: 0xffb547, glow: true }], ['gem', [.14, .5], [-.2, -.12, .3], { color: 0xffb547, glow: true }], ['gem', [.12, .42], [.06, -.24, .26], { color: 0xffd98a, glow: true }]],
  storm: [['cylinder', [.42, .3, .05, 14], [0, 0, .03], { color: 0x4a3526 }], ...[[.26, .06, .3], [-.1, .26, .46], [-.24, -.12, .62], [.1, -.24, .78], [.12, .14, .92], [-.06, -.02, 1.08]].map(([x, y, z]) => ['gem', [.11, .24], [x, y, z], { color: ORE, glow: true }])],
  cocoon: [base(DARK, .38, .08), ['gem', [.32, 1], [0, 0, .54], { color: 0xd9d2e6 }], ['cylinder', [.33, .33, .05, 10], [0, 0, .54], { color: 0x7d6a9c }], ['gem', [.09, .2], [0, 0, 1.08], { color: 0xb36bff, glow: true }]],
  leak: [['cylinder', [.4, .46, .08, 12], [0, 0, .04], { color: STONE }], ['cylinder', [.3, .3, .02, 12], [0, 0, .09], { color: 0x160d1f }], ['gem', [.15, .56], [0, 0, .36], { color: 0xb36bff, glow: true }], ['gem', [.09, .32], [.18, .1, .24], { color: 0xb36bff, glow: true }], ['gem', [.08, .28], [-.16, -.12, .22], { color: 0xb36bff, glow: true }]],
};
const OF_DEVICE = {
  trap_007_ballis: 'ballista', trap_011_ore: 'altar', trap_023_ore_friend: 'altar', trap_010_frosts: 'crystal', trap_022_frosts_friend: 'crystal', trap_002_emp: 'coil', trap_005_sensor: 'sensor',
  trap_043_dupilr: 'pillar', trap_272_nomstn: 'rock', trap_020_roadblock: 'roadblock', trap_001_crate: 'crate', trap_111_wdfarm: 'crate',
  trap_125_bonore: 'bloodAltar', trap_127_bldore: 'bloodAltar', trap_161_lrcage: 'bloodAltar', trap_126_outset: 'bombs', trap_270_spawnp: 'tunnel', trap_271_fowstn: 'facility',
  trap_227_mpweak: 'node', trap_233_mpmage: 'node', trap_234_mpmageb: 'node', trap_159_lrcore: 'node', trap_021_flame: 'node',
  trap_229_mpcata: 'machine', trap_230_mpcatab: 'machine', trap_160_lrlgun: 'cannon', trap_164_lrsiege: 'cannon',
  // Enemies the client draws as an effect or an object, without a body.
  enemy_1370_bmbcar2: 'bomb', enemy_1177_dufrbl: 'flame', enemy_1177_dufrbl_2: 'flame', enemy_1553_lrdead_2: 'flame', enemy_1420_lrmm: 'storm',
  enemy_1432_lrccon: 'cocoon', enemy_1432_lrccon_2: 'cocoon', enemy_10082_mpweak: 'node', enemy_10211_murad: 'leak',
};
/** The device's own id in any of the forms a stage or a unit uses (`device:trap_…`, `trap_…#2`). */
export const deviceKey = id => String(id ?? '').replace(/^device:/, '').replace(/#\d+$/, '');
/** The parts of a device's shape, or null when it has none (it then keeps its named marker). */
export const deviceShape = id => SHAPES[OF_DEVICE[deviceKey(id)]] ?? null;
export const SHAPED_DEVICES = Object.freeze(Object.keys(OF_DEVICE));
