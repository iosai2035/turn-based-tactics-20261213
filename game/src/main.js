// Emberfall Wardens — controller. Owns input (mouse, touch, keyboard), the
// animation clock, effect scheduling from rule events, undo snapshots and
// the enemy-phase sequence. All game logic lives in rules.js; all drawing
// lives in render.js. Screenshot scenes (?shot=...) stage deterministic
// boards through shots.js and freeze the clock.

import {
  newGame, reachable, validTargets, heroMove, heroAttack, heroSpecial,
  heroWait, resolveEnemy, finishRound, snapshot, restore, heroes, enemies,
  unitAt, tileAt, T, KINDS, inBounds,
} from './rules.js';
import { render, VIEW, pixelToTile } from './render.js';
import { unlockAudio, toggleMute, isMuted, sfx } from './audio.js';
import { stageShot } from './shots.js';

const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
canvas.width = VIEW.w;
canvas.height = VIEW.h;
const statusEl = document.getElementById('status');

const params = new URLSearchParams(location.search);
const shotName = params.get('shot');
let seed = Number(params.get('seed')) || Math.floor(Math.random() * 1e9);

const view = {
  state: null, screen: 'title', time: 0, buttons: [],
  selectedId: null, mode: 'move', reach: null, targets: null, specialTiles: null,
  hover: null, cursor: null, mouse: null, pathPreview: null, pathFrom: null,
  fx: [], anims: new Map(), shake: 0, banner: null, hint: '',
  focusUnit: null, canUndo: false, enemyActingId: null, muted: false,
};
let undoStack = [];
let busy = false;
let fxSeed = 1;

function announce(msg) { if (statusEl) statusEl.textContent = msg; }

function startGame(newSeed) {
  seed = newSeed;
  view.state = newGame(seed);
  view.screen = 'play';
  view.fx = [];
  view.anims.clear();
  undoStack = [];
  busy = false;
  view.enemyActingId = null;
  selectHero(heroes(view.state)[0]);
  banner('ROUND 1 — WAVE 1', '#fb923c');
  announce('Round 1. Defend the Heart Crystal against wave 1.');
}

function banner(text, color) {
  view.banner = { text, color, t0: view.time };
}

function selected() {
  return view.state.units.find((u) => u.id === view.selectedId && u.alive) || null;
}

function refreshHighlights() {
  const hero = selected();
  view.reach = null; view.targets = null; view.specialTiles = null;
  view.pathPreview = null;
  if (!hero || view.state.phase !== 'player' || busy) {
    view.hint = view.state.phase === 'enemy' ? 'The foes resolve their telegraphed blows…'
      : 'Select a Warden to act.';
    return;
  }
  if (view.mode === 'special' && hero.kind === 'thornshot' && !hero.acted) {
    view.specialTiles = volleyTiles(hero);
    view.hint = `${hero.name}: choose a direction for Piercing Volley (Esc cancels).`;
    return;
  }
  if (!hero.moved && view.mode === 'move') view.reach = reachable(view.state, hero);
  if (!hero.acted) view.targets = validTargets(view.state, hero);
  if (hero.acted) view.hint = `${hero.name} has acted. Tab for the next Warden, E to end the turn.`;
  else if (view.mode === 'attack') view.hint = `${hero.name}: click an orange tile to strike${hero.kind === 'tidecaller' ? ' or a green tile to mend' : ''}.`;
  else if (!hero.moved) view.hint = `${hero.name}: teal tiles are reachable, orange tiles are strikes. Move and act in any order.`;
  else view.hint = `${hero.name} has moved — now strike, use a special (Q), or wait (Space).`;
}

function volleyTiles(hero) {
  const out = [];
  for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
    for (let step = 1; step <= 4; step++) {
      const x = hero.x + dx * step, y = hero.y + dy * step;
      if (!inBounds(x, y) || tileAt(view.state, x, y) === T.WALL) break;
      out.push({ x, y, dx, dy });
    }
  }
  return out;
}

function selectHero(hero) {
  if (!hero) { view.selectedId = null; refreshHighlights(); return; }
  view.selectedId = hero.id;
  view.mode = 'move';
  view.focusUnit = hero;
  view.cursor = { x: hero.x, y: hero.y };
  refreshHighlights();
}

function pushUndo() {
  undoStack.push(snapshot(view.state));
  if (undoStack.length > 30) undoStack.shift();
  view.canUndo = true;
}

