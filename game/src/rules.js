// Emberfall Wardens — pure game rules. No DOM, no rendering, no timers:
// state is plain data and every action mutates it while returning a list of
// events the renderer animates. Combat is fully deterministic (no hit rolls);
// the only randomness is a seeded generator used for spawn-edge jitter, so a
// seed always replays the same battle. Enemy intent is planned once, shown to
// the player, then revalidated against the live board when it resolves — a
// pushed or slain enemy visibly whiffs, which is the heart of the game.

export const W = 8;
export const H = 8;

// Terrain codes stored in state.tiles (row-major, index = y * W + x).
export const T = { PLAIN: 0, FOREST: 1, WALL: 2, EMBER: 3, HIGH: 4 };
export const TERRAIN_INFO = {
  [T.PLAIN]: { name: 'Flagstones', cost: 1 },
  [T.FOREST]: { name: 'Pinewood', cost: 2, cover: 1 },
  [T.WALL]: { name: 'Ruined wall', cost: Infinity, blocksShot: true },
  [T.EMBER]: { name: 'Ember vent', cost: 1, hazard: 2 },
  [T.HIGH]: { name: 'Rampart', cost: 2, high: true },
};

// Unit blueprints. Heroes are the three Wardens; enemies arrive in waves.
export const KINDS = {
  bulwark: {
    side: 'hero', name: 'Bram', title: 'the Bulwark', hp: 11, move: 3,
    dmg: 2, rangeMin: 1, rangeMax: 1, push: 1,
    weapon: 'Ember maul — 2 dmg, shoves 1 tile',
    special: 'Shockwave Slam', specialCd: 3,
    specialText: 'Shove every adjacent foe 1 tile and deal 1 dmg.',
    blurb: 'A wall with opinions. Shoves foes into vents and off the Heart.',
  },
  thornshot: {
    side: 'hero', name: 'Sella', title: 'the Thornshot', hp: 7, move: 3,
    dmg: 3, rangeMin: 2, rangeMax: 3,
    weapon: 'Thornbow — 3 dmg at range 2–3',
    special: 'Piercing Volley', specialCd: 3,
    specialText: '2 dmg to every foe in a straight line up to 4 tiles.',
    blurb: 'Never misses; the arrows are already decided. Walls block her.',
  },
  tidecaller: {
    side: 'hero', name: 'Mira', title: 'the Tidecaller', hp: 8, move: 3,
    dmg: 1, rangeMin: 1, rangeMax: 2, pull: 1, heal: 3,
    weapon: 'Tide hook — 1 dmg + pull 1, or mend 3',
    special: 'Aegis Bloom', specialCd: 3,
    specialText: 'All Wardens gain a 3-point shield; the Heart mends 2.',
    blurb: 'Drags foes out of position and keeps the Wardens standing.',
  },
  husk: {
    side: 'enemy', name: 'Cinder Husk', hp: 4, move: 3,
    dmg: 2, rangeMin: 1, rangeMax: 1, score: 100,
    blurb: 'Shambles at the Heart and claws whatever is adjacent.',
  },
  imp: {
    side: 'enemy', name: 'Spark Imp', hp: 2, move: 4,
    dmg: 1, rangeMin: 1, rangeMax: 1, score: 80,
    blurb: 'Fast, fragile, and first through every gap.',
  },
  spitter: {
    side: 'enemy', name: 'Ash Spitter', hp: 3, move: 2,
    dmg: 2, rangeMin: 2, rangeMax: 3, score: 120,
    blurb: 'Lobs ash bolts from range 2–3. Break its line of sight.',
  },
  brute: {
    side: 'enemy', name: 'Magma Brute', hp: 9, move: 2,
    dmg: 3, rangeMin: 1, rangeMax: 1, push: 1, score: 250,
    blurb: 'Hits for 3 and shoves Wardens aside. Feed it an ember vent.',
  },
};

// The hand-built arena. '.' plain, 'f' forest, '#' wall, 'e' ember vent,
// 'h' rampart, 'C' the Heart Crystal (plain underneath).
const MAP = [
  '.f....f.',
  '..#..#..',
  '.e.hh.e.',
  'f...C..f',
  '.f....f.',
  '..e..e..',
  '.#....#.',
  '..f..f..',
];

