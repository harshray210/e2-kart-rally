// Shared tuning + roster. Every module reads from here; do not duplicate these values.

export const GAME_TITLE = 'E2 Kart Rally';

export const RACE = {
  laps: 3,
  racers: 8,
  countdownSeconds: 3,
};

// World scale: 1 unit = 1 meter. Y is up. Track lies roughly in the XZ plane.
export const PHYSICS = {
  gravity: 38,
  kartRadius: 1.3,          // collision radius (kart vs kart / wall / items)
  maxSpeed: 38,             // base top speed on road (units/s) before stat modifiers
  reverseMaxSpeed: 12,
  accel: 22,
  brakeDecel: 45,
  coastDecel: 8,
  offroadMaxSpeedFactor: 0.45,
  boostSpeedBonus: 16,      // added to max speed while boosting
  miniTurboTimes: [0.55, 0.45, 0.5], // blue, orange, purple boost durations (s)
  driftChargeThresholds: [0.9, 1.9, 3.0], // seconds of drifting needed to reach each level
  mushroomBoostTime: 1.3,
  starTime: 7.5,
  spinOutTime: 1.1,
  tumbleTime: 1.6,
  lightningShrinkTime: 5,
};

// stats are 1..5. speed -> top speed, accel -> acceleration, handling -> turn rate/drift,
// weight -> bump resolution (heavier pushes lighter).
export const CHARACTERS = [
  { id: 'harsh',  name: 'Harsh',  color: 0xe53935, accent: 0xffd54f, skin: 0xc68863, hat: 'straw',  stats: { speed: 3, accel: 3, handling: 3, weight: 3 } },
  { id: 'dave',   name: 'Dave',   color: 0x1e88e5, accent: 0xffffff, skin: 0xffcc99, hat: 'cap',    stats: { speed: 3, accel: 4, handling: 3, weight: 2 } },
  { id: 'sam',    name: 'Sam',    color: 0xf06292, accent: 0xfff176, skin: 0xffe0bd, hat: 'bow',    stats: { speed: 2, accel: 4, handling: 5, weight: 2 } },
  { id: 'sally',  name: 'Sally',  color: 0x00acc1, accent: 0xffffff, skin: 0xd9a066, hat: 'bow',    stats: { speed: 2, accel: 5, handling: 4, weight: 1 } },
  { id: 'raj',    name: 'Raj',    color: 0x43a047, accent: 0xffeb3b, skin: 0xe8b88a, hat: 'cap',    stats: { speed: 5, accel: 1, handling: 2, weight: 5 } },
  { id: 'erm',    name: 'Erm',    color: 0xab47bc, accent: 0xffd54f, skin: 0xffe0bd, hat: 'crown',  stats: { speed: 4, accel: 2, handling: 2, weight: 4 } },
  { id: 'dinesh', name: 'Dinesh', color: 0xfdd835, accent: 0x1565c0, skin: 0xc68863, hat: 'cap',    stats: { speed: 3, accel: 3, handling: 4, weight: 2 } },
  { id: 'nova',   name: 'Nova',   color: 0x7b1fa2, accent: 0xff80ab, skin: 0x1a1a22, hat: 'wizard', stats: { speed: 2, accel: 4, handling: 4, weight: 1 } },
];

export const ITEMS = ['mushroom', 'triple_mushroom', 'banana', 'green_shell', 'red_shell', 'star', 'lightning', 'blue_shell'];

export const DIFFICULTY = {
  easy:   { aiSpeedFactor: 0.86, aiSkill: 0.55, rubberBand: 0.08 },
  normal: { aiSpeedFactor: 0.94, aiSkill: 0.75, rubberBand: 0.12 },
  hard:   { aiSpeedFactor: 1.00, aiSkill: 0.95, rubberBand: 0.16 },
};