function doUndo() {
  if (busy || view.state.phase !== 'player' || !undoStack.length) return;
  restore(view.state, undoStack.pop());
  view.canUndo = undoStack.length > 0;
  view.fx = [];
  view.anims.clear();
  const hero = heroes(view.state).find((h) => !h.acted) || heroes(view.state)[0];
  selectHero(hero);
  sfx.select();
  announce('Undone.');
}

// ---- event playback -----------------------------------------------------

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** Turn rule events into timed effects/sounds; returns total duration (s). */
function playEvents(events) {
  let cursor = 0;
  const at = (delay) => view.time + delay;
  for (const ev of events) {
    const unit = ev.id ? view.state.units.find((u) => u.id === ev.id) : null;
    switch (ev.type) {
      case 'move': {
        const dur = 0.13 * ev.path.length + 0.12;
        view.anims.set(ev.id, { path: ev.path, fromX: ev.fromX, fromY: ev.fromY, t0: at(cursor), dur });
        ev.path.forEach((_, i) => setTimeout(() => sfx.step(), (cursor + i * 0.13) * 1000));
        cursor += dur;
        break;
      }
      case 'push': {
        view.anims.set(ev.id, { path: [{ x: ev.x, y: ev.y }], fromX: ev.fromX, fromY: ev.fromY, t0: at(cursor), dur: 0.26 });
        setTimeout(() => sfx.push(), cursor * 1000);
        cursor += 0.26;
        break;
      }
      case 'attack': {
        const from = unit ? { x: unit.x, y: unit.y } : { x: ev.tx, y: ev.ty };
        const dx = Math.sign(ev.tx - from.x) * 16, dy = Math.sign(ev.ty - from.y) * 10;
        view.anims.set(ev.id, { lunge: { dx, dy }, t0: at(cursor), dur: 0.34 });
        const ranged = KINDS[ev.kind].rangeMax > 1;
        if (ranged) {
          view.fx.push({ kind: 'proj', x0: from.x, y0: from.y, x1: ev.tx, y1: ev.ty, t0: at(cursor + 0.08), dur: 0.3, color: ev.kind === 'spitter' ? '#a3e635' : '#fde68a' });
          setTimeout(() => sfx.bow(), cursor * 1000);
        } else {
          setTimeout(() => sfx.swing(), cursor * 1000);
        }
        cursor += ranged ? 0.42 : 0.3;
        break;
      }
      case 'special': {
        if (unit) {
          view.fx.push({ kind: 'ring', x: unit.x, y: unit.y, t0: at(cursor), dur: 0.55, color: '#c084fc', r: 74 });
          view.fx.push({ kind: 'burst', x: unit.x, y: unit.y, t0: at(cursor), dur: 0.5, color: '#e9d5ff', n: 18, seed: fxSeed++ });
        }
        if (ev.kind === 'thornshot' && ev.tx !== undefined) {
          view.fx.push({ kind: 'proj', x0: unit.x, y0: unit.y, x1: ev.tx, y1: ev.ty, t0: at(cursor), dur: 0.34, color: '#c084fc' });
        }
        setTimeout(() => (ev.kind === 'bulwark' ? sfx.slam() : ev.kind === 'tidecaller' ? sfx.shield() : sfx.bow()), cursor * 1000);
        if (ev.kind === 'bulwark') view.shake = Math.max(view.shake, 7);
        cursor += 0.4;
        break;
      }
      case 'damage': case 'crystalHit': {
        const label = ev.amount > 0 ? `-${ev.amount}` : ev.absorbed > 0 ? 'BLOCKED' : 'COVER';
        view.fx.push({ kind: 'text', x: ev.x, y: ev.y, text: label, color: ev.type === 'crystalHit' ? '#fb923c' : '#fca5a5', t0: at(cursor), dur: 0.95, size: ev.amount >= 3 ? 30 : 24 });
        view.fx.push({ kind: 'flash', x: ev.x, y: ev.y, t0: at(cursor), dur: 0.3 });
        view.fx.push({ kind: 'burst', x: ev.x, y: ev.y, t0: at(cursor), dur: 0.5, color: ev.type === 'crystalHit' ? '#fb923c' : '#f87171', n: 12, seed: fxSeed++ });
        setTimeout(() => (ev.type === 'crystalHit' ? sfx.crystal() : sfx.hit()), cursor * 1000);
        if (ev.type === 'crystalHit') view.shake = Math.max(view.shake, 9);
        if (ev.killed) {
          view.fx.push({ kind: 'burst', x: ev.x, y: ev.y, t0: at(cursor + 0.1), dur: 0.8, color: '#fdba74', n: 26, seed: fxSeed++ });
          view.fx.push({ kind: 'text', x: ev.x, y: ev.y, text: 'UNMADE', color: '#fbbf24', t0: at(cursor + 0.15), dur: 1.1, size: 20 });
          setTimeout(() => sfx.death(), (cursor + 0.1) * 1000);
          cursor += 0.35;
        }
        cursor += 0.12;
        break;
      }
      case 'slam': {
        view.fx.push({ kind: 'text', x: ev.x, y: ev.y, text: 'SLAM!', color: '#fde68a', t0: at(cursor), dur: 0.9, size: 22 });
        view.shake = Math.max(view.shake, 6);
        setTimeout(() => sfx.slam(), cursor * 1000);
        cursor += 0.15;
        break;
      }
      case 'whiff': {
        view.fx.push({ kind: 'text', x: ev.x, y: ev.y, text: 'WHIFF!', color: '#5eead4', t0: at(cursor), dur: 1.0, size: 23 });
        setTimeout(() => sfx.whiff(), cursor * 1000);
        cursor += 0.3;
        break;
      }
      case 'heal': {
        view.fx.push({ kind: 'text', x: ev.x, y: ev.y, text: `+${ev.amount}`, color: '#4ade80', t0: at(cursor), dur: 0.95, size: 24 });
        view.fx.push({ kind: 'burst', x: ev.x, y: ev.y, t0: at(cursor), dur: 0.6, color: '#86efac', n: 12, seed: fxSeed++ });
        setTimeout(() => sfx.heal(), cursor * 1000);
        cursor += 0.15;
        break;
      }
      case 'shield': {
        view.fx.push({ kind: 'ring', x: ev.x, y: ev.y, t0: at(cursor), dur: 0.55, color: '#38bdf8', r: 44 });
        cursor += 0.08;
        break;
      }
      case 'hazard': {
        view.fx.push({ kind: 'burst', x: ev.x, y: ev.y, t0: at(cursor), dur: 0.7, color: '#fb923c', n: 20, seed: fxSeed++ });
        view.fx.push({ kind: 'text', x: ev.x, y: ev.y, text: 'EMBER!', color: '#fdba74', t0: at(cursor), dur: 0.95, size: 20 });
        setTimeout(() => sfx.hazard(), cursor * 1000);
        cursor += 0.3;
        break;
      }
      case 'spawn': {
        view.fx.push({ kind: 'ring', x: ev.x, y: ev.y, t0: at(cursor), dur: 0.6, color: '#ef4444', r: 52 });
        view.fx.push({ kind: 'burst', x: ev.x, y: ev.y, t0: at(cursor), dur: 0.6, color: '#f87171', n: 16, seed: fxSeed++ });
        setTimeout(() => sfx.spawn(), cursor * 1000);
        cursor += 0.18;
        break;
      }
      case 'telegraph': {
        banner(`WAVE ${ev.wave} APPROACHES`, '#f87171');
        setTimeout(() => sfx.telegraph(), cursor * 1000);
        break;
      }
      default: break;
    }
  }
  return cursor;
}