// Wave compositions and the round each wave's spawn telegraphs appear.
// Telegraphed foes materialise at the start of the following round.
export const WAVES = [
  { telegraphRound: 0, kinds: ['husk', 'husk', 'imp', 'spitter'] },
  { telegraphRound: 3, kinds: ['husk', 'imp', 'imp', 'spitter', 'brute'] },
  { telegraphRound: 6, kinds: ['brute', 'husk', 'husk', 'spitter', 'imp', 'imp'] },
];
export const CRYSTAL_HP = 14;

/** Deterministic PRNG (mulberry32). Used for spawn jitter only, never combat. */
export function mulberry32(seed) {
  let a = seed >>> 0;
  return function next() {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const idx = (x, y) => y * W + x;
export const inBounds = (x, y) => x >= 0 && y >= 0 && x < W && y < H;
export const manhattan = (ax, ay, bx, by) => Math.abs(ax - bx) + Math.abs(ay - by);
const key = (x, y) => x + ',' + y;

export function tileAt(state, x, y) {
  return inBounds(x, y) ? state.tiles[idx(x, y)] : T.WALL;
}
export function unitAt(state, x, y) {
  return state.units.find((u) => u.alive && u.x === x && u.y === y) || null;
}
export function isCrystal(state, x, y) {
  return state.crystal.x === x && state.crystal.y === y;
}
export function heroes(state) {
  return state.units.filter((u) => u.side === 'hero' && u.alive);
}
export function enemies(state) {
  return state.units.filter((u) => u.side === 'enemy' && u.alive);
}

let nextId = 1;
function makeUnit(kind, x, y) {
  const bp = KINDS[kind];
  return {
    id: nextId++, kind, side: bp.side, name: bp.name, x, y,
    hp: bp.hp, maxHp: bp.hp, shield: 0, cooldown: 0,
    moved: false, acted: false, alive: true, intent: null, facing: bp.side === 'hero' ? 1 : -1,
  };
}

/** A fresh battle. Wave 1 is already on the board with intents planned. */
export function newGame(seed = 1) {
  nextId = 1;
  const tiles = new Array(W * H).fill(T.PLAIN);
  let crystal = { x: 4, y: 3, hp: CRYSTAL_HP, maxHp: CRYSTAL_HP, shield: 0 };
  const glyph = { '.': T.PLAIN, f: T.FOREST, '#': T.WALL, e: T.EMBER, h: T.HIGH, C: T.PLAIN };
  MAP.forEach((row, y) => {
    [...row].forEach((ch, x) => {
      tiles[idx(x, y)] = glyph[ch];
      if (ch === 'C') crystal = { x, y, hp: CRYSTAL_HP, maxHp: CRYSTAL_HP, shield: 0 };
    });
  });
  const state = {
    seed, rng: mulberry32(seed), tiles, crystal,
    units: [], pending: [], round: 1, wave: 1, phase: 'player',
    score: 0, kills: 0, heroesLost: 0, log: [], spawnedWaves: [true, false, false],
    result: null,
  };
  state.units.push(makeUnit('bulwark', 3, 4));
  state.units.push(makeUnit('thornshot', 2, 5));
  state.units.push(makeUnit('tidecaller', 5, 4));
  spawnWave(state, 0, true);
  planIntents(state);
  log(state, 'Wave 1 breaches the ward-line. Hold the Heart!');
  return state;
}

function log(state, text) {
  state.log.push(text);
  if (state.log.length > 40) state.log.shift();
}

/** Edge tiles a wave may enter from: the two side columns and the top row. */
function spawnTiles(state) {
  const spots = [];
  for (let y = 0; y < H; y++) { spots.push([0, y]); spots.push([W - 1, y]); }
  for (let x = 1; x < W - 1; x++) spots.push([x, 0]);
  return spots.filter(([x, y]) => {
    const t = tileAt(state, x, y);
    return t !== T.WALL && t !== T.EMBER && !unitAt(state, x, y) && !isCrystal(state, x, y)
      && !state.pending.some((p) => p.x === x && p.y === y);
  });
}

function spawnWave(state, waveIndex, immediate) {
  const kinds = WAVES[waveIndex].kinds;
  const spots = spawnTiles(state);
  // Seeded shuffle so a seed replays identically but seeds differ.
  for (let i = spots.length - 1; i > 0; i--) {
    const j = Math.floor(state.rng() * (i + 1));
    [spots[i], spots[j]] = [spots[j], spots[i]];
  }
  kinds.forEach((kind, i) => {
    const [x, y] = spots[i % spots.length];
    if (immediate) state.units.push(makeUnit(kind, x, y));
    else state.pending.push({ kind, x, y });
  });
  state.spawnedWaves[waveIndex] = true;
  state.wave = waveIndex + 1;
}

/**
 * Dijkstra over terrain costs from a unit's tile. Occupied tiles and walls
 * block; the unit's own tile is included at cost 0. Returns a Map of
 * "x,y" -> { x, y, cost, path } where path lists every step tile.
 */
export function reachable(state, unit) {
  const bp = KINDS[unit.kind];
  const best = new Map();
  const start = { x: unit.x, y: unit.y, cost: 0, path: [] };
  best.set(key(unit.x, unit.y), start);
  const queue = [start];
  while (queue.length) {
    queue.sort((a, b) => a.cost - b.cost);
    const cur = queue.shift();
    if (best.get(key(cur.x, cur.y)).cost < cur.cost) continue;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const x = cur.x + dx, y = cur.y + dy;
      if (!inBounds(x, y)) continue;
      const info = TERRAIN_INFO[tileAt(state, x, y)];
      if (!Number.isFinite(info.cost)) continue;
      if (isCrystal(state, x, y)) continue;
      const occ = unitAt(state, x, y);
      if (occ && occ.id !== unit.id) continue;
      const cost = cur.cost + info.cost;
      if (cost > bp.move) continue;
      const prev = best.get(key(x, y));
      if (prev && prev.cost <= cost) continue;
      const node = { x, y, cost, path: [...cur.path, { x, y }] };
      best.set(key(x, y), node);
      queue.push(node);
    }
  }
  return best;
}

/** Bresenham line of sight; walls between the endpoints block the shot. */
export function hasLos(state, x0, y0, x1, y1) {
  let dx = Math.abs(x1 - x0), dy = -Math.abs(y1 - y0);
  const sx = x0 < x1 ? 1 : -1, sy = y0 < y1 ? 1 : -1;
  let err = dx + dy, x = x0, y = y0;
  for (;;) {
    if ((x !== x0 || y !== y0) && (x !== x1 || y !== y1)
      && TERRAIN_INFO[tileAt(state, x, y)].blocksShot) return false;
    if (x === x1 && y === y1) return true;
    const e2 = 2 * err;
    if (e2 >= dy) { err += dy; x += sx; }
    if (e2 <= dx) { err += dx; y += sy; }
  }
}

/** Effective attack band from a tile: ramparts extend ranged reach by 1. */
export function rangeBand(state, unit, fromX = unit.x, fromY = unit.y) {
  const bp = KINDS[unit.kind];
  const high = TERRAIN_INFO[tileAt(state, fromX, fromY)].high && bp.rangeMax > 1;
  return { min: bp.rangeMin, max: bp.rangeMax + (high ? 1 : 0) };
}

/** Every tile a unit could strike from (fromX, fromY), walls respected. */
export function attackTiles(state, unit, fromX = unit.x, fromY = unit.y) {
  const band = rangeBand(state, unit, fromX, fromY);
  const out = [];
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const d = manhattan(fromX, fromY, x, y);
    if (d < band.min || d > band.max) continue;
    if (band.max > 1 && !hasLos(state, fromX, fromY, x, y)) continue;
    out.push({ x, y });
  }
  return out;
}