export const KEYS = {
  accelerate: ['ArrowUp', 'KeyW'],
  brake: ['ArrowDown', 'KeyS'],
  left: ['ArrowLeft', 'KeyA'],
  right: ['ArrowRight', 'KeyD'],
  drift: ['Space', 'ShiftRight'],
  item: ['KeyE', 'ShiftLeft', 'KeyX'],
  lookBack: ['KeyC'],
  pause: ['Escape', 'KeyP'],
};

export const CUP_POINTS = [15, 12, 10, 8, 6, 4, 2, 1];

// 3 original E2 Kart Rally circuits — each with its own layout, sky/lighting theme, props & difficulty!
export const TRACKS = [
  {
    id: 'palm_cove',
    name: 'Palm Cove',
    subtitle: 'Golden Tropical Lagoon',
    stars: 2,
    theme: 'day',
    scale: 1.15,
    lake: { x: 405, z: -205, r: 125 },
    waterLevel: -1,
    cardGrad: ['#1b75e8', '#48b9ff', '#ffdfb0'],
    badgeColor: '#2ecc71',
    cp: [
      [0, 0, -60], [0, 0, 60], [2, 0, 175], [22, 1, 258],
      [80, 3, 302], [160, 5, 296], [230, 6, 252], [262, 6, 182],
      [238, 5, 118], [292, 4, 64], [258, 4, 4], [296, 6, -62],
      [304, 10, -140], [284, 10, -212], [226, 6, -262], [150, 3, -284],
      [66, 1, -300], [-20, 0, -318], [-96, 0, -322], [-128, 0, -292],
      [-106, 0, -256], [-50, 0, -236], [-8, 0, -196], [0, 0, -140],
    ],
  },
  {
    id: 'e2_sunset',
    name: 'E2 City Sunset',
    subtitle: 'Coral Harbor Skyline',
    stars: 3,
    theme: 'sunset',
    scale: 1.12,
    lake: { x: 350, z: 120, r: 135 },
    waterLevel: -1.5,
    cardGrad: ['#3c1e78', '#e84a72', '#ffb84d'],
    badgeColor: '#ff7043',
    cp: [
      [0, 0, -70], [0, 0, 55], [0, 0, 185], [16, 2, 272],
      [92, 5, 310], [182, 8, 290], [242, 11, 210], [260, 11, 110],
      [252, 8, 20], [180, 4, -20], [140, 2, -88], [210, 4, -150],
      [268, 7, -210], [235, 8, -288], [142, 5, -318], [52, 2, -290],
      [-28, 1, -315], [-115, 0, -288], [-152, 0, -210], [-112, 0, -145],
      [-45, 0, -165], [0, 0, -135],
    ],
  },
  {
    id: 'starvard_night',
    name: 'Starvard Circuit',
    subtitle: 'Starlit Neon Expressway',
    stars: 3,
    theme: 'night',
    scale: 1.14,
    lake: { x: -245, z: 80, r: 118 },
    waterLevel: -1.5,
    cardGrad: ['#0b1033', '#2e1f78', '#8a3dff'],
    badgeColor: '#a855f7',
    cp: [
      [0, 0, -65], [0, 0, 65], [0, 1, 195], [38, 4, 276],
      [128, 7, 298], [215, 6, 250], [245, 3, 162], [192, 2, 95],
      [122, 4, 52], [156, 7, -26], [235, 8, -96], [248, 5, -198],
      [182, 2, -278], [88, 1, -308], [-12, 2, -296], [-108, 6, -262],
      [-164, 9, -185], [-152, 9, -82], [-145, 5, 18], [-152, 2, 108],
      [-118, 1, 150], [-82, 0, 102], [-96, 0, -28], [-98, 0, -142],
      [-48, 0, -182], [-8, 0, -138],
    ],
  },
];

export const MODES = [
  { id: 'race', name: 'RACE', desc: 'Single Race' },
  { id: 'cup', name: 'E2 CUP', desc: 'All 3 Tracks' },
  { id: 'timetrial', name: 'TIME TRIAL', desc: 'Solo + Ghost' },
];
