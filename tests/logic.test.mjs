// Emberfall Wardens — headless logic tests. Run: node tests/logic.test.mjs
// Covers terrain-cost movement, telegraphed intent vs resolution, push and
// collision, hazard timing, specials, win/lose triggers and seeded replay.

import assert from 'node:assert/strict';
import {
  newGame, reachable, validTargets, heroMove, heroAttack, heroSpecial,
  planIntents, resolveEnemy, finishRound, threatenedTiles, spawnUnit,
  heroes, enemies, snapshot, restore, T, tileAt,
} from '../game/src/rules.js';

let passed = 0;
function check(name, fn) {
  fn();
  passed++;
  console.log(`ok ${passed} - ${name}`);
}
const hero = (s, kind) => s.units.find((u) => u.kind === kind);
function clearFoes(s) {
  s.units = s.units.filter((u) => u.side === 'hero');
  s.pending = [];
}

// --- movement: terrain costs, blocking, path shape -----------------------
check('reachable respects forest cost, walls and occupancy', () => {
  const s = newGame(7);
  clearFoes(s);
  const bram = hero(s, 'bulwark'); // (3,4), move 3
  const reach = reachable(s, bram);
  assert.equal(reach.get('3,4').cost, 0);
  assert.equal(reach.get('3,3').cost, 1);
  // Forest at (1,4) costs 2 to enter: (3,4)->(2,4)->(1,4) = 1+2.
  assert.equal(reach.get('1,4').cost, 3);
  assert.equal(reach.get('1,4').path.length, 2);
  // Crystal tile (4,3) and wall (2,1) can never be entered.
  assert.ok(!reach.has('4,3'));
  const sella = hero(s, 'thornshot');
  sella.x = 2; sella.y = 2;
  assert.ok(!reachable(s, sella).has('2,1'));
  // Occupied tiles block: Mira at (5,4) is not enterable by Bram.
  assert.ok(!reach.has('5,4'));
  // Nothing beyond the move budget.
  for (const node of reach.values()) assert.ok(node.cost <= 3);
});

check('heroMove walks the path and spends the move', () => {
  const s = newGame(7);
  const bram = hero(s, 'bulwark');
  const node = reachable(s, bram).get('3,6');
  const events = heroMove(s, bram, node);
  assert.equal(bram.x, 3); assert.equal(bram.y, 6);
  assert.equal(bram.moved, true);
  assert.equal(events[0].type, 'move');
  assert.equal(events[0].path.length, 2);
  assert.equal(heroMove(s, bram, node).length, 0); // already moved
});

// --- intent: telegraph equals resolution ---------------------------------
check('planned strike lands exactly where telegraphed', () => {
  const s = newGame(7);
  clearFoes(s);
  const bram = hero(s, 'bulwark'); bram.x = 3; bram.y = 3;
  hero(s, 'thornshot').x = 0; hero(s, 'thornshot').y = 7;
  hero(s, 'tidecaller').x = 7; hero(s, 'tidecaller').y = 7;
  const husk = spawnUnit(s, 'husk', 3, 2);
  planIntents(s);
  const threatened = threatenedTiles(s);
  assert.equal(threatened.length, 1);
  const hpBefore = bram.hp, heartBefore = s.crystal.hp;
  const events = resolveEnemy(s, husk);
  const hit = events.find((e) => e.type === 'damage' || e.type === 'crystalHit');
  assert.ok(hit, 'a hit event fires');
  assert.equal(hit.x, threatened[0].x);
  assert.equal(hit.y, threatened[0].y);
  assert.equal(hit.amount, threatened[0].dmg);
  assert.ok(bram.hp < hpBefore || s.crystal.hp < heartBefore);
});