/**
 * Legal targets for a hero's basic action right now. The Tidecaller may also
 * mend allies (and the Heart); everyone else targets foes.
 */
export function validTargets(state, hero) {
  const tiles = attackTiles(state, hero);
  const out = [];
  for (const t of tiles) {
    const u = unitAt(state, t.x, t.y);
    if (u && u.side === 'enemy') out.push({ ...t, unitId: u.id, kind: 'attack' });
    else if (hero.kind === 'tidecaller' && u && u.side === 'hero' && u.id !== hero.id
      && u.hp < u.maxHp) out.push({ ...t, unitId: u.id, kind: 'heal' });
    else if (hero.kind === 'tidecaller' && isCrystal(state, t.x, t.y)
      && state.crystal.hp < state.crystal.maxHp) out.push({ ...t, unitId: 0, kind: 'heal' });
  }
  return out;
}

/** Apply damage with forest cover and shields; returns the event emitted. */
function hurt(state, target, amount, events, opts = {}) {
  const isHeart = target === state.crystal;
  let dmg = amount;
  if (!opts.ignoreCover && !isHeart && TERRAIN_INFO[tileAt(state, target.x, target.y)].cover) {
    dmg = Math.max(0, dmg - 1);
  }
  let absorbed = 0;
  if (target.shield > 0 && dmg > 0) {
    absorbed = Math.min(target.shield, dmg);
    target.shield -= absorbed;
    dmg -= absorbed;
  }
  target.hp = Math.max(0, target.hp - dmg);
  const ev = {
    type: isHeart ? 'crystalHit' : 'damage',
    id: isHeart ? 0 : target.id, x: target.x, y: target.y,
    amount: dmg, absorbed, source: opts.source || 'attack',
  };
  events.push(ev);
  if (!isHeart && target.hp <= 0 && target.alive) {
    target.alive = false;
    target.intent = null;
    ev.killed = true;
    if (target.side === 'enemy') {
      state.kills++;
      state.score += KINDS[target.kind].score;
      log(state, `${target.name} is unmade. +${KINDS[target.kind].score}`);
    } else {
      state.heroesLost++;
      log(state, `${target.name} has fallen!`);
    }
  }
  if (isHeart && dmg > 0) log(state, `The Heart cracks! ${target.hp}/${target.maxHp} HP left.`);
  return ev;
}

