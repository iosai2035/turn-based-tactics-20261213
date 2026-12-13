// Emberfall Wardens — deterministic screenshot scenes (?shot=title|battle|
// push|victory). Each scene builds a real board through the same rules the
// game uses — intents are planned by planIntents, highlights by reachable()
// and validTargets() — then freezes the clock, so the frame is an honest
// render of a reachable game moment and the same seed always matches.

import {
  newGame, planIntents, spawnUnit, heroes, enemies, reachable, validTargets,
} from './rules.js';

function place(state, kind, x, y, patch = {}) {
  const unit = state.units.find((u) => u.kind === kind && u.alive)
    || spawnUnit(state, kind, x, y);
  unit.x = x; unit.y = y; unit.alive = true;
  Object.assign(unit, patch);
  return unit;
}

function clearFoes(state) {
  for (const foe of enemies(state)) foe.alive = false;
  state.units = state.units.filter((u) => u.side === 'hero');
  state.pending = [];
}

/** Mid-battle, wave 2: Bram selected, telegraphs everywhere, spawns inbound. */
function battleScene(seed) {
  const state = newGame(seed);
  clearFoes(state);
  state.round = 4;
  state.wave = 2;
  state.spawnedWaves = [true, true, false];
  state.kills = 4;
  state.score = 460;
  state.crystal.hp = 11;
  const bram = place(state, 'bulwark', 3, 3, { hp: 9, moved: false, acted: false });
  place(state, 'thornshot', 1, 4, { hp: 7, cooldown: 2, facing: 1 });
  place(state, 'tidecaller', 5, 4, { hp: 6, shield: 3, facing: -1 });
  spawnUnit(state, 'husk', 3, 2);
  spawnUnit(state, 'imp', 1, 1);
  spawnUnit(state, 'spitter', 6, 1);
  spawnUnit(state, 'brute', 6, 4);
  spawnUnit(state, 'husk', 5, 6);
  state.pending = [
    { kind: 'imp', x: 0, y: 3 },
    { kind: 'spitter', x: 7, y: 2 },
  ];
  state.log = [
    'Wave 1 breaches the ward-line. Hold the Heart!',
    'Cinder Husk is unmade. +100',
    'Ember-signs flare at the edges — wave 2 is coming!',
    'The Heart cracks! 11/14 HP left.',
    'Round 4. The Wardens act.',
  ];
  planIntents(state);
  const reach = reachable(state, bram);
  // Path preview toward the pinewood west of Bram: shows the dotted route,
  // the cursor ring and a reachable tile all in one glance.
  const node = reach.get('2,3');
  return {
    state, screen: 'play', time: 12.35,
    view: {
      selectedId: bram.id, mode: 'move', focusUnit: bram,
      reach, targets: validTargets(state, bram),
      cursor: { x: 2, y: 3 }, hover: { x: 2, y: 3 },
      pathPreview: node ? node.path : null, pathFrom: { x: bram.x, y: bram.y },
      fx: [], anims: new Map(), banner: null, canUndo: true,
      hint: 'Bram: teal tiles are reachable, orange tiles are strikes. Move and act in any order.',
    },
  };
}