async function playAndWait(events, padMs = 90) {
  const dur = playEvents(events);
  await sleep(dur * 1000 + padMs);
}

function afterHeroAction(hero) {
  refreshHighlights();
  if (view.state.phase === 'won' || view.state.phase === 'lost') return endScreen();
  if (hero.acted) {
    const next = heroes(view.state).find((h) => !h.acted);
    if (next) selectHero(next);
    else { view.selectedId = null; refreshHighlights(); view.hint = 'All Wardens have acted — press E or END TURN.'; }
  }
}

function endScreen() {
  view.screen = view.state.phase;
  view.selectedId = null;
  view.reach = view.targets = view.specialTiles = null;
  if (view.state.phase === 'won') sfx.victory(); else sfx.defeat();
  announce(view.state.result);
}

async function endTurn() {
  if (busy || view.screen !== 'play' || view.state.phase !== 'player') return;
  busy = true;
  undoStack = [];
  view.canUndo = false;
  view.state.phase = 'enemy';
  view.selectedId = null;
  refreshHighlights();
  banner('FOE PHASE', '#f87171');
  sfx.endTurn();
  announce('Enemy phase. Telegraphs resolve.');
  await sleep(650);
  for (const foe of enemies(view.state)) {
    if (view.state.phase === 'won' || view.state.phase === 'lost') break;
    if (!foe.alive) continue;
    view.enemyActingId = foe.id;
    view.focusUnit = foe;
    const events = resolveEnemy(view.state, foe);
    await playAndWait(events, 160);
  }
  view.enemyActingId = null;
  if (view.state.phase !== 'won' && view.state.phase !== 'lost') {
    const events = finishRound(view.state);
    await playAndWait(events, 200);
  }
  busy = false;
  if (view.state.phase === 'won' || view.state.phase === 'lost') return endScreen();
  banner(`ROUND ${view.state.round}`, '#5eead4');
  selectHero(heroes(view.state).find((h) => !h.acted) || heroes(view.state)[0]);
  announce(`Round ${view.state.round}. Your move.`);
}