/**
 * Shove a unit one tile. Slamming into a wall, the Heart, another unit or the
 * board edge deals 1 collision damage and the unit stays put.
 */
export function pushUnit(state, unit, dx, dy, events) {
  if (!unit.alive || (dx === 0 && dy === 0)) return;
  const nx = unit.x + dx, ny = unit.y + dy;
  const blocked = !inBounds(nx, ny) || tileAt(state, nx, ny) === T.WALL
    || isCrystal(state, nx, ny) || unitAt(state, nx, ny);
  if (blocked) {
    events.push({ type: 'slam', id: unit.id, x: unit.x, y: unit.y, dx, dy });
    hurt(state, unit, 1, events, { ignoreCover: true, source: 'slam' });
    return;
  }
  const from = { x: unit.x, y: unit.y };
  unit.x = nx; unit.y = ny;
  events.push({ type: 'push', id: unit.id, fromX: from.x, fromY: from.y, x: nx, y: ny });
}

/** Move a hero along a reachable() path. */
export function heroMove(state, hero, node) {
  const events = [];
  if (hero.moved || !node || node.path.length === 0) return events;
  const from = { x: hero.x, y: hero.y };
  hero.x = node.x; hero.y = node.y; hero.moved = true;
  if (node.x !== from.x) hero.facing = node.x > from.x ? 1 : -1;
  events.push({ type: 'move', id: hero.id, fromX: from.x, fromY: from.y, path: node.path });
  return events;
}

/** A hero's basic action against a validTargets() entry. */
export function heroAttack(state, hero, target) {
  const events = [];
  if (hero.acted || !target) return events;
  const bp = KINDS[hero.kind];
  hero.acted = true;
  hero.facing = target.x >= hero.x ? 1 : -1;
  events.push({ type: 'attack', id: hero.id, kind: hero.kind, tx: target.x, ty: target.y });
  if (target.kind === 'heal') {
    const ally = target.unitId === 0 ? state.crystal
      : state.units.find((u) => u.id === target.unitId);
    const healed = Math.min(bp.heal, ally.maxHp - ally.hp);
    ally.hp += healed;
    events.push({ type: 'heal', id: target.unitId, x: target.x, y: target.y, amount: healed });
    log(state, `${hero.name} mends ${target.unitId === 0 ? 'the Heart' : ally.name} for ${healed}.`);
    return events;
  }
  const foe = state.units.find((u) => u.id === target.unitId);
  if (!foe || !foe.alive) return events;
  const highBonus = TERRAIN_INFO[tileAt(state, hero.x, hero.y)].high && bp.rangeMax > 1 ? 1 : 0;
  hurt(state, foe, bp.dmg + highBonus, events, { source: hero.kind });
  if (foe.alive && bp.push) {
    pushUnit(state, foe, Math.sign(foe.x - hero.x), Math.sign(foe.y - hero.y), events);
  }
  if (foe.alive && bp.pull) {
    // Pull one tile toward the Tidecaller along the dominant axis.
    const dx = hero.x - foe.x, dy = hero.y - foe.y;
    if (Math.abs(dx) >= Math.abs(dy) && dx !== 0) pushUnit(state, foe, Math.sign(dx), 0, events);
    else if (dy !== 0) pushUnit(state, foe, 0, Math.sign(dy), events);
  }
  checkEnd(state);
  return events;
}