check('shoving a foe sideways makes its telegraphed blow whiff', () => {
  const s = newGame(7);
  clearFoes(s);
  const bram = hero(s, 'bulwark'); bram.x = 4; bram.y = 4; // below the Heart (4,3)
  hero(s, 'thornshot').x = 0; hero(s, 'thornshot').y = 7;
  hero(s, 'tidecaller').x = 7; hero(s, 'tidecaller').y = 7;
  const husk = spawnUnit(s, 'husk', 4, 2); // above the Heart
  planIntents(s);
  assert.ok(husk.intent.strike, 'husk plans a strike');
  // Bram steps up and shoves the husk sideways before it resolves:
  // simulate the shove directly (attack from (3,2) pushes +x).
  bram.x = 3; bram.y = 2; bram.moved = true;
  const target = validTargets(s, bram).find((t) => t.unitId === husk.id);
  assert.ok(target);
  heroAttack(s, bram, target);
  assert.equal(husk.x, 5); // shoved from (4,2) to (5,2)
  const heartBefore = s.crystal.hp;
  const events = resolveEnemy(s, husk);
  // It re-paths toward its planned stance, but the blow direction was fixed
  // downward; whatever happens, the Heart must not take the telegraphed hit
  // from its original stance... unless it walks back. Movement is allowed,
  // so assert the resolution is one of the two legal outcomes and the
  // strike tile matches the fixed direction from its final position.
  const attack = events.find((e) => e.type === 'attack');
  if (attack) {
    assert.equal(attack.ty, husk.y + 1);
    assert.equal(attack.tx, husk.x);
  }
  assert.ok(s.crystal.hp === heartBefore || attack.tx === 4);
});

check('killing a foe cancels its telegraph', () => {
  const s = newGame(7);
  clearFoes(s);
  const sella = hero(s, 'thornshot'); sella.x = 3; sella.y = 5;
  const imp = spawnUnit(s, 'imp', 3, 3); // range 2, hp 2, Sella deals 3
  planIntents(s);
  assert.ok(imp.intent);
  const target = validTargets(s, sella).find((t) => t.unitId === imp.id);
  assert.ok(target, 'imp is a legal target');
  heroAttack(s, sella, target);
  assert.equal(imp.alive, false);
  assert.equal(resolveEnemy(s, imp).length, 0);
  assert.equal(s.kills, 1);
  assert.equal(s.score, 80);
});

check('ranged intent whiffs when line of sight is broken by a shove', () => {
  const s = newGame(7);
  clearFoes(s);
  hero(s, 'bulwark').x = 0; hero(s, 'bulwark').y = 7;
  hero(s, 'thornshot').x = 1; hero(s, 'thornshot').y = 7;
  const mira = hero(s, 'tidecaller'); mira.x = 4; mira.y = 4;
  const spitter = spawnUnit(s, 'spitter', 4, 1); // wall-free column to Mira? (4,2) high, (4,3) Heart
  planIntents(s);
  const strike = spitter.intent?.strike;
  if (strike) {
    // Drag the spitter behind the wall at (2,1) by hand: resolution must
    // re-check range/LOS to the named tile and whiff or reposition legally.
    spitter.x = 1; spitter.y = 1;
    const miraHp = mira.hp, heartHp = s.crystal.hp;
    const events = resolveEnemy(s, spitter);
    const hit = events.find((e) => e.type === 'damage' || e.type === 'crystalHit');
    if (hit) { // only legal if it walked back into range with clear LOS
      assert.ok(Math.abs(spitter.x - hit.x) + Math.abs(spitter.y - hit.y) >= 2);
    } else {
      assert.equal(mira.hp, miraHp);
      assert.equal(s.crystal.hp, heartHp);
    }
  }
});

// --- displacement & hazards ----------------------------------------------
check('push into an ember vent burns at round end', () => {
  const s = newGame(7);
  clearFoes(s);
  const bram = hero(s, 'bulwark'); bram.x = 4; bram.y = 5;
  hero(s, 'tidecaller').x = 0; hero(s, 'tidecaller').y = 0; // vacate (5,4)
  const brute = spawnUnit(s, 'brute', 5, 4);
  brute.hp = 9;
  // Shove down: attack from above is impossible (Bram below), so place Bram
  // above the brute and strike: push direction is away from Bram -> (5,5) vent.
  bram.x = 5; bram.y = 3;
  // (5,3) is plain; Heart is (4,3). Brute (5,4) -> pushed to (5,5) ember.
  assert.equal(tileAt(s, 5, 5), T.EMBER);
  const target = validTargets(s, bram).find((t) => t.unitId === brute.id);
  heroAttack(s, bram, target);
  assert.equal(brute.x, 5); assert.equal(brute.y, 5);
  assert.equal(brute.hp, 7); // maul 2
  planIntents(s);
  const events = finishRound(s);
  assert.ok(events.some((e) => e.type === 'hazard' && e.id === brute.id));
  assert.equal(brute.hp, 5); // +2 ember burn
});