/** Foe phase: Bram's slam has just shoved the Brute into an ember vent. */
function pushScene(seed) {
  const state = newGame(seed);
  clearFoes(state);
  state.round = 7;
  state.wave = 3;
  state.spawnedWaves = [true, true, true];
  state.kills = 11;
  state.score = 1490;
  state.crystal.hp = 8;
  state.phase = 'enemy';
  const bram = place(state, 'bulwark', 5, 4, { hp: 7, moved: true, acted: true, cooldown: 3 });
  place(state, 'thornshot', 2, 3, { hp: 5, acted: true });
  place(state, 'tidecaller', 4, 5, { hp: 8, shield: 2, acted: true, facing: 1 });
  const brute = spawnUnit(state, 'brute', 5, 5);
  brute.hp = 3;
  spawnUnit(state, 'husk', 2, 1);
  spawnUnit(state, 'spitter', 7, 5);
  spawnUnit(state, 'imp', 0, 6);
  planIntents(state);
  brute.intent = null; // its telegraph was broken by the shove
  state.log = [
    'Bram unleashes Shockwave Slam!',
    "Magma Brute's blow lands on empty stone.",
    'Round 7. The Wardens act.',
  ];
  const time = 20.0;
  const anims = new Map();
  anims.set(brute.id, { path: [{ x: 5, y: 5 }], fromX: 5, fromY: 4, t0: time - 0.18, dur: 0.5 });
  anims.set(bram.id, { lunge: { dx: 0, dy: 14 }, t0: time - 0.12, dur: 0.4 });
  return {
    state, screen: 'play', time,
    view: {
      selectedId: null, mode: 'move', focusUnit: brute,
      reach: null, targets: null, specialTiles: null,
      cursor: null, hover: null, pathPreview: null,
      enemyActingId: brute.id, canUndo: false,
      // Banner already fading so the shove itself stays centre-frame.
      banner: { text: 'FOE PHASE', color: '#f87171', t0: time - 1.66 },
      fx: [
        { kind: 'ring', x: 5, y: 4, t0: time - 0.3, dur: 0.7, color: '#c084fc', r: 80 },
        { kind: 'burst', x: 5, y: 5, t0: time - 0.16, dur: 0.8, color: '#fb923c', n: 24, seed: 7 },
        { kind: 'text', x: 5, y: 5, text: '-2', color: '#fca5a5', t0: time - 0.14, dur: 1.0, size: 30 },
        { kind: 'text', x: 4, y: 3, text: 'WHIFF!', color: '#5eead4', t0: time - 0.42, dur: 1.1, size: 23 },
        { kind: 'flash', x: 5, y: 5, t0: time - 0.16, dur: 0.45 },
      ],
      anims,
      hint: 'The foes resolve their telegraphed blows…',
    },
  };
}

/** The Heart still beats: victory card over the quieted board. */
function victoryScene(seed) {
  const state = newGame(seed);
  clearFoes(state);
  state.round = 9;
  state.wave = 3;
  state.spawnedWaves = [true, true, true];
  state.kills = 15;
  state.score = 2840;
  state.crystal.hp = 9;
  state.phase = 'won';
  state.result = 'The Emberfall is turned back. The Heart still beats.';
  place(state, 'bulwark', 3, 3, { hp: 6 });
  place(state, 'thornshot', 2, 4, { hp: 7 });
  place(state, 'tidecaller', 5, 4, { hp: 8, shield: 2 });
  state.log = ['Magma Brute is unmade. +250', state.result];
  const time = 31.2;
  return {
    state, screen: 'won', time,
    view: {
      selectedId: null, mode: 'move', focusUnit: heroes(state)[0],
      reach: null, targets: null, specialTiles: null,
      cursor: null, hover: null, pathPreview: null, canUndo: false,
      banner: null,
      fx: [
        { kind: 'ring', x: 4, y: 3, t0: time - 0.25, dur: 0.9, color: '#fbbf24', r: 96 },
        { kind: 'burst', x: 4, y: 3, t0: time - 0.2, dur: 0.9, color: '#fdba74', n: 26, seed: 11 },
      ],
      anims: new Map(),
      hint: '',
    },
  };
}

export function stageShot(name, seed = 1) {
  if (name === 'battle') return battleScene(seed);
  if (name === 'push') return pushScene(seed);
  if (name === 'victory') return victoryScene(seed);
  const state = newGame(seed);
  return {
    state, screen: 'title', time: 8.4,
    view: {
      selectedId: null, mode: 'move', focusUnit: heroes(state)[0],
      reach: null, targets: null, specialTiles: null,
      cursor: null, hover: null, pathPreview: null, canUndo: false,
      banner: null, fx: [], anims: new Map(), hint: '',
    },
  };
}