/**
 * A hero's special. Bram and Mira act on themselves/the party (no target);
 * Sella needs a direction tile in a straight line from her.
 */
export function heroSpecial(state, hero, dirTile = null) {
  const events = [];
  const bp = KINDS[hero.kind];
  if (hero.acted || hero.cooldown > 0) return events;
  if (hero.kind === 'thornshot') {
    if (!dirTile) return events;
    const dx = Math.sign(dirTile.x - hero.x), dy = Math.sign(dirTile.y - hero.y);
    if ((dx === 0) === (dy === 0)) return events; // must be a straight line
  }
  hero.acted = true;
  hero.cooldown = bp.specialCd;
  events.push({ type: 'special', id: hero.id, kind: hero.kind, tx: dirTile?.x, ty: dirTile?.y });
  log(state, `${hero.name} unleashes ${bp.special}!`);
  if (hero.kind === 'bulwark') {
    for (const foe of enemies(state)) {
      if (manhattan(hero.x, hero.y, foe.x, foe.y) !== 1) continue;
      hurt(state, foe, 1, events, { source: 'slam-wave' });
      if (foe.alive) pushUnit(state, foe, foe.x - hero.x, foe.y - hero.y, events);
    }
  } else if (hero.kind === 'thornshot') {
    const dx = Math.sign(dirTile.x - hero.x), dy = Math.sign(dirTile.y - hero.y);
    hero.facing = dx >= 0 ? 1 : -1;
    for (let step = 1; step <= 4; step++) {
      const x = hero.x + dx * step, y = hero.y + dy * step;
      if (!inBounds(x, y) || tileAt(state, x, y) === T.WALL) break;
      const foe = unitAt(state, x, y);
      if (foe && foe.side === 'enemy') hurt(state, foe, 2, events, { source: 'volley' });
    }
  } else if (hero.kind === 'tidecaller') {
    for (const ally of heroes(state)) {
      ally.shield = Math.max(ally.shield, 3);
      events.push({ type: 'shield', id: ally.id, x: ally.x, y: ally.y, amount: 3 });
    }
    const mended = Math.min(2, state.crystal.maxHp - state.crystal.hp);
    state.crystal.hp += mended;
    if (mended > 0) events.push({ type: 'heal', id: 0, x: state.crystal.x, y: state.crystal.y, amount: mended });
  }
  checkEnd(state);
  return events;
}

/** Mark a hero done for the round without acting. */
export function heroWait(state, hero) {
  hero.acted = true;
  hero.moved = true;
  return [{ type: 'wait', id: hero.id }];
}

// ---- Enemy intent -------------------------------------------------------

/**
 * Score one candidate plan for an enemy. Damage is king, the Heart is worth
 * extra pressure, forest cover and ramparts are worth a little, standing
 * next to Wardens is exposure, and long walks are mildly discouraged.
 * The same scoring drives the telegraph and (via revalidation) resolution,
 * so what the player sees is what happens.
 */
function scorePlan(state, foe, dest, strike) {
  const bp = KINDS[foe.kind];
  let score = -dest.cost * 2;
  const destInfo = TERRAIN_INFO[tileAt(state, dest.x, dest.y)];
  if (destInfo.cover) score += 6;
  if (destInfo.high) score += 4;
  if (tileAt(state, dest.x, dest.y) === T.EMBER) score -= 45; // vents burn
  for (const h of heroes(state)) {
    if (manhattan(dest.x, dest.y, h.x, h.y) === 1) score -= 7;
  }
  if (strike) {
    const victim = strike.unitId === 0 ? state.crystal
      : state.units.find((u) => u.id === strike.unitId);
    let dmg = bp.dmg;
    if (strike.unitId !== 0 && TERRAIN_INFO[tileAt(state, victim.x, victim.y)].cover) {
      dmg = Math.max(0, dmg - 1);
    }
    score += 100 + dmg * 22;
    if (strike.unitId === 0) score += 38; // objective pressure
    if (dmg >= victim.hp + victim.shield) score += 90; // a kill (or the Heart)
    else score += (1 - victim.hp / victim.maxHp) * 12; // finish the wounded
  } else {
    // No strike available: close on the Heart, then on the nearest Warden.
    const dHeart = manhattan(dest.x, dest.y, state.crystal.x, state.crystal.y);
    const dHero = Math.min(...heroes(state).map((h) => manhattan(dest.x, dest.y, h.x, h.y)), 99);
    score += (14 - dHeart) * 3 + (10 - Math.min(dHero, 10)) * 1;
  }
  return score;
}

