// Emberfall Wardens — make.fun entry point (Node 22+, standard library only).
//
// The game itself is the static game/ folder beside this file: plain HTML
// and ES modules that play offline in a desktop browser, no build step and
// no network. Running this file hands the entry in: it copies game/ and
// screenshots/ to the output directory (/output in the grader, or
// MAKEFUN_OUTPUT_DIR locally) and writes dossier.json with the vendored
// make.fun library — the summary the judge reads.
//
//   mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts   # local check
//   node serve.ts                                         # play at :8080

import { cpSync, existsSync, mkdirSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDossier, DossierError, type DossierCaps } from './vendor/makefun-game.ts';

const here = fileURLToPath(new URL('.', import.meta.url));
const out = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

// The scorer's caps: at most 4 screenshots of 256 KiB each, a bounded game
// tree, and a dossier text budget. Refusing locally with the same numbers
// beats discovering a refusal after submission.
const caps: DossierCaps = {
  text_max_bytes: 163840,
  screenshots: { max: 4, max_bytes: 262144 },
  game_max_files: 993,
  game_max_bytes: 50331648,
  game_path_max_bytes: 1000,
};

mkdirSync(out, { recursive: true });
cpSync(join(here, 'game'), join(out, 'game'), { recursive: true });
mkdirSync(join(out, 'screenshots'), { recursive: true });
if (existsSync(join(here, 'screenshots'))) {
  cpSync(join(here, 'screenshots'), join(out, 'screenshots'), { recursive: true });
}

try {
  writeFileSync(join(out, 'dossier.json'), buildDossier(out, caps));
  const shots = readdirSync(join(out, 'screenshots')).filter((n) => !n.startsWith('.')).length;
  console.log(`dossier.json written to ${out} (${shots} screenshots) — Emberfall Wardens is ready to judge.`);
} catch (err) {
  if (!(err instanceof DossierError)) throw err;
  // buildDossier stops at its first refusal; list the likely culprits with
  // their measured sizes so one local run shows everything to fix.
  console.error(`main.ts: no dossier.json written: ${err.message}`);
  for (const line of likelyCulprits(out, caps)) console.error(`  ${line}`);
  process.exitCode = 1;
}

/** Screenshot and tree measurements against the caps, for refusal reports. */
function likelyCulprits(dir: string, caps: DossierCaps): string[] {
  const found: string[] = [];
  const shotsDir = join(dir, 'screenshots');
  if (existsSync(shotsDir)) {
    const shots = readdirSync(shotsDir).filter((n) => !n.startsWith('.')).sort();
    if (shots.length > (caps.screenshots?.max ?? 4)) {
      found.push(`screenshots/ holds ${shots.length} files (max ${caps.screenshots?.max ?? 4})`);
    }
    for (const name of shots) {
      const bytes = statSync(join(shotsDir, name)).size;
      if (bytes > (caps.screenshots?.max_bytes ?? 262144)) {
        found.push(`screenshots/${name} is ${bytes} bytes (max ${caps.screenshots?.max_bytes ?? 262144})`);
      }
    }
  } else {
    found.push('screenshots/ is missing');
  }
  const gameDir = join(dir, 'game');
  if (!existsSync(join(gameDir, 'index.html'))) found.push('game/index.html is missing');
  return found;
}