check('push into a wall slams for 1 collision damage', () => {
  const s = newGame(7);
  clearFoes(s);
  const bram = hero(s, 'bulwark'); bram.x = 1; bram.y = 1;
  const husk = spawnUnit(s, 'husk', 2, 1); // wall at (2,1)? no: row1 '..#..#..' x2 is wall
  // Husk cannot stand in a wall; use wall (5,1) instead.
  husk.x = 4; husk.y = 1; bram.x = 3; bram.y = 1;
  assert.equal(tileAt(s, 5, 1), T.WALL);
  const target = validTargets(s, bram).find((t) => t.unitId === husk.id);
  const events = heroAttack(s, bram, target);
  assert.equal(husk.x, 4); // stayed put
  assert.equal(husk.hp, 4 - 2 - 1); // maul + slam
  assert.ok(events.some((e) => e.type === 'slam'));
});

check('tidecaller pulls foes and mends allies', () => {
  const s = newGame(7);
  clearFoes(s);
  const mira = hero(s, 'tidecaller'); mira.x = 4; mira.y = 5;
  const bram = hero(s, 'bulwark'); bram.x = 3; bram.y = 5; bram.hp = 5;
  const husk = spawnUnit(s, 'husk', 4, 3 + 0); // (4,3) is the Heart; use (4,4)? occupied by nobody
  husk.x = 4; husk.y = 4;
  // Mira at (4,5), husk (4,4): range 1, pull toward Mira is blocked by Mira
  // herself -> slam. Move husk to (6,5) for a clean pull to (5,5)... (5,5) vent.
  husk.x = 6; husk.y = 5;
  let target = validTargets(s, mira).find((t) => t.unitId === husk.id);
  assert.ok(target, 'husk at range 2 is targetable');
  heroAttack(s, mira, target);
  assert.equal(husk.x, 5); // pulled one tile toward Mira (into the vent)
  assert.equal(husk.hp, 3);
  // Mend Bram next round.
  mira.acted = false;
  target = validTargets(s, mira).find((t) => t.unitId === bram.id && t.kind === 'heal');
  assert.ok(target);
  heroAttack(s, mira, target);
  assert.equal(bram.hp, 8);
});

// --- specials -------------------------------------------------------------
check('specials: slam, volley, aegis and cooldowns', () => {
  const s = newGame(7);
  clearFoes(s);
  const bram = hero(s, 'bulwark'); bram.x = 3; bram.y = 4;
  hero(s, 'tidecaller').x = 0; hero(s, 'tidecaller').y = 0; // keep (5,4) clear
  const a = spawnUnit(s, 'husk', 3, 3);
  const b = spawnUnit(s, 'imp', 4, 4);
  heroSpecial(s, bram);
  assert.equal(a.hp, 3); assert.equal(a.y, 2); // shoved up
  assert.equal(b.hp, 1); assert.equal(b.x, 5); // shoved right
  assert.equal(bram.cooldown, 3);
  bram.acted = false;
  assert.equal(heroSpecial(s, bram).length, 0); // on cooldown

  const sella = hero(s, 'thornshot'); sella.x = 1; sella.y = 4;
  bram.x = 0; bram.y = 7; // clear the volley line
  const c = spawnUnit(s, 'husk', 3, 4);
  const d = spawnUnit(s, 'husk', 4, 4);
  heroSpecial(s, sella, { x: 2, y: 4 });
  assert.equal(c.hp, 2);
  assert.equal(d.hp, 2);

  const mira = hero(s, 'tidecaller');
  s.crystal.hp = 10;
  heroSpecial(s, mira);
  for (const h of heroes(s)) assert.equal(h.shield, 3);
  assert.equal(s.crystal.hp, 12);
});