/**
 * Plan every living enemy's intent for the coming enemy phase: where it will
 * move (destX/destY) and which tile it will strike. Melee strikes keep their
 * direction from the destination, so shoving the foe sideways moves the blow;
 * ranged strikes name a fixed tile and re-check range/line of sight later.
 */
export function planIntents(state) {
  for (const foe of enemies(state)) {
    const bp = KINDS[foe.kind];
    const reach = reachable(state, foe);
    let best = null;
    const consider = (dest, strike, score) => {
      const tie = dest.y * W + dest.x;
      if (!best || score > best.score || (score === best.score && tie < best.tie)) {
        best = { dest, strike, score, tie };
      }
    };
    for (const dest of reach.values()) {
      consider(dest, null, scorePlan(state, foe, dest, null));
      for (const t of attackTiles(state, foe, dest.x, dest.y)) {
        const victim = unitAt(state, t.x, t.y);
        const isHeart = isCrystal(state, t.x, t.y);
        if ((!victim || victim.side !== 'hero') && !isHeart) continue;
        const strike = {
          tx: t.x, ty: t.y, unitId: isHeart ? 0 : victim.id,
          dirX: Math.sign(t.x - dest.x), dirY: Math.sign(t.y - dest.y),
          dmg: bp.dmg, ranged: bp.rangeMax > 1,
        };
        consider(dest, strike, scorePlan(state, foe, dest, strike));
      }
    }
    foe.intent = best ? {
      destX: best.dest.x, destY: best.dest.y,
      strike: best.strike, // null = advance only
    } : null;
  }
}

/** Tiles the player must fear: every planned strike tile, for rendering. */
export function threatenedTiles(state) {
  const out = [];
  for (const foe of enemies(state)) {
    if (!foe.intent?.strike) continue;
    const s = foe.intent.strike;
    out.push({ x: s.tx, y: s.ty, dmg: s.dmg, foeId: foe.id });
  }
  return out;
}

/**
 * Resolve one enemy's intent against the live board. It walks toward its
 * planned destination (re-pathing if shoved), then strikes: melee blows land
 * on (actual position + planned direction), ranged bolts re-check range and
 * line of sight to the named tile. Anything else is a visible whiff.
 */
export function resolveEnemy(state, foe) {
  const events = [];
  if (!foe.alive || !foe.intent) return events;
  const bp = KINDS[foe.kind];
  const intent = foe.intent;
  foe.intent = null;

  if (foe.x !== intent.destX || foe.y !== intent.destY) {
    const reach = reachable(state, foe);
    let node = reach.get(key(intent.destX, intent.destY));
    if (!node) {
      // Destination unreachable now (blocked or shoved away): get as close
      // as movement allows, cheapest first, stable order.
      const sorted = [...reach.values()].sort((a, b) =>
        manhattan(a.x, a.y, intent.destX, intent.destY)
        - manhattan(b.x, b.y, intent.destX, intent.destY)
        || a.cost - b.cost || (a.y * W + a.x) - (b.y * W + b.x));
      node = sorted[0];
    }
    if (node && node.path.length) {
      const from = { x: foe.x, y: foe.y };
      foe.x = node.x; foe.y = node.y;
      foe.facing = node.x >= from.x ? 1 : -1;
      events.push({ type: 'move', id: foe.id, fromX: from.x, fromY: from.y, path: node.path });
    }
  }

  const s = intent.strike;
  if (!s) {
    events.push({ type: 'advance', id: foe.id, x: foe.x, y: foe.y });
    return events;
  }
  let tx, ty, legal;
  if (s.ranged) {
    tx = s.tx; ty = s.ty;
    const band = rangeBand(state, foe);
    const d = manhattan(foe.x, foe.y, tx, ty);
    legal = d >= band.min && d <= band.max && hasLos(state, foe.x, foe.y, tx, ty);
  } else {
    tx = foe.x + s.dirX; ty = foe.y + s.dirY;
    legal = inBounds(tx, ty);
  }
  foe.facing = tx >= foe.x ? 1 : -1;
  events.push({ type: 'attack', id: foe.id, kind: foe.kind, tx, ty });
  const victim = legal ? unitAt(state, tx, ty) : null;
  const heart = legal && isCrystal(state, tx, ty);
  if ((victim && victim.side === 'hero') || heart) {
    hurt(state, heart ? state.crystal : victim, bp.dmg, events, { source: foe.kind });
    if (victim && victim.alive && bp.push) {
      pushUnit(state, victim, s.dirX, s.dirY, events);
    }
  } else {
    events.push({ type: 'whiff', id: foe.id, x: tx, y: ty });
    log(state, `${foe.name}'s blow lands on empty stone.`);
  }
  checkEnd(state);
  return events;
}