// ---- actions ------------------------------------------------------------

function tryTileAction(tile) {
  const state = view.state;
  if (view.screen !== 'play' || busy || state.phase !== 'player' || !tile) return;
  const hero = selected();
  const clicked = unitAt(state, tile.x, tile.y);

  if (hero && view.mode === 'special' && hero.kind === 'thornshot') {
    const spot = (view.specialTiles || []).find((t) => t.x === tile.x && t.y === tile.y);
    if (spot) {
      pushUndo();
      const events = heroSpecial(state, hero, { x: hero.x + spot.dx, y: hero.y + spot.dy });
      view.mode = 'move';
      playEvents(events);
      afterHeroAction(hero);
      return;
    }
    view.mode = 'move';
    refreshHighlights();
    return;
  }

  // Strike / mend a highlighted target.
  if (hero && !hero.acted && view.targets) {
    const target = view.targets.find((t) => t.x === tile.x && t.y === tile.y);
    if (target) {
      pushUndo();
      const events = heroAttack(state, hero, target);
      playEvents(events);
      afterHeroAction(hero);
      return;
    }
  }
  // Move along a highlighted path.
  if (hero && !hero.moved && view.reach) {
    const node = view.reach.get(tile.x + ',' + tile.y);
    if (node && node.cost > 0) {
      pushUndo();
      const events = heroMove(state, hero, node);
      playEvents(events);
      refreshHighlights();
      return;
    }
  }
  // Select another Warden, or inspect a foe.
  if (clicked && clicked.side === 'hero') {
    selectHero(clicked);
    sfx.select();
  } else if (clicked) {
    view.focusUnit = clicked;
    sfx.cursor();
  } else if (hero) {
    view.focusUnit = hero;
  }
}

function pressButton(id) {
  unlockAudio();
  const state = view.state;
  const hero = selected();
  switch (id) {
    case 'mute':
      view.muted = toggleMute();
      break;
    case 'start':
      startGame(seed);
      sfx.select();
      break;
    case 'restart':
      startGame(Math.floor(Math.random() * 1e9));
      break;
    case 'endturn':
      endTurn();
      break;
    case 'undo':
      doUndo();
      break;
    case 'attack':
      if (hero && !hero.acted) {
        view.mode = view.mode === 'attack' ? 'move' : 'attack';
        refreshHighlights();
        sfx.select();
      }
      break;
    case 'special': {
      if (!hero || hero.acted || hero.cooldown > 0 || busy) break;
      if (hero.kind === 'thornshot') {
        view.mode = view.mode === 'special' ? 'move' : 'special';
        refreshHighlights();
        sfx.select();
      } else {
        pushUndo();
        const events = heroSpecial(state, hero);
        playEvents(events);
        afterHeroAction(hero);
      }
      break;
    }
    case 'wait':
      if (hero && !hero.acted && !busy) {
        pushUndo();
        heroWait(state, hero);
        afterHeroAction(hero);
      }
      break;
    default: break;
  }
}

// ---- input --------------------------------------------------------------

function toLogical(ev) {
  const rect = canvas.getBoundingClientRect();
  return {
    x: (ev.clientX - rect.left) * (VIEW.w / rect.width),
    y: (ev.clientY - rect.top) * (VIEW.h / rect.height),
  };
}

canvas.addEventListener('pointermove', (ev) => {
  const p = toLogical(ev);
  view.mouse = p;
  view.hover = pixelToTile(p.x, p.y);
  updatePathPreview();
});
canvas.addEventListener('pointerdown', (ev) => {
  unlockAudio();
  const p = toLogical(ev);
  view.mouse = p;
  const btn = [...view.buttons].reverse()
    .find((b) => p.x >= b.x && p.x <= b.x + b.w && p.y >= b.y && p.y <= b.y + b.h);
  if (btn) {
    if (!btn.disabled) pressButton(btn.id);
    return;
  }
  const tile = pixelToTile(p.x, p.y);
  if (tile) {
    view.cursor = tile;
    tryTileAction(tile);
  }
});

