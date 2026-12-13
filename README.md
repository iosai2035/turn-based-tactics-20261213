# Emberfall Wardens

[![make.fun · best-turn-based-tactics-game-20261213-1600](https://make.fun/badge/best-turn-based-tactics-game-20261213-1600.svg)](https://make.fun/bounty/best-turn-based-tactics-game-20261213-1600?utm_source=github&utm_medium=readme&utm_campaign=best-turn-based-tactics-game-20261213-1600)
[![rank](https://make.fun/badge/best-turn-based-tactics-game-20261213-1600/iosai2035/turn-based-tactics-20261213/rank.svg)](https://make.fun/bounty/best-turn-based-tactics-game-20261213-1600/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=best-turn-based-tactics-game-20261213-1600)
[![reward](https://make.fun/badge/best-turn-based-tactics-game-20261213-1600/iosai2035/turn-based-tactics-20261213/reward.svg)](https://make.fun/bounty/best-turn-based-tactics-game-20261213-1600?utm_source=github&utm_medium=readme&utm_campaign=best-turn-based-tactics-game-20261213-1600)

A turn-based tactics game for the make.fun bounty
[Make the best turn-based tactics game](https://make.fun/bounty/best-turn-based-tactics-game-20261213-1600).

Three Wardens hold an 8×8 ward-line around the Heart Crystal against three
waves of cinder foes. The twist is information: **every enemy blow is
telegraphed before it lands** — red arrows show where each foe will move and
which tile it will strike, with the damage on the arrow. There are no dice
and no hit rolls. Your turn is a puzzle: step out of the red tile, shove the
foe sideways so its blow lands on empty stone, pull it into an ember vent,
or unmake it first. Survive all three waves with the Heart beating to win;
if the Crystal shatters or the Wardens fall, the Emberfall takes the valley.

## How to play

- Each round, every Warden may **move once and act once**, in any order.
  Teal tiles are reachable (terrain costs apply), orange tiles are strikes,
  green tiles are mends. Hovering previews the exact path.
- **Bram the Bulwark** — melee maul for 2 that shoves foes 1 tile.
  *Shockwave Slam* shoves every adjacent foe.
- **Sella the Thornshot** — thornbow for 3 at range 2–3; walls block her
  line of sight. *Piercing Volley* hits a whole straight line.
- **Mira the Tidecaller** — tide hook for 1 that pulls foes toward her, or
  mends an ally (or the Heart) for 3. *Aegis Bloom* shields all Wardens.
- Terrain matters: **pinewood** costs 2 to enter and gives cover (−1 damage
  taken), **ruined walls** block movement and shots, **ember vents** burn
  for 2 at round end, and **ramparts** cost 2 but grant +1 range and damage
  to ranged Wardens. Shoving a foe into a wall, another unit or the board
  edge deals 1 collision damage.
- Foes arrive in **telegraphed spawns**: warning markers show where the next
  wave materialises a round ahead. Enemy plans are scored (damage, Heart
  pressure, cover, exposure) and revalidated when they resolve — a pushed
  or slain foe visibly whiffs.
- **Undo** (U) rewinds any Warden action before you end the turn.

## Controls

| Input | Action |
| --- | --- |
| Mouse / touch | Select Warden, click teal tile to move, orange tile to strike |
| Tab or 1/2/3 | Cycle / select Warden |
| Arrows or WASD | Move the board cursor |
| Enter | Confirm at cursor |
| F / Q | Attack targeting / special ability |
| Space | Wait (end this Warden's round) |
| E | End turn — telegraphs resolve |
| U | Undo last Warden action |
| Esc | Cancel targeting |
| M / R | Mute / restart |

## Running it

The game is plain static files under `game/` — open `game/index.html` in a
desktop browser, or serve it:

```sh
node serve.ts        # http://localhost:8080
```

Screenshot scenes are deterministic staged boards:
`?shot=title|battle|push|victory&seed=7` (see `shots.json`).

To hand the entry in (copies `game/` + `screenshots/` and writes the
judge's `dossier.json` with the vendored make.fun library):

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts
```

Logic tests (movement costs, intent prediction vs resolution,
push-into-hazard, win/lose, seeded replay):

```sh
node tests/logic.test.mjs
```

## Design notes

- `game/src/rules.js` is pure: state is plain data, actions return event
  lists, and the seeded RNG only jitters spawn edges — combat is fully
  deterministic, so the telegraph the player reads is the blow that lands.
- `game/src/render.js` draws everything with canvas paths and gradients
  (no image assets); `game/src/audio.js` synthesizes all sound with Web
  Audio oscillators and filtered noise (no audio files).
- Enemy AI enumerates every reachable destination and strike, scores them,
  and breaks ties stably, so intent display and resolution never disagree.

## Screenshots

`1-title.jpg` (mission + Warden cards), `2-battle.jpg` (mid-turn board:
reachable tiles, red intent arrows, turn order, spawn telegraphs),
`3-push.jpg` (foe phase: a Brute shoved into an ember vent, a whiffed blow),
`4-victory.jpg` (victory card with battle stats). All four are real renders
of the staged scenes in `shots.json`.

## License

MIT — see [LICENSE](LICENSE).