/**
 * Close the round after the enemy phase: ember vents burn whoever stands in
 * them, cooldowns tick, telegraphed spawns materialise, the next wave's
 * telegraphs appear on schedule, Wardens refresh and new intents are planned.
 */
export function finishRound(state) {
  const events = [];
  for (const u of state.units) {
    if (!u.alive) continue;
    const info = TERRAIN_INFO[tileAt(state, u.x, u.y)];
    if (info.hazard) {
      events.push({ type: 'hazard', id: u.id, x: u.x, y: u.y, amount: info.hazard });
      hurt(state, u, info.hazard, events, { ignoreCover: true, source: 'ember' });
    }
  }
  checkEnd(state);
  if (state.phase === 'won' || state.phase === 'lost') return events;

  state.round++;
  for (const h of state.units) {
    if (h.side !== 'hero') continue;
    h.moved = false; h.acted = false;
    if (h.cooldown > 0) h.cooldown--;
  }
  // Materialise last round's telegraphs on free tiles near their marker.
  for (const p of state.pending) {
    let spot = { x: p.x, y: p.y };
    if (unitAt(state, spot.x, spot.y) || isCrystal(state, spot.x, spot.y)) {
      const near = spawnTiles(state)
        .sort((a, b) => manhattan(a[0], a[1], p.x, p.y) - manhattan(b[0], b[1], p.x, p.y))[0];
      if (!near) continue;
      spot = { x: near[0], y: near[1] };
    }
    const foe = makeUnit(p.kind, spot.x, spot.y);
    state.units.push(foe);
    events.push({ type: 'spawn', id: foe.id, x: spot.x, y: spot.y, kind: p.kind });
  }
  state.pending = [];
  // Schedule the next wave's telegraphs.
  WAVES.forEach((wave, i) => {
    if (!state.spawnedWaves[i] && state.round >= wave.telegraphRound) {
      spawnWave(state, i, false);
      log(state, `Ember-signs flare at the edges — wave ${i + 1} is coming!`);
      events.push({ type: 'telegraph', wave: i + 1 });
    }
  });
  state.phase = 'player';
  planIntents(state);
  log(state, `Round ${state.round}. The Wardens act.`);
  checkEnd(state);
  return events;
}

/** Victory: final wave spawned and every foe unmade. Defeat: Heart or Wardens gone. */
export function checkEnd(state) {
  if (state.phase === 'won' || state.phase === 'lost') return state.phase;
  if (state.crystal.hp <= 0 || heroes(state).length === 0) {
    state.phase = 'lost';
    state.result = state.crystal.hp <= 0 ? 'The Heart Crystal shattered.' : 'The Wardens have fallen.';
    log(state, state.result);
  } else if (state.spawnedWaves.every(Boolean) && state.pending.length === 0
    && enemies(state).length === 0) {
    state.phase = 'won';
    state.score += state.crystal.hp * 25 + heroes(state).length * 150
      + Math.max(0, 12 - state.round) * 40;
    state.result = 'The Emberfall is turned back. The Heart still beats.';
    log(state, state.result);
  }
  return state.phase;
}

/**
 * Place a fresh unit on the board (wave materialisation uses the same path
 * internally). Exported for screenshot staging and logic tests, which build
 * scripted boards through the real unit factory instead of faking shapes.
 */
export function spawnUnit(state, kind, x, y) {
  const unit = makeUnit(kind, x, y);
  state.units.push(unit);
  return unit;
}

/** Deep snapshot for undo (the seeded rng function is re-attached after). */
export function snapshot(state) {
  const { rng, ...rest } = state;
  return JSON.stringify(rest);
}
export function restore(state, snap) {
  const rng = state.rng;
  const data = JSON.parse(snap);
  for (const k of Object.keys(state)) delete state[k];
  Object.assign(state, data);
  state.rng = rng;
  return state;
}