function updatePathPreview() {
  view.pathPreview = null;
  const hero = selected();
  const tile = view.cursor && document.activeElement === canvas ? view.cursor : view.hover;
  if (!hero || !view.reach || !tile || busy) return;
  const node = view.reach.get(tile.x + ',' + tile.y);
  if (node && node.cost > 0) {
    view.pathPreview = node.path;
    view.pathFrom = { x: hero.x, y: hero.y };
  }
}

window.addEventListener('keydown', (ev) => {
  unlockAudio();
  const key = ev.key.toLowerCase();
  if (view.screen === 'title') {
    if (key === 'enter' || key === ' ') { ev.preventDefault(); pressButton('start'); }
    return;
  }
  if (view.screen === 'won' || view.screen === 'lost') {
    if (key === 'r' || key === 'enter') pressButton('restart');
    return;
  }
  // WASD and arrows both steer the cursor; F toggles attack targeting so
  // the two never fight over the A key.
  const dirs = { arrowup: [0, -1], w: [0, -1], arrowdown: [0, 1], s: [0, 1], arrowleft: [-1, 0], a: [-1, 0], arrowright: [1, 0], d: [1, 0] };
  if (key === 'tab') {
    ev.preventDefault();
    const ready = heroes(view.state).filter((h) => !h.acted);
    const pool = ready.length ? ready : heroes(view.state);
    const i = pool.findIndex((h) => h.id === view.selectedId);
    selectHero(pool[(i + 1) % pool.length]);
    sfx.select();
  } else if (key === 'e') endTurn();
  else if (key === 'u') doUndo();
  else if (key === 'm') pressButton('mute');
  else if (key === 'r') startGame(Math.floor(Math.random() * 1e9));
  else if (key === 'q') pressButton('special');
  else if (key === ' ') { ev.preventDefault(); pressButton('wait'); }
  else if (key === 'escape') {
    view.mode = 'move';
    refreshHighlights();
  } else if (['1', '2', '3'].includes(key)) {
    const hero = heroes(view.state)[Number(key) - 1];
    if (hero) { selectHero(hero); sfx.select(); }
  } else if (key === 'enter') {
    if (view.cursor) tryTileAction(view.cursor);
  } else if (key === 'f') {
    pressButton('attack');
  } else if (dirs[key]) {
    const [dx, dy] = dirs[key];
    ev.preventDefault();
    const cur = view.cursor || { x: 3, y: 4 };
    view.cursor = {
      x: Math.min(7, Math.max(0, cur.x + dx)),
      y: Math.min(7, Math.max(0, cur.y + dy)),
    };
    view.hover = view.cursor;
    sfx.cursor();
    updatePathPreview();
  }
});

// ---- boot & frame loop ----------------------------------------------------

if (shotName) {
  const staged = stageShot(shotName, seed);
  Object.assign(view, staged.view);
  view.state = staged.state;
  view.screen = staged.screen;
  view.time = staged.time;
  view.canUndo = !!staged.view.canUndo;
  refreshHighlightsForShot(staged);
} else {
  view.state = newGame(seed);
  view.screen = 'title';
  view.hint = '';
}

function refreshHighlightsForShot(staged) {
  // Shots stage their own highlights; only fill gaps they left open.
  if (staged.view.reach === undefined && staged.view.selectedId) {
    const hero = selected();
    if (hero && !hero.moved) view.reach = reachable(view.state, hero);
    if (hero && !hero.acted) view.targets = validTargets(view.state, hero);
  }
}

let lastTs = performance.now();
function frame(ts) {
  const dt = Math.min(0.05, (ts - lastTs) / 1000);
  lastTs = ts;
  if (!shotName) view.time += dt;
  view.shake = Math.max(0, view.shake - dt * 26);
  view.fx = view.fx.filter((fx) => view.time - fx.t0 < fx.dur + 0.05);
  for (const [id, anim] of view.anims) {
    if (view.time - anim.t0 > anim.dur + 0.05) view.anims.delete(id);
  }
  if (view.focusUnit && !view.focusUnit.alive) view.focusUnit = selected();
  render(ctx, view);
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