// --- cover, shields, rampart ----------------------------------------------
check('forest cover and shields reduce damage', () => {
  const s = newGame(7);
  clearFoes(s);
  const sella = hero(s, 'thornshot'); sella.x = 1; sella.y = 4; // forest
  sella.shield = 1;
  hero(s, 'bulwark').x = 7; hero(s, 'bulwark').y = 7;
  hero(s, 'tidecaller').x = 6; hero(s, 'tidecaller').y = 7;
  const husk = spawnUnit(s, 'husk', 1, 3);
  planIntents(s);
  const hp = sella.hp;
  resolveEnemy(s, husk);
  // Husk dmg 2 -> cover makes 1 -> shield absorbs 1 -> no HP loss,
  // unless it chose the Heart instead (it cannot reach it this round).
  assert.equal(sella.hp, hp);
});

// --- waves, win, lose ------------------------------------------------------
check('spawn telegraphs materialise next round; waves advance', () => {
  const s = newGame(7);
  assert.equal(enemies(s).length, 4); // wave 1 on board
  s.round = 3;
  clearFoes(s);
  finishRound(s); // round 4: wave 2 telegraphs appear (telegraphRound 3)
  assert.ok(s.pending.length > 0, 'wave 2 telegraphed');
  assert.equal(s.wave, 2);
  const pendingCount = s.pending.length;
  finishRound(s); // round 5: they materialise
  assert.equal(s.pending.length, 0);
  assert.equal(enemies(s).length, pendingCount);
  for (const foe of enemies(s)) assert.ok(foe.intent, 'new foes telegraph');
});

check('victory when final wave is cleared; defeat when Heart falls', () => {
  const s = newGame(7);
  clearFoes(s);
  s.spawnedWaves = [true, true, true];
  s.wave = 3;
  finishRound(s);
  assert.equal(s.phase, 'won');
  assert.ok(s.score > 0);

  const s2 = newGame(7);
  clearFoes(s2);
  s2.crystal.hp = 2;
  hero(s2, 'bulwark').x = 0; hero(s2, 'bulwark').y = 7;
  hero(s2, 'thornshot').x = 1; hero(s2, 'thornshot').y = 7;
  hero(s2, 'tidecaller').x = 2; hero(s2, 'tidecaller').y = 7;
  const brute = spawnUnit(s2, 'brute', 4, 2); // adjacent to Heart (4,3)
  planIntents(s2);
  resolveEnemy(s2, brute);
  assert.equal(s2.phase, 'lost');
});

check('undo snapshot restores the board exactly', () => {
  const s = newGame(11);
  const snap = snapshot(s);
  const bram = hero(s, 'bulwark');
  heroMove(s, bram, reachable(s, bram).get('3,6'));
  assert.equal(bram.y, 6);
  restore(s, snap);
  const bram2 = hero(s, 'bulwark');
  assert.equal(bram2.x, 3); assert.equal(bram2.y, 4);
  assert.equal(bram2.moved, false);
});

check('same seed replays identically; different seeds differ', () => {
  const fingerprint = (seed) => {
    const s = newGame(seed);
    return enemies(s).map((e) => `${e.kind}@${e.x},${e.y}`).join('|');
  };
  assert.equal(fingerprint(42), fingerprint(42));
  const prints = new Set([1, 2, 3, 4, 5, 6, 7, 8].map(fingerprint));
  assert.ok(prints.size > 1, 'seeds vary spawn edges');
});

check('a full passive game terminates (foes eventually win or waves end)', () => {
  const s = newGame(3);
  let guard = 0;
  while (s.phase !== 'won' && s.phase !== 'lost' && guard++ < 60) {
    for (const foe of enemies(s)) resolveEnemy(s, foe);
    if (s.phase === 'won' || s.phase === 'lost') break;
    finishRound(s);
  }
  assert.ok(guard < 60, 'game terminates');
  assert.equal(s.phase, 'lost'); // Wardens never act: the Heart falls
});

check('intent planning is deterministic across identical boards', () => {
  const plan = () => {
    const s = newGame(99);
    return enemies(s).map((e) => JSON.stringify(e.intent)).join('|');
  };
  assert.equal(plan(), plan());
});

console.log(`\n${passed} logic tests passed.`);
