// Emberfall Wardens — canvas renderer. Everything is drawn with paths and
// gradients (no image assets): beveled stone tiles, pinewood, ember vents,
// cloaked Wardens, cinder foes and the Heart Crystal. The renderer only
// reads state plus a `view` bag (selection, highlights, animation clocks,
// floating effects) and registers clickable button rectangles for input.

import { W, H, T, KINDS, TERRAIN_INFO, tileAt, unitAt, heroes, enemies } from './rules.js';

export const VIEW = { w: 1280, h: 800, boardX: 308, boardY: 104, tile: 78 };
const { boardX: BX, boardY: BY, tile: TS } = VIEW;

export const tileCenter = (x, y) => ({ x: BX + x * TS + TS / 2, y: BY + y * TS + TS / 2 });
export function pixelToTile(px, py) {
  const x = Math.floor((px - BX) / TS), y = Math.floor((py - BY) / TS);
  return x >= 0 && y >= 0 && x < W && y < H ? { x, y } : null;
}

const PALETTES = {
  bulwark: { cloak: '#b45309', cloakDark: '#78350f', trim: '#fbbf24', skin: '#f2c79b', accent: '#f59e0b' },
  thornshot: { cloak: '#166534', cloakDark: '#052e16', trim: '#a3e635', skin: '#e8b48c', accent: '#84cc16' },
  tidecaller: { cloak: '#155e75', cloakDark: '#082f49', trim: '#67e8f9', skin: '#f2c79b', accent: '#22d3ee' },
  husk: { body: '#4c1d95', dark: '#2e1065', glow: '#c084fc' },
  imp: { body: '#c2410c', dark: '#7c2d12', glow: '#fdba74' },
  spitter: { body: '#3f6212', dark: '#1a2e05', glow: '#bef264' },
  brute: { body: '#7f1d1d', dark: '#450a0a', glow: '#fb923c' },
};

function rr(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
}
function text(ctx, str, x, y, { size = 14, color = '#e7e5e4', weight = 600, align = 'left', font = 'Georgia, serif' } = {}) {
  ctx.fillStyle = color;
  ctx.font = `${weight} ${size}px ${font}`;
  ctx.textAlign = align;
  ctx.textBaseline = 'middle';
  ctx.fillText(str, x, y);
}
function wrap(ctx, str, x, y, maxW, lineH, opts = {}) {
  // With align:'center', x is the centre the lines hang from; otherwise x is
  // the left edge. Call sites pass the matching anchor.
  const words = str.split(' ');
  let line = '', yy = y;
  for (const word of words) {
    const test = line ? line + ' ' + word : word;
    ctx.font = `${opts.weight || 400} ${opts.size || 13}px ${opts.font || 'system-ui, sans-serif'}`;
    if (ctx.measureText(test).width > maxW && line) {
      text(ctx, line, x, yy, opts);
      line = word; yy += lineH;
    } else line = test;
  }
  if (line) text(ctx, line, x, yy, opts);
  return yy + lineH;
}
const seeded = (n) => {
  let a = (n * 2654435761) >>> 0;
  return () => { a = (a * 1664525 + 1013904223) >>> 0; return a / 4294967296; };
};

// ---- backdrop -----------------------------------------------------------

function drawBackdrop(ctx, time) {
  const g = ctx.createLinearGradient(0, 0, 0, VIEW.h);
  g.addColorStop(0, '#17122b');
  g.addColorStop(0.55, '#1f1638');
  g.addColorStop(1, '#2b1530');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, VIEW.w, VIEW.h);
  // Distant ember-lit ridge silhouettes.
  for (const [base, color, amp, seed] of [[150, '#241a45', 46, 7], [196, '#1c1338', 34, 13]]) {
    const rnd = seeded(seed);
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(0, VIEW.h);
    for (let x = 0; x <= VIEW.w; x += 64) ctx.lineTo(x, base + rnd() * amp);
    ctx.lineTo(VIEW.w, VIEW.h);
    ctx.closePath();
    ctx.fill();
  }
  // Drifting embers.
  for (let i = 0; i < 42; i++) {
    const rnd = seeded(i * 31 + 5);
    const speed = 9 + rnd() * 16;
    const x = (rnd() * VIEW.w + Math.sin(time * 0.4 + i) * 14 + VIEW.w) % VIEW.w;
    const y = VIEW.h - ((rnd() * VIEW.h + time * speed) % (VIEW.h + 30));
    const r = 1 + rnd() * 2.2;
    ctx.fillStyle = `rgba(251, ${146 + Math.floor(rnd() * 60)}, 60, ${0.25 + rnd() * 0.5})`;
    ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
  }
  const v = ctx.createRadialGradient(640, 400, 320, 640, 400, 900);
  v.addColorStop(0, 'rgba(0,0,0,0)');
  v.addColorStop(1, 'rgba(5,2,12,0.55)');
  ctx.fillStyle = v;
  ctx.fillRect(0, 0, VIEW.w, VIEW.h);
}

// ---- board tiles --------------------------------------------------------

function drawTile(ctx, state, x, y, time) {
  const px = BX + x * TS, py = BY + y * TS;
  const t = tileAt(state, x, y);
  const checker = (x + y) % 2 === 0;
  const rnd = seeded(x * 97 + y * 131 + 3);
  let top, bottom;
  if (t === T.FOREST) { top = checker ? '#1d4630' : '#1a3f2b'; bottom = '#122b1e'; }
  else if (t === T.EMBER) { top = '#3a1c14'; bottom = '#241009'; }
  else if (t === T.HIGH) { top = checker ? '#5b5170' : '#524866'; bottom = '#3a3350'; }
  else if (t === T.WALL) { top = '#3d3654'; bottom = '#2a2440'; }
  else { top = checker ? '#45405e' : '#3f3a57'; bottom = '#2e2a44'; }
  const g = ctx.createLinearGradient(px, py, px, py + TS);
  g.addColorStop(0, top); g.addColorStop(1, bottom);
  ctx.fillStyle = g;
  ctx.fillRect(px, py, TS, TS);
  // Stone speckle + bevel.
  ctx.fillStyle = 'rgba(255,255,255,0.05)';
  for (let i = 0; i < 5; i++) ctx.fillRect(px + rnd() * (TS - 6), py + rnd() * (TS - 4), 4, 2);
  ctx.strokeStyle = 'rgba(10,6,24,0.55)';
  ctx.lineWidth = 1;
  ctx.strokeRect(px + 0.5, py + 0.5, TS - 1, TS - 1);
  ctx.strokeStyle = 'rgba(255,255,255,0.07)';
  ctx.beginPath(); ctx.moveTo(px + 1, py + TS - 1); ctx.lineTo(px + 1, py + 1); ctx.lineTo(px + TS - 1, py + 1); ctx.stroke();

  if (t === T.FOREST) {
    drawPine(ctx, px + 24, py + 58, 0.95);
    drawPine(ctx, px + 54, py + 64, 1.15);
    drawPine(ctx, px + 40, py + 40, 0.7);
  } else if (t === T.WALL) {
    // Ruined block: stacked stones with a broken top.
    const bx = px + 7, by = py + 16, bw = TS - 14, bh = TS - 24;
    const wg = ctx.createLinearGradient(bx, by, bx, by + bh);
    wg.addColorStop(0, '#6b6288'); wg.addColorStop(1, '#453d63');
    ctx.fillStyle = wg;
    ctx.beginPath();
    ctx.moveTo(bx, by + bh);
    ctx.lineTo(bx, by + 10); ctx.lineTo(bx + bw * 0.35, by);
    ctx.lineTo(bx + bw * 0.62, by + 7); ctx.lineTo(bx + bw, by + 3);
    ctx.lineTo(bx + bw, by + bh);
    ctx.closePath(); ctx.fill();
    ctx.strokeStyle = 'rgba(15,10,32,0.6)'; ctx.lineWidth = 1.5; ctx.stroke();
    ctx.strokeStyle = 'rgba(15,10,32,0.45)';
    for (const fy of [0.36, 0.66]) {
      ctx.beginPath(); ctx.moveTo(bx + 3, by + bh * fy); ctx.lineTo(bx + bw - 3, by + bh * fy); ctx.stroke();
    }
    ctx.beginPath(); ctx.moveTo(bx + bw * 0.5, by + 8); ctx.lineTo(bx + bw * 0.44, by + bh * 0.66); ctx.stroke();
    ctx.fillStyle = 'rgba(163,230,53,0.35)';
    ctx.beginPath(); ctx.ellipse(bx + bw * 0.3, by + 6, 9, 3.5, 0.2, 0, Math.PI * 2); ctx.fill();
  } else if (t === T.EMBER) {
    const pulse = 0.72 + Math.sin(time * 2.6 + x * 1.7 + y) * 0.28;
    const eg = ctx.createRadialGradient(px + TS / 2, py + TS / 2, 4, px + TS / 2, py + TS / 2, TS * 0.62);
    eg.addColorStop(0, `rgba(255,${Math.floor(170 * pulse)},60,${0.85 * pulse})`);
    eg.addColorStop(0.5, `rgba(220,70,20,${0.5 * pulse})`);
    eg.addColorStop(1, 'rgba(120,30,10,0)');
    ctx.fillStyle = eg;
    ctx.fillRect(px, py, TS, TS);
    ctx.strokeStyle = `rgba(255,190,80,${0.8 * pulse})`;
    ctx.lineWidth = 2;
    const r2 = seeded(x * 17 + y * 41);
    for (let i = 0; i < 3; i++) {
      ctx.beginPath();
      let cx = px + 12 + r2() * 20, cy = py + 14 + r2() * 44;
      ctx.moveTo(cx, cy);
      for (let s = 0; s < 3; s++) { cx += 10 + r2() * 14; cy += (r2() - 0.5) * 18; ctx.lineTo(cx, cy); }
      ctx.stroke();
    }
    text(ctx, '2', px + TS - 11, py + 12, { size: 13, color: '#fed7aa', weight: 800, align: 'center', font: 'system-ui, sans-serif' });
  } else if (t === T.HIGH) {
    // Raised rampart slab with steps and a gold trim.
    ctx.fillStyle = 'rgba(0,0,0,0.3)';
    ctx.fillRect(px + 5, py + 12, TS - 10, TS - 14);
    const hg = ctx.createLinearGradient(px, py + 6, px, py + TS - 8);
    hg.addColorStop(0, '#7a6f99'); hg.addColorStop(1, '#574e78');
    ctx.fillStyle = hg;
    rr(ctx, px + 5, py + 6, TS - 10, TS - 14, 5); ctx.fill();
    ctx.strokeStyle = 'rgba(251,191,36,0.65)'; ctx.lineWidth = 2;
    rr(ctx, px + 5, py + 6, TS - 10, TS - 14, 5); ctx.stroke();
    ctx.strokeStyle = 'rgba(20,14,40,0.5)'; ctx.lineWidth = 1.5;
    for (let i = 1; i <= 2; i++) {
      ctx.beginPath();
      ctx.moveTo(px + 12, py + TS - 8 - i * 7);
      ctx.lineTo(px + TS - 12, py + TS - 8 - i * 7);
      ctx.stroke();
    }
    text(ctx, '+1 RNG', px + TS / 2, py + 15, { size: 9.5, color: '#fde68a', weight: 800, align: 'center', font: 'system-ui, sans-serif' });
  }
}

function drawPine(ctx, cx, baseY, s) {
  ctx.fillStyle = 'rgba(0,0,0,0.35)';
  ctx.beginPath(); ctx.ellipse(cx, baseY + 2, 13 * s, 4 * s, 0, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#4a2f1d';
  ctx.fillRect(cx - 2.5 * s, baseY - 8 * s, 5 * s, 9 * s);
  const layers = [[17, 0], [13.5, 13], [9.5, 25]];
  layers.forEach(([halfW, lift], i) => {
    const g = ctx.createLinearGradient(cx - halfW * s, baseY, cx + halfW * s, baseY);
    g.addColorStop(0, i === 2 ? '#2f7a4a' : '#256b3f');
    g.addColorStop(1, '#14402a');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.moveTo(cx - halfW * s, baseY - lift * s);
    ctx.lineTo(cx, baseY - (lift + 24) * s);
    ctx.lineTo(cx + halfW * s, baseY - lift * s);
    ctx.closePath(); ctx.fill();
  });
  ctx.fillStyle = 'rgba(190,242,100,0.5)';
  ctx.beginPath(); ctx.arc(cx, baseY - 47 * s, 2 * s, 0, Math.PI * 2); ctx.fill();
}

// ---- crystal & figures --------------------------------------------------

function drawCrystal(ctx, state, time) {
  const c = state.crystal;
  const { x: cx, y: cy } = tileCenter(c.x, c.y);
  const frac = c.hp / c.maxHp;
  const glow = ctx.createRadialGradient(cx, cy, 4, cx, cy, 74);
  glow.addColorStop(0, `rgba(251,146,60,${0.5 + Math.sin(time * 2.2) * 0.12})`);
  glow.addColorStop(1, 'rgba(251,146,60,0)');
  ctx.fillStyle = glow;
  ctx.fillRect(cx - 80, cy - 80, 160, 160);
  // Stone plinth.
  ctx.fillStyle = '#37304f';
  ctx.beginPath(); ctx.ellipse(cx, cy + 27, 30, 10, 0, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#4a4268';
  ctx.beginPath(); ctx.ellipse(cx, cy + 23, 26, 9, 0, 0, Math.PI * 2); ctx.fill();
  // Faceted gem, bobbing gently; cracks multiply as HP falls.
  const bob = Math.sin(time * 1.8) * 2.5;
  const top = cy - 34 + bob, mid = cy - 6 + bob, bot = cy + 24 + bob;
  const facets = [
    { pts: [[cx, top], [cx - 17, mid], [cx, bot]], color: frac > 0.35 ? '#f97316' : '#9a3412' },
    { pts: [[cx, top], [cx + 17, mid], [cx, bot]], color: frac > 0.35 ? '#fb923c' : '#c2410c' },
    { pts: [[cx, top], [cx - 8, mid], [cx, bot]], color: '#fdba74' },
    { pts: [[cx, top], [cx + 8, mid], [cx, bot]], color: '#ffedd5' },
  ];
  for (const f of facets) {
    ctx.fillStyle = f.color;
    ctx.beginPath();
    ctx.moveTo(f.pts[0][0], f.pts[0][1]);
    ctx.lineTo(f.pts[1][0], f.pts[1][1]);
    ctx.lineTo(f.pts[2][0], f.pts[2][1]);
    ctx.closePath(); ctx.fill();
  }
  ctx.strokeStyle = 'rgba(255,237,213,0.85)'; ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.moveTo(cx, top); ctx.lineTo(cx - 17, mid); ctx.lineTo(cx, bot);
  ctx.lineTo(cx + 17, mid); ctx.closePath(); ctx.stroke();
  if (frac < 0.75) {
    ctx.strokeStyle = 'rgba(40,16,4,0.8)'; ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(cx - 3, top + 14); ctx.lineTo(cx + 3, mid); ctx.lineTo(cx - 4, bot - 12);
    if (frac < 0.45) { ctx.moveTo(cx + 8, top + 18); ctx.lineTo(cx + 2, mid + 4); ctx.lineTo(cx + 9, bot - 8); }
    ctx.stroke();
  }
  // Orbiting sparks.
  for (let i = 0; i < 5; i++) {
    const a = time * 1.4 + (i * Math.PI * 2) / 5;
    ctx.fillStyle = 'rgba(253,186,116,0.9)';
    ctx.beginPath();
    ctx.arc(cx + Math.cos(a) * 26, cy - 4 + Math.sin(a) * 15 + bob, 2.1, 0, Math.PI * 2);
    ctx.fill();
  }
  hpBar(ctx, cx, cy - 46, 56, frac, '#fb923c');
  text(ctx, `${c.hp}`, cx, cy - 46, { size: 11, color: '#fff7ed', weight: 800, align: 'center', font: 'system-ui, sans-serif' });
  if (c.shield > 0) shieldPips(ctx, cx, cy - 57, c.shield);
}

function hpBar(ctx, cx, cy, w, frac, color) {
  ctx.fillStyle = 'rgba(8,5,18,0.78)';
  rr(ctx, cx - w / 2 - 1.5, cy - 5.5, w + 3, 11, 5); ctx.fill();
  ctx.fillStyle = frac > 0.35 ? color : '#ef4444';
  if (frac > 0) { rr(ctx, cx - w / 2, cy - 4, Math.max(4, w * frac), 8, 4); ctx.fill(); }
}
function shieldPips(ctx, cx, cy, n) {
  for (let i = 0; i < n; i++) {
    const x = cx + (i - (n - 1) / 2) * 13;
    ctx.fillStyle = '#38bdf8';
    ctx.beginPath();
    ctx.moveTo(x, cy - 5); ctx.lineTo(x + 5, cy - 2); ctx.lineTo(x + 4, cy + 4);
    ctx.lineTo(x, cy + 7); ctx.lineTo(x - 4, cy + 4); ctx.lineTo(x - 5, cy - 2);
    ctx.closePath(); ctx.fill();
    ctx.strokeStyle = '#e0f2fe'; ctx.lineWidth = 1; ctx.stroke();
  }
}

/** Draw one figure centred at (cx, groundY). s scales the ~64px-tall sprite. */
export function drawFigure(ctx, kind, cx, groundY, s = 1, facing = 1, time = 0) {
  const p = PALETTES[kind];
  ctx.save();
  ctx.translate(cx, groundY);
  ctx.scale(s * facing, s);
  ctx.fillStyle = 'rgba(0,0,0,0.4)';
  ctx.beginPath(); ctx.ellipse(0, 2, 20, 6, 0, 0, Math.PI * 2); ctx.fill();
  const breathe = Math.sin(time * 2.4 + cx * 0.05) * 1.1;

  if (KINDS[kind].side === 'hero') {
    // Cloak body.
    const g = ctx.createLinearGradient(-16, -52, 16, 0);
    g.addColorStop(0, p.cloak); g.addColorStop(1, p.cloakDark);
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.moveTo(-15, 0);
    ctx.quadraticCurveTo(-17, -30, -9, -44 + breathe);
    ctx.quadraticCurveTo(0, -50 + breathe, 9, -44 + breathe);
    ctx.quadraticCurveTo(17, -30, 15, 0);
    ctx.quadraticCurveTo(7, -4, 0, 0);
    ctx.quadraticCurveTo(-7, -4, -15, 0);
    ctx.closePath(); ctx.fill();
    // Trim sash + belt.
    ctx.strokeStyle = p.trim; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(-11, -30 + breathe); ctx.lineTo(11, -18); ctx.stroke();
    ctx.fillStyle = p.trim;
    ctx.beginPath(); ctx.arc(0, -24 + breathe * 0.5, 3.4, 0, Math.PI * 2); ctx.fill();
    // Hood + face.
    ctx.fillStyle = p.cloakDark;
    ctx.beginPath(); ctx.arc(0, -50 + breathe, 11.5, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = p.skin;
    ctx.beginPath(); ctx.arc(1.5, -49 + breathe, 7.6, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = p.cloak;
    ctx.beginPath(); ctx.arc(0, -54 + breathe, 10.5, Math.PI * 0.95, Math.PI * 2.05); ctx.fill();
    ctx.fillStyle = '#1c1410';
    ctx.beginPath(); ctx.arc(4.5, -49 + breathe, 1.5, 0, Math.PI * 2); ctx.fill();
    // Plume.
    ctx.strokeStyle = p.trim; ctx.lineWidth = 3; ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(-2, -60 + breathe);
    ctx.quadraticCurveTo(-10, -66 + breathe, -15, -58 + breathe);
    ctx.stroke();
    if (kind === 'bulwark') {
      // Tower shield + ember maul.
      const sg = ctx.createLinearGradient(10, -44, 26, -6);
      sg.addColorStop(0, '#a8a29e'); sg.addColorStop(0.5, '#78716c'); sg.addColorStop(1, '#57534e');
      ctx.fillStyle = sg;
      rr(ctx, 9, -45 + breathe, 17, 40, 6); ctx.fill();
      ctx.strokeStyle = p.trim; ctx.lineWidth = 2.4;
      rr(ctx, 9, -45 + breathe, 17, 40, 6); ctx.stroke();
      ctx.fillStyle = p.accent;
      ctx.beginPath(); ctx.arc(17.5, -25 + breathe, 5, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = '#5b3a1e'; ctx.lineWidth = 4;
      ctx.beginPath(); ctx.moveTo(-13, -26); ctx.lineTo(-21, -48 + breathe); ctx.stroke();
      ctx.fillStyle = '#78716c';
      rr(ctx, -30, -60 + breathe, 18, 13, 3); ctx.fill();
      ctx.fillStyle = '#fb923c';
      ctx.beginPath(); ctx.arc(-21, -53.5 + breathe, 3.6, 0, Math.PI * 2); ctx.fill();
    } else if (kind === 'thornshot') {
      // Recurve bow + quiver.
      ctx.strokeStyle = '#7c4a21'; ctx.lineWidth = 3.4;
      ctx.beginPath();
      ctx.moveTo(17, -58 + breathe);
      ctx.quadraticCurveTo(29, -36 + breathe, 17, -14);
      ctx.stroke();
      ctx.strokeStyle = 'rgba(240,253,244,0.85)'; ctx.lineWidth = 1.2;
      ctx.beginPath(); ctx.moveTo(17, -58 + breathe); ctx.lineTo(17, -14); ctx.stroke();
      ctx.strokeStyle = '#d6d3d1'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(4, -36 + breathe); ctx.lineTo(24, -36 + breathe); ctx.stroke();
      ctx.fillStyle = p.trim;
      ctx.beginPath();
      ctx.moveTo(24, -36 + breathe); ctx.lineTo(18, -39.5 + breathe); ctx.lineTo(18, -32.5 + breathe);
      ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#5b3a1e';
      rr(ctx, -19, -44 + breathe, 7, 22, 3); ctx.fill();
      ctx.strokeStyle = p.trim; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(-16, -44 + breathe); ctx.lineTo(-18, -54 + breathe); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(-13, -44 + breathe); ctx.lineTo(-12, -55 + breathe); ctx.stroke();
    } else {
      // Tide staff with glowing orb + hook.
      ctx.strokeStyle = '#6d4c2f'; ctx.lineWidth = 3.6;
      ctx.beginPath(); ctx.moveTo(16, -2); ctx.lineTo(20, -56 + breathe); ctx.stroke();
      const og = ctx.createRadialGradient(20, -62 + breathe, 1, 20, -62 + breathe, 11);
      og.addColorStop(0, '#ecfeff'); og.addColorStop(0.45, '#22d3ee'); og.addColorStop(1, 'rgba(34,211,238,0)');
      ctx.fillStyle = og;
      ctx.beginPath(); ctx.arc(20, -62 + breathe, 11, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = p.trim; ctx.lineWidth = 2.4;
      ctx.beginPath(); ctx.arc(13, -52 + breathe, 6, Math.PI * 0.4, Math.PI * 1.7); ctx.stroke();
      ctx.strokeStyle = 'rgba(103,232,249,0.7)'; ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(-14, -10);
      ctx.quadraticCurveTo(-7, -16, 0, -10);
      ctx.quadraticCurveTo(7, -4, 14, -10);
      ctx.stroke();
    }
  } else if (kind === 'brute') {
    const g = ctx.createLinearGradient(-24, -66, 24, 0);
    g.addColorStop(0, p.body); g.addColorStop(1, p.dark);
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.moveTo(-23, 0);
    ctx.quadraticCurveTo(-27, -38, -15, -54 + breathe);
    ctx.quadraticCurveTo(0, -64 + breathe, 15, -54 + breathe);
    ctx.quadraticCurveTo(27, -38, 23, 0);
    ctx.closePath(); ctx.fill();
    // Magma cracks.
    ctx.strokeStyle = p.glow; ctx.lineWidth = 2.2;
    const cracks = [[-12, -44, -5, -30, -10, -16], [8, -48, 13, -34, 6, -20], [-2, -26, 3, -14, -3, -5]];
    for (const [x1, y1, x2, y2, x3, y3] of cracks) {
      ctx.beginPath(); ctx.moveTo(x1, y1 + breathe); ctx.lineTo(x2, y2); ctx.lineTo(x3, y3); ctx.stroke();
    }
    // Horned head + glowing eyes + fists.
    ctx.fillStyle = p.dark;
    ctx.beginPath(); ctx.arc(2, -60 + breathe, 12, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#d6d3d1'; ctx.lineWidth = 4; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(-8, -68 + breathe); ctx.quadraticCurveTo(-18, -74 + breathe, -20, -62 + breathe); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(12, -68 + breathe); ctx.quadraticCurveTo(22, -74 + breathe, 24, -62 + breathe); ctx.stroke();
    ctx.fillStyle = '#fde68a';
    ctx.beginPath(); ctx.arc(6, -61 + breathe, 2.2, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.arc(12, -61 + breathe, 2.2, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = p.body;
    ctx.beginPath(); ctx.arc(26, -18, 10, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.arc(-26, -14, 9, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = p.glow; ctx.lineWidth = 1.8;
    ctx.beginPath(); ctx.moveTo(20, -24); ctx.lineTo(30, -16); ctx.stroke();
  } else if (kind === 'spitter') {
    const g = ctx.createLinearGradient(-14, -48, 14, 0);
    g.addColorStop(0, p.body); g.addColorStop(1, p.dark);
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.ellipse(0, -22 + breathe * 0.5, 16, 23, 0, 0, Math.PI * 2);
    ctx.fill();
    // Swollen ash sac + snout.
    ctx.fillStyle = '#65a30d';
    ctx.beginPath(); ctx.ellipse(-3, -34 + breathe, 12, 11, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = p.glow;
    for (const [dx, dy, r] of [[-7, -38, 3], [1, -31, 2.4], [-2, -42, 2]]) {
      ctx.beginPath(); ctx.arc(dx, dy + breathe, r, 0, Math.PI * 2); ctx.fill();
    }
    ctx.fillStyle = p.dark;
    ctx.beginPath(); ctx.ellipse(13, -40 + breathe, 8, 5.5, 0.3, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#ecfccb';
    ctx.beginPath(); ctx.arc(17, -41 + breathe, 2.6, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#fde68a';
    ctx.beginPath(); ctx.arc(4, -47 + breathe, 2.2, 0, Math.PI * 2); ctx.fill();
    // Spindly legs.
    ctx.strokeStyle = p.dark; ctx.lineWidth = 3.4; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(-8, -4); ctx.lineTo(-13, 2); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(8, -4); ctx.lineTo(14, 2); ctx.stroke();
  } else if (kind === 'imp') {
    const hop = Math.abs(Math.sin(time * 5 + cx * 0.1)) * 4;
    ctx.translate(0, -hop);
    const g = ctx.createLinearGradient(-11, -38, 11, 0);
    g.addColorStop(0, p.body); g.addColorStop(1, p.dark);
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.moveTo(-11, 0);
    ctx.quadraticCurveTo(-13, -24, -5, -33);
    ctx.quadraticCurveTo(3, -38, 9, -31);
    ctx.quadraticCurveTo(14, -18, 11, 0);
    ctx.closePath(); ctx.fill();
    ctx.strokeStyle = p.glow; ctx.lineWidth = 2.6; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(-4, -36); ctx.quadraticCurveTo(-9, -46, -4, -50); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(6, -36); ctx.quadraticCurveTo(12, -45, 8, -50); ctx.stroke();
    ctx.fillStyle = '#fff7ed';
    ctx.beginPath(); ctx.arc(4, -29, 2.4, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.arc(9.5, -29, 2.4, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#431407';
    ctx.beginPath(); ctx.arc(5, -29, 1.2, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.arc(10.5, -29, 1.2, 0, Math.PI * 2); ctx.fill();
    // Forked tail flame.
    ctx.strokeStyle = p.dark; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(-10, -6); ctx.quadraticCurveTo(-20, -10, -21, -20); ctx.stroke();
    ctx.fillStyle = p.glow;
    ctx.beginPath(); ctx.arc(-21, -23, 4, 0, Math.PI * 2); ctx.fill();
  } else {
    // Cinder husk: tattered shroud, horned mask, claw arms.
    const g = ctx.createLinearGradient(-15, -54, 15, 0);
    g.addColorStop(0, p.body); g.addColorStop(1, p.dark);
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.moveTo(-15, 0);
    ctx.lineTo(-12, -14); ctx.lineTo(-16, -8); ctx.lineTo(-14, -34);
    ctx.quadraticCurveTo(-8, -48 + breathe, 0, -50 + breathe);
    ctx.quadraticCurveTo(10, -48 + breathe, 13, -34);
    ctx.lineTo(16, -6); ctx.lineTo(11, -13); ctx.lineTo(13, 0);
    ctx.quadraticCurveTo(0, -5, -15, 0);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#e7e5e4';
    ctx.beginPath(); ctx.ellipse(2, -45 + breathe, 8, 10, 0, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#a8a29e'; ctx.lineWidth = 3.4; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(-4, -53 + breathe); ctx.quadraticCurveTo(-13, -60 + breathe, -14, -50 + breathe); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(8, -53 + breathe); ctx.quadraticCurveTo(17, -60 + breathe, 18, -50 + breathe); ctx.stroke();
    ctx.fillStyle = p.glow;
    ctx.beginPath(); ctx.arc(0, -46 + breathe, 2.2, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.arc(7, -46 + breathe, 2.2, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#292524'; ctx.lineWidth = 1.6;
    ctx.beginPath(); ctx.moveTo(0, -38 + breathe); ctx.lineTo(7, -38 + breathe); ctx.stroke();
    ctx.strokeStyle = p.dark; ctx.lineWidth = 4;
    ctx.beginPath(); ctx.moveTo(12, -30); ctx.quadraticCurveTo(22, -24, 24, -13); ctx.stroke();
    ctx.strokeStyle = '#e7e5e4'; ctx.lineWidth = 2;
    for (const a of [-0.5, 0, 0.5]) {
      ctx.beginPath();
      ctx.moveTo(24, -13);
      ctx.lineTo(24 + Math.sin(a) * 8 + 3, -13 + Math.cos(a) * 8);
      ctx.stroke();
    }
  }
  ctx.restore();
}

// ---- board overlays -----------------------------------------------------

function tileFill(ctx, x, y, color, inset = 2) {
  ctx.fillStyle = color;
  rr(ctx, BX + x * TS + inset, BY + y * TS + inset, TS - inset * 2, TS - inset * 2, 7);
  ctx.fill();
}
function tileStroke(ctx, x, y, color, width = 2.5, inset = 2) {
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  rr(ctx, BX + x * TS + inset, BY + y * TS + inset, TS - inset * 2, TS - inset * 2, 7);
  ctx.stroke();
}

function drawHighlights(ctx, view) {
  const { state, time } = view;
  // Spawn telegraphs: pulsing warning diamonds with the incoming silhouette.
  for (const p of state.pending) {
    const { x: cx, y: cy } = tileCenter(p.x, p.y);
    const pulse = 0.55 + Math.sin(time * 4) * 0.3;
    tileFill(ctx, p.x, p.y, `rgba(239,68,68,${0.16 + pulse * 0.14})`);
    tileStroke(ctx, p.x, p.y, `rgba(248,113,113,${pulse})`, 2.5);
    ctx.save();
    ctx.globalAlpha = 0.4;
    drawFigure(ctx, p.kind, cx, cy + 26, 0.82, p.x < 4 ? 1 : -1, time);
    ctx.restore();
    ctx.fillStyle = '#ef4444';
    ctx.beginPath();
    ctx.moveTo(cx, cy - 34); ctx.lineTo(cx + 11, cy - 20); ctx.lineTo(cx - 11, cy - 20);
    ctx.closePath(); ctx.fill();
    text(ctx, '!', cx, cy - 25.5, { size: 13, color: '#fff', weight: 900, align: 'center', font: 'system-ui, sans-serif' });
  }
  // Reachable tiles for the selected Warden.
  if (view.reach) {
    for (const node of view.reach.values()) {
      if (node.cost === 0) continue;
      tileFill(ctx, node.x, node.y, 'rgba(45,212,191,0.20)');
      tileStroke(ctx, node.x, node.y, 'rgba(94,234,212,0.55)', 1.6, 3);
      const { x: cx, y: cy } = tileCenter(node.x, node.y);
      ctx.fillStyle = 'rgba(204,251,241,0.8)';
      ctx.beginPath(); ctx.arc(cx, cy + 27, 2.6, 0, Math.PI * 2); ctx.fill();
    }
  }
  // Attack / special target tiles.
  if (view.targets) {
    for (const t of view.targets) {
      const heal = t.kind === 'heal';
      tileFill(ctx, t.x, t.y, heal ? 'rgba(74,222,128,0.25)' : 'rgba(249,115,22,0.30)');
      tileStroke(ctx, t.x, t.y, heal ? '#4ade80' : '#fb923c', 3);
      const { x: cx, y: cy } = tileCenter(t.x, t.y);
      text(ctx, heal ? '+' : '✕', cx, cy - 27, {
        size: 17, color: heal ? '#bbf7d0' : '#ffedd5', weight: 900, align: 'center', font: 'system-ui, sans-serif',
      });
    }
  }
  if (view.specialTiles) {
    for (const t of view.specialTiles) {
      tileFill(ctx, t.x, t.y, 'rgba(192,132,252,0.28)');
      tileStroke(ctx, t.x, t.y, '#c084fc', 3);
    }
  }
  // Path preview.
  if (view.pathPreview && view.pathPreview.length) {
    ctx.strokeStyle = 'rgba(240,253,250,0.95)';
    ctx.lineWidth = 4; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    ctx.setLineDash([1, 9]);
    ctx.beginPath();
    const start = view.pathFrom;
    let c = tileCenter(start.x, start.y);
    ctx.moveTo(c.x, c.y + 14);
    for (const step of view.pathPreview) {
      c = tileCenter(step.x, step.y);
      ctx.lineTo(c.x, c.y + 14);
    }
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = '#f0fdfa';
    ctx.beginPath(); ctx.arc(c.x, c.y + 14, 5, 0, Math.PI * 2); ctx.fill();
  }
  // Hover / keyboard cursor.
  const cursor = view.cursor || view.hover;
  if (cursor && view.screen === 'play') {
    tileStroke(ctx, cursor.x, cursor.y, 'rgba(255,255,255,0.9)', 2.5, 1);
  }
}

/** Red telegraphs: destination ghosts, strike tiles, arrows, damage badges. */
function drawIntents(ctx, view) {
  const { state, time } = view;
  for (const foe of enemies(state)) {
    const intent = foe.intent;
    if (!intent) continue;
    const from = tileCenter(foe.x, foe.y);
    const dest = tileCenter(intent.destX, intent.destY);
    if (intent.destX !== foe.x || intent.destY !== foe.y) {
      // Dotted advance path + ghost at the destination.
      ctx.strokeStyle = 'rgba(248,113,113,0.55)';
      ctx.lineWidth = 3; ctx.setLineDash([2, 7]); ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(from.x, from.y + 18);
      ctx.lineTo(dest.x, dest.y + 18);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.strokeStyle = 'rgba(248,113,113,0.8)';
      ctx.lineWidth = 2;
      ctx.beginPath(); ctx.ellipse(dest.x, dest.y + 24, 20, 7, 0, 0, Math.PI * 2); ctx.stroke();
    }
    const s = intent.strike;
    if (!s) continue;
    const pulse = 0.5 + Math.sin(time * 3.4) * 0.16;
    tileFill(ctx, s.tx, s.ty, `rgba(220,38,38,${pulse * 0.55})`);
    tileStroke(ctx, s.tx, s.ty, '#ef4444', 3);
    // Crossed-blades marker on the threatened tile.
    const tc = tileCenter(s.tx, s.ty);
    ctx.strokeStyle = 'rgba(254,226,226,0.95)';
    ctx.lineWidth = 3.4; ctx.lineCap = 'round';
    for (const d of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(tc.x + d * 11, tc.y - 30);
      ctx.lineTo(tc.x - d * 11, tc.y - 12);
      ctx.stroke();
    }
    // Bold arrow from the foe's planned stance to the strike tile.
    const origin = { x: dest.x, y: dest.y - 16 };
    const target = { x: tc.x, y: tc.y - 8 };
    const ang = Math.atan2(target.y - origin.y, target.x - origin.x);
    const shrink = 20;
    const ex = target.x - Math.cos(ang) * shrink;
    const ey = target.y - Math.sin(ang) * shrink;
    const sx = origin.x + Math.cos(ang) * 16;
    const sy = origin.y + Math.sin(ang) * 16;
    ctx.strokeStyle = 'rgba(127,29,29,0.9)';
    ctx.lineWidth = 9; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(sx, sy); ctx.lineTo(ex, ey); ctx.stroke();
    ctx.strokeStyle = '#ef4444';
    ctx.lineWidth = 5.5;
    ctx.beginPath(); ctx.moveTo(sx, sy); ctx.lineTo(ex, ey); ctx.stroke();
    ctx.fillStyle = '#ef4444';
    ctx.beginPath();
    ctx.moveTo(target.x - Math.cos(ang) * 4, target.y - Math.sin(ang) * 4);
    ctx.lineTo(ex + Math.cos(ang + 2.55) * 17, ey + Math.sin(ang + 2.55) * 17);
    ctx.lineTo(ex + Math.cos(ang - 2.55) * 17, ey + Math.sin(ang - 2.55) * 17);
    ctx.closePath(); ctx.fill();
    // Damage badge riding the arrow's midpoint.
    const mx = (sx + ex) / 2, my = (sy + ey) / 2;
    ctx.fillStyle = '#7f1d1d';
    ctx.beginPath(); ctx.arc(mx, my, 12.5, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#fca5a5'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(mx, my, 12.5, 0, Math.PI * 2); ctx.stroke();
    text(ctx, `${s.dmg}`, mx, my + 0.5, { size: 15, color: '#fff', weight: 900, align: 'center', font: 'system-ui, sans-serif' });
  }
}

function unitRenderPos(view, unit) {
  const anim = view.anims.get(unit.id);
  const base = tileCenter(unit.x, unit.y);
  if (!anim) return { x: base.x, y: base.y + 27, hop: 0 };
  const t = Math.min(1, Math.max(0, (view.time - anim.t0) / anim.dur));
  if (anim.path) {
    const pts = [{ x: anim.fromX, y: anim.fromY }, ...anim.path].map((p) => tileCenter(p.x, p.y));
    const total = pts.length - 1;
    const seg = Math.min(total - 0.0001, t * total);
    const i = Math.floor(seg), f = seg - i;
    const a = pts[i], b = pts[i + 1];
    return {
      x: a.x + (b.x - a.x) * f,
      y: a.y + (b.y - a.y) * f + 27,
      hop: Math.sin(f * Math.PI) * 7,
    };
  }
  if (anim.lunge) {
    const k = Math.sin(t * Math.PI);
    return { x: base.x + anim.lunge.dx * k, y: base.y + 27 + anim.lunge.dy * k, hop: 0 };
  }
  return { x: base.x, y: base.y + 27, hop: 0 };
}

function drawUnits(ctx, view) {
  const { state, time } = view;
  const list = state.units.filter((u) => u.alive)
    .sort((a, b) => (a.y - b.y) || (a.id - b.id));
  for (const unit of list) {
    const pos = unitRenderPos(view, unit);
    const isHero = unit.side === 'hero';
    const selected = view.selectedId === unit.id;
    const spent = isHero && unit.acted && state.phase === 'player';
    // Selection / readiness ring.
    if (isHero && state.phase === 'player' && view.screen === 'play') {
      const ready = !unit.acted;
      ctx.strokeStyle = selected ? '#fde68a' : ready ? 'rgba(45,212,191,0.75)' : 'rgba(120,113,108,0.4)';
      ctx.lineWidth = selected ? 3.5 : 2.2;
      const r = 25 + (selected ? Math.sin(time * 4) * 2 : 0);
      ctx.beginPath(); ctx.ellipse(pos.x, pos.y + 2, r, r * 0.34, 0, 0, Math.PI * 2); ctx.stroke();
    } else if (!isHero) {
      ctx.strokeStyle = 'rgba(239,68,68,0.5)';
      ctx.lineWidth = 2;
      ctx.beginPath(); ctx.ellipse(pos.x, pos.y + 2, 23, 8, 0, 0, Math.PI * 2); ctx.stroke();
    }
    ctx.save();
    if (spent) ctx.globalAlpha = 0.55;
    const scale = unit.kind === 'brute' ? 1.12 : unit.kind === 'imp' ? 0.92 : 1.02;
    drawFigure(ctx, unit.kind, pos.x, pos.y - pos.hop, scale, unit.facing, time);
    ctx.restore();
    // Name + HP above the head.
    const topY = pos.y - (unit.kind === 'brute' ? 86 : 74);
    hpBar(ctx, pos.x, topY, 46, unit.hp / unit.maxHp, isHero ? '#2dd4bf' : '#f87171');
    text(ctx, `${unit.hp}`, pos.x, topY, { size: 10.5, color: '#fff', weight: 800, align: 'center', font: 'system-ui, sans-serif' });
    if (unit.shield > 0) shieldPips(ctx, pos.x, topY - 11, unit.shield);
    if (isHero && unit.cooldown > 0) {
      ctx.fillStyle = 'rgba(76,29,149,0.92)';
      ctx.beginPath(); ctx.arc(pos.x + 27, topY - 2, 9, 0, Math.PI * 2); ctx.fill();
      text(ctx, `${unit.cooldown}`, pos.x + 27, topY - 1.5, { size: 11, color: '#ede9fe', weight: 800, align: 'center', font: 'system-ui, sans-serif' });
    }
    if (isHero) {
      text(ctx, unit.name.toUpperCase(), pos.x, pos.y + 15, {
        size: 10.5, color: selected ? '#fde68a' : 'rgba(231,229,228,0.85)',
        weight: 800, align: 'center', font: 'system-ui, sans-serif',
      });
    }
  }
}

function drawFx(ctx, view) {
  for (const fx of view.fx) {
    const t = (view.time - fx.t0) / fx.dur;
    if (t < 0 || t > 1) continue;
    if (fx.kind === 'text') {
      const c = tileCenter(fx.x, fx.y);
      ctx.save();
      ctx.globalAlpha = t < 0.7 ? 1 : 1 - (t - 0.7) / 0.3;
      const rise = t * 44;
      ctx.font = `900 ${fx.size || 24}px system-ui, sans-serif`;
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.lineWidth = 5; ctx.strokeStyle = 'rgba(10,5,20,0.85)';
      ctx.strokeText(fx.text, c.x, c.y - 34 - rise);
      ctx.fillStyle = fx.color;
      ctx.fillText(fx.text, c.x, c.y - 34 - rise);
      ctx.restore();
    } else if (fx.kind === 'burst') {
      const c = tileCenter(fx.x, fx.y);
      const rnd = seeded(fx.seed || 1);
      for (let i = 0; i < (fx.n || 14); i++) {
        const ang = rnd() * Math.PI * 2;
        const dist = (24 + rnd() * 46) * t;
        const px = c.x + Math.cos(ang) * dist;
        const py = c.y - 18 + Math.sin(ang) * dist * 0.8 + t * t * 26;
        ctx.fillStyle = fx.color;
        ctx.globalAlpha = 1 - t;
        ctx.beginPath(); ctx.arc(px, py, 2 + rnd() * 3 * (1 - t), 0, Math.PI * 2); ctx.fill();
      }
      ctx.globalAlpha = 1;
    } else if (fx.kind === 'ring') {
      const c = tileCenter(fx.x, fx.y);
      ctx.strokeStyle = fx.color;
      ctx.globalAlpha = 1 - t;
      ctx.lineWidth = 4 * (1 - t) + 1;
      ctx.beginPath();
      ctx.ellipse(c.x, c.y + 16, 12 + t * (fx.r || 52), (12 + t * (fx.r || 52)) * 0.4, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.globalAlpha = 1;
    } else if (fx.kind === 'proj') {
      const a = tileCenter(fx.x0, fx.y0), b = tileCenter(fx.x1, fx.y1);
      const px = a.x + (b.x - a.x) * t;
      const py = a.y - 34 + (b.y - 24 - (a.y - 34)) * t - Math.sin(t * Math.PI) * 26;
      const ang = Math.atan2(b.y - a.y, b.x - a.x);
      ctx.save();
      ctx.translate(px, py);
      ctx.rotate(ang);
      ctx.strokeStyle = fx.color; ctx.lineWidth = 3.4; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(-13, 0); ctx.lineTo(9, 0); ctx.stroke();
      ctx.fillStyle = '#fff7ed';
      ctx.beginPath(); ctx.moveTo(13, 0); ctx.lineTo(5, -4); ctx.lineTo(5, 4); ctx.closePath(); ctx.fill();
      ctx.restore();
      ctx.fillStyle = fx.color;
      ctx.globalAlpha = 0.5;
      ctx.beginPath(); ctx.arc(px - Math.cos(ang) * 16, py - Math.sin(ang) * 16, 3.4, 0, Math.PI * 2); ctx.fill();
      ctx.globalAlpha = 1;
    } else if (fx.kind === 'flash') {
      tileFill(ctx, fx.x, fx.y, `rgba(255,255,255,${0.4 * (1 - t)})`);
    }
  }
}

// ---- chrome: panels, top bar, buttons -----------------------------------

function panel(ctx, x, y, w, h) {
  ctx.fillStyle = 'rgba(24,18,44,0.88)';
  rr(ctx, x, y, w, h, 14); ctx.fill();
  ctx.strokeStyle = 'rgba(167,139,250,0.35)';
  ctx.lineWidth = 1.5;
  rr(ctx, x, y, w, h, 14); ctx.stroke();
  ctx.strokeStyle = 'rgba(255,255,255,0.06)';
  rr(ctx, x + 3, y + 3, w - 6, h - 6, 11); ctx.stroke();
}

function button(ctx, view, id, x, y, w, h, label, { primary = false, disabled = false, sub = null } = {}) {
  view.buttons.push({ id, x, y, w, h, disabled });
  const hover = view.mouse && view.mouse.x >= x && view.mouse.x <= x + w
    && view.mouse.y >= y && view.mouse.y <= y + h && !disabled;
  const g = ctx.createLinearGradient(x, y, x, y + h);
  if (disabled) { g.addColorStop(0, '#3f3a57'); g.addColorStop(1, '#2e2a44'); }
  else if (primary) { g.addColorStop(0, hover ? '#fb923c' : '#ea580c'); g.addColorStop(1, '#9a3412'); }
  else { g.addColorStop(0, hover ? '#4c4370' : '#3d365e'); g.addColorStop(1, '#2b2547'); }
  ctx.fillStyle = g;
  rr(ctx, x, y, w, h, 10); ctx.fill();
  ctx.strokeStyle = primary && !disabled ? '#fdba74' : 'rgba(196,181,253,0.45)';
  ctx.lineWidth = 1.6;
  rr(ctx, x, y, w, h, 10); ctx.stroke();
  text(ctx, label, x + w / 2, y + h / 2 - (sub ? 8 : 0), {
    size: primary ? 19 : 15, color: disabled ? '#8b86a3' : '#fff7ed',
    weight: 800, align: 'center', font: 'system-ui, sans-serif',
  });
  if (sub) {
    text(ctx, sub, x + w / 2, y + h / 2 + 12, {
      size: 11, color: disabled ? '#6d678a' : '#e9d5ff', weight: 600, align: 'center', font: 'system-ui, sans-serif',
    });
  }
}

function drawTopBar(ctx, view) {
  const { state } = view;
  ctx.fillStyle = 'rgba(16,11,34,0.92)';
  ctx.fillRect(0, 0, VIEW.w, 88);
  ctx.fillStyle = 'rgba(251,146,60,0.75)';
  ctx.fillRect(0, 88, VIEW.w, 2);
  text(ctx, 'EMBERFALL', 22, 30, { size: 25, color: '#fdba74', weight: 800 });
  text(ctx, 'W A R D E N S', 23, 58, { size: 15, color: '#c4b5fd', weight: 700 });
  text(ctx, `ROUND ${state.round}`, 22, 78, { size: 11.5, color: '#a8a29e', weight: 700, font: 'system-ui, sans-serif' });

  // Turn-order strip: Wardens, then the foe line with intent damage.
  const order = [...heroes(state), ...enemies(state)];
  const chipW = 62, gap = 6;
  const totalW = order.length * chipW + (order.length - 1) * gap + 34;
  let x = (VIEW.w - totalW) / 2;
  const heroCount = heroes(state).length;
  order.forEach((u, i) => {
    if (i === heroCount && heroCount > 0) {
      text(ctx, '⚔', x + 13, 44, { size: 19, color: '#f87171', align: 'center' });
      x += 34;
    }
    const isHero = u.side === 'hero';
    const active = (state.phase === 'player' && isHero && !u.acted)
      || (state.phase === 'enemy' && view.enemyActingId === u.id);
    ctx.fillStyle = active ? 'rgba(251,191,36,0.22)' : 'rgba(255,255,255,0.05)';
    rr(ctx, x, 10, chipW, 66, 9); ctx.fill();
    ctx.strokeStyle = active ? '#fbbf24' : isHero ? 'rgba(45,212,191,0.5)' : 'rgba(248,113,113,0.5)';
    ctx.lineWidth = active ? 2.4 : 1.4;
    rr(ctx, x, 10, chipW, 66, 9); ctx.stroke();
    ctx.save();
    if (isHero && u.acted && state.phase === 'player') ctx.globalAlpha = 0.45;
    drawFigure(ctx, u.kind, x + chipW / 2, 58, 0.62, isHero ? 1 : -1, view.time);
    ctx.restore();
    hpBar(ctx, x + chipW / 2, 68, 44, u.hp / u.maxHp, isHero ? '#2dd4bf' : '#f87171');
    if (!isHero && u.intent?.strike) {
      ctx.fillStyle = '#7f1d1d';
      ctx.beginPath(); ctx.arc(x + chipW - 9, 19, 10, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = '#fca5a5'; ctx.lineWidth = 1.6;
      ctx.beginPath(); ctx.arc(x + chipW - 9, 19, 10, 0, Math.PI * 2); ctx.stroke();
      text(ctx, `${u.intent.strike.dmg}`, x + chipW - 9, 19.5, { size: 12, color: '#fff', weight: 900, align: 'center', font: 'system-ui, sans-serif' });
    }
    if (isHero && u.acted && state.phase === 'player') {
      text(ctx, '✓', x + chipW - 11, 20, { size: 15, color: '#4ade80', weight: 900, align: 'center', font: 'system-ui, sans-serif' });
    }
    x += chipW + gap;
  });

  const phaseText = state.phase === 'player' ? 'YOUR MOVE'
    : state.phase === 'enemy' ? 'FOE PHASE' : state.phase === 'won' ? 'VICTORY' : 'DEFEAT';
  text(ctx, phaseText, VIEW.w - 96, 32, {
    size: 17, color: state.phase === 'player' ? '#5eead4' : '#fca5a5',
    weight: 800, align: 'right', font: 'system-ui, sans-serif',
  });
  text(ctx, `SCORE ${state.score}`, VIEW.w - 96, 58, { size: 13.5, color: '#e7e5e4', weight: 700, align: 'right', font: 'system-ui, sans-serif' });
  button(ctx, view, 'mute', VIEW.w - 74, 16, 56, 56, view.muted ? '🔇' : '🔊');
}

function drawLeftPanel(ctx, view) {
  const { state } = view;
  panel(ctx, 16, 104, 276, 624);
  text(ctx, 'DEFEND THE HEART', 34, 132, { size: 17, color: '#fdba74', weight: 800 });
  // Crystal HP.
  const c = state.crystal;
  ctx.fillStyle = 'rgba(8,5,18,0.8)';
  rr(ctx, 34, 150, 240, 22, 8); ctx.fill();
  const g = ctx.createLinearGradient(34, 0, 274, 0);
  g.addColorStop(0, '#ea580c'); g.addColorStop(1, '#fbbf24');
  ctx.fillStyle = c.hp / c.maxHp > 0.3 ? g : '#ef4444';
  if (c.hp > 0) { rr(ctx, 36, 152, Math.max(8, 236 * (c.hp / c.maxHp)), 18, 6); ctx.fill(); }
  text(ctx, `♥ ${c.hp} / ${c.maxHp}`, 154, 161.5, { size: 14, color: '#fff7ed', weight: 800, align: 'center', font: 'system-ui, sans-serif' });
  // Wave pips.
  text(ctx, 'WAVES', 34, 196, { size: 12, color: '#a8a29e', weight: 800, font: 'system-ui, sans-serif' });
  for (let i = 0; i < 3; i++) {
    const x = 110 + i * 52;
    const done = state.wave > i + 1 || state.phase === 'won';
    const current = state.wave === i + 1 && state.phase !== 'won';
    ctx.fillStyle = done ? '#166534' : current ? '#9a3412' : '#2e2a44';
    rr(ctx, x, 184, 44, 24, 7); ctx.fill();
    ctx.strokeStyle = current ? '#fb923c' : 'rgba(196,181,253,0.4)';
    ctx.lineWidth = 1.6;
    rr(ctx, x, 184, 44, 24, 7); ctx.stroke();
    text(ctx, done ? '✓' : `${i + 1}`, x + 22, 196.5, { size: 14, color: '#fff7ed', weight: 800, align: 'center', font: 'system-ui, sans-serif' });
  }
  text(ctx, `Foes unmade: ${state.kills}   ·   Round ${state.round}`, 34, 232, { size: 13.5, color: '#d6d3d1', weight: 600, font: 'system-ui, sans-serif' });
  if (state.pending.length) {
    text(ctx, `⚠ ${state.pending.length} foes arrive next round`, 34, 256, { size: 13.5, color: '#fca5a5', weight: 700, font: 'system-ui, sans-serif' });
  }
  // How intent works — the one rule that matters.
  ctx.fillStyle = 'rgba(127,29,29,0.35)';
  rr(ctx, 34, 276, 240, 106, 10); ctx.fill();
  ctx.strokeStyle = 'rgba(248,113,113,0.5)'; ctx.lineWidth = 1.4;
  rr(ctx, 34, 276, 240, 106, 10); ctx.stroke();
  text(ctx, 'READ THE RED ARROWS', 48, 294, { size: 13, color: '#fca5a5', weight: 800, font: 'system-ui, sans-serif' });
  wrap(ctx, 'Every foe telegraphs its blow before you act. Move out of the red tile, shove the foe sideways, or unmake it — the blow lands exactly where shown.',
    48, 316, 214, 17, { size: 12.5, color: '#fecaca', font: 'system-ui, sans-serif' });
  // Terrain legend.
  text(ctx, 'TERRAIN', 34, 406, { size: 12, color: '#a8a29e', weight: 800, font: 'system-ui, sans-serif' });
  const legend = [
    [T.FOREST, 'Pinewood — move 2, cover −1'],
    [T.WALL, 'Ruined wall — blocks shots'],
    [T.EMBER, 'Ember vent — burns for 2'],
    [T.HIGH, 'Rampart — +1 range & dmg'],
  ];
  legend.forEach(([t, label], i) => {
    const y = 430 + i * 34;
    // Miniature swatch: render the real tile into a 32px box by translating
    // the board origin onto the swatch corner and scaling down.
    ctx.save();
    ctx.beginPath();
    rr(ctx, 34, y - 16, 32, 32, 6);
    ctx.clip();
    ctx.translate(34 - BX * (32 / TS), (y - 16) - BY * (32 / TS));
    ctx.scale(32 / TS, 32 / TS);
    const saved = state.tiles[0];
    state.tiles[0] = t;
    drawTile(ctx, state, 0, 0, view.time);
    state.tiles[0] = saved;
    ctx.restore();
    ctx.strokeStyle = 'rgba(196,181,253,0.4)';
    ctx.lineWidth = 1.2;
    rr(ctx, 34, y - 16, 32, 32, 6); ctx.stroke();
    text(ctx, label, 76, y, { size: 12.5, color: '#d6d3d1', weight: 600, font: 'system-ui, sans-serif' });
  });
  // Battle log.
  text(ctx, 'BATTLE LOG', 34, 566, { size: 12, color: '#a8a29e', weight: 800, font: 'system-ui, sans-serif' });
  const lines = state.log.slice(-6);
  lines.forEach((line, i) => {
    const alpha = 0.45 + 0.55 * ((i + 1) / Math.max(1, lines.length));
    ctx.globalAlpha = alpha;
    text(ctx, line.length > 42 ? line.slice(0, 41) + '…' : line, 34, 590 + i * 21, {
      size: 12, color: '#e7e5e4', weight: 500, font: 'system-ui, sans-serif',
    });
    ctx.globalAlpha = 1;
  });
}

function drawRightPanel(ctx, view) {
  const { state } = view;
  panel(ctx, 948, 104, 316, 624);
  const focus = view.focusUnit;
  if (focus) {
    const bp = KINDS[focus.kind];
    const isHero = focus.side === 'hero';
    // Portrait stage.
    const g = ctx.createRadialGradient(1024, 196, 8, 1024, 196, 74);
    g.addColorStop(0, isHero ? 'rgba(45,212,191,0.35)' : 'rgba(239,68,68,0.35)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.fillRect(948, 116, 160, 160);
    drawFigure(ctx, focus.kind, 1024, 252, 1.55, isHero ? 1 : -1, view.time);
    text(ctx, focus.name, 1108, 150, { size: 25, color: '#fff7ed', weight: 800 });
    if (bp.title) text(ctx, bp.title, 1109, 176, { size: 14.5, color: '#c4b5fd', weight: 600 });
    hpBar(ctx, 1172, 204, 128, focus.hp / focus.maxHp, isHero ? '#2dd4bf' : '#f87171');
    text(ctx, `${focus.hp} / ${focus.maxHp} HP`, 1172, 204, { size: 12, color: '#fff', weight: 800, align: 'center', font: 'system-ui, sans-serif' });
    if (focus.shield > 0) {
      shieldPips(ctx, 1130, 224, focus.shield);
      text(ctx, 'shield', 1152, 224, { size: 12, color: '#7dd3fc', weight: 700, font: 'system-ui, sans-serif' });
    }
    const stats = [
      ['Move', `${bp.move}`],
      ['Damage', `${bp.dmg}`],
      ['Range', bp.rangeMin === bp.rangeMax ? `${bp.rangeMax}` : `${bp.rangeMin}–${bp.rangeMax}`],
    ];
    stats.forEach(([k, v], i) => {
      const x = 968 + i * 100;
      ctx.fillStyle = 'rgba(255,255,255,0.05)';
      rr(ctx, x, 272, 92, 52, 9); ctx.fill();
      text(ctx, k.toUpperCase(), x + 46, 288, { size: 10.5, color: '#a8a29e', weight: 800, align: 'center', font: 'system-ui, sans-serif' });
      text(ctx, v, x + 46, 309, { size: 19, color: '#fff7ed', weight: 800, align: 'center', font: 'system-ui, sans-serif' });
    });
    let yy = 344;
    if (bp.weapon) yy = wrap(ctx, bp.weapon, 968, yy, 276, 18, { size: 13.5, color: '#fde68a', weight: 600, font: 'system-ui, sans-serif' });
    yy = wrap(ctx, bp.blurb, 968, yy + 2, 276, 17, { size: 12.5, color: '#d6d3d1', font: 'system-ui, sans-serif' });
    if (!isHero && focus.intent) {
      const s = focus.intent.strike;
      ctx.fillStyle = 'rgba(127,29,29,0.4)';
      rr(ctx, 968, yy + 6, 276, 44, 9); ctx.fill();
      text(ctx, s ? `⚔ Will strike for ${s.dmg} — see red arrow` : '→ Advancing on the Heart',
        1106, yy + 28, { size: 13.5, color: '#fecaca', weight: 700, align: 'center', font: 'system-ui, sans-serif' });
    }
  } else {
    text(ctx, 'Choose a Warden', 1106, 190, { size: 21, color: '#e7e5e4', weight: 700, align: 'center' });
    wrap(ctx, 'Click a Warden (or press Tab). Teal tiles are reachable; orange tiles are strikes. Each Warden may move and act once per round.',
      1106, 224, 252, 19, { size: 13.5, color: '#d6d3d1', align: 'center', font: 'system-ui, sans-serif' });
  }

  // Action buttons for the selected hero.
  const sel = state.units.find((u) => u.id === view.selectedId && u.alive);
  const canAct = view.screen === 'play' && state.phase === 'player' && sel && !sel.acted;
  const bp = sel ? KINDS[sel.kind] : null;
  button(ctx, view, 'attack', 968, 470, 134, 54,
    view.mode === 'attack' ? '◎ Targeting…' : '⚔ Attack',
    { disabled: !canAct, sub: 'F · click orange tile' });
  button(ctx, view, 'special', 1110, 470, 134, 54,
    bp ? `✦ ${bp.special.split(' ')[0]}` : '✦ Special',
    {
      disabled: !canAct || (sel && sel.cooldown > 0),
      sub: sel && sel.cooldown > 0 ? `ready in ${sel.cooldown} rounds` : bp ? `${bp.special} · Q` : 'Q',
    });
  button(ctx, view, 'wait', 968, 534, 134, 46, 'Wait', { disabled: !canAct, sub: 'Space' });
  button(ctx, view, 'undo', 1110, 534, 134, 46, '↩ Undo', { disabled: !view.canUndo || state.phase !== 'player', sub: 'U' });
  const allActed = heroes(state).every((h) => h.acted);
  button(ctx, view, 'endturn', 968, 592, 276, 66,
    state.phase === 'enemy' ? 'Foes are moving…' : 'END TURN  ▸',
    {
      primary: true,
      disabled: view.screen !== 'play' || state.phase !== 'player',
      sub: allActed && state.phase === 'player' ? 'All Wardens have acted — E' : 'E · foes resolve their telegraphs',
    });
  text(ctx, 'Tab cycle · WASD cursor · Enter confirm',
    1106, 684, { size: 11.5, color: '#8b86a3', weight: 600, align: 'center', font: 'system-ui, sans-serif' });
  text(ctx, 'Esc cancel · 1/2/3 select · M mute · R restart',
    1106, 704, { size: 11.5, color: '#8b86a3', weight: 600, align: 'center', font: 'system-ui, sans-serif' });
}

function drawBanner(ctx, view) {
  if (!view.banner) return;
  const t = view.time - view.banner.t0;
  if (t > 1.9) return;
  const alpha = t < 0.25 ? t / 0.25 : t > 1.5 ? 1 - (t - 1.5) / 0.4 : 1;
  ctx.save();
  ctx.globalAlpha = alpha;
  // Banner rides the top row of the board so it never hides the action.
  ctx.fillStyle = 'rgba(16,11,34,0.85)';
  rr(ctx, 440, 118, 400, 58, 14); ctx.fill();
  ctx.strokeStyle = view.banner.color || '#fb923c';
  ctx.lineWidth = 2;
  rr(ctx, 440, 118, 400, 58, 14); ctx.stroke();
  text(ctx, view.banner.text, 640, 148, { size: 26, color: '#fff7ed', weight: 800, align: 'center' });
  ctx.restore();
}

function drawTitle(ctx, view) {
  ctx.fillStyle = 'rgba(10,6,24,0.62)';
  ctx.fillRect(0, 0, VIEW.w, VIEW.h);
  const g = ctx.createRadialGradient(640, 190, 40, 640, 190, 520);
  g.addColorStop(0, 'rgba(251,146,60,0.28)');
  g.addColorStop(1, 'rgba(251,146,60,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, VIEW.w, 480);
  text(ctx, 'EMBERFALL', 640, 108, { size: 84, color: '#fdba74', weight: 800, align: 'center' });
  text(ctx, 'W A R D E N S', 640, 168, { size: 40, color: '#e9d5ff', weight: 700, align: 'center' });
  text(ctx, 'Three Wardens. One Heart Crystal. Every enemy blow is shown before it lands.',
    640, 212, { size: 17.5, color: '#e7e5e4', weight: 600, align: 'center', font: 'system-ui, sans-serif' });
  text(ctx, 'Survive 3 waves on the 8×8 ward-line — shove foes into ember vents, break their aim, keep the Heart beating.',
    640, 238, { size: 15, color: '#c4b5fd', weight: 500, align: 'center', font: 'system-ui, sans-serif' });

  // Hero cards.
  const kinds = ['bulwark', 'thornshot', 'tidecaller'];
  kinds.forEach((kind, i) => {
    const bp = KINDS[kind];
    const x = 268 + i * 258, y = 272, w = 242, h = 252;
    panel(ctx, x, y, w, h);
    const pg = ctx.createRadialGradient(x + w / 2, y + 84, 6, x + w / 2, y + 84, 78);
    pg.addColorStop(0, 'rgba(251,191,36,0.30)');
    pg.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = pg;
    ctx.fillRect(x, y, w, 170);
    drawFigure(ctx, kind, x + w / 2, y + 142, 1.6, 1, view.time);
    text(ctx, `${bp.name} ${bp.title}`, x + w / 2, y + 166, { size: 18, color: '#fff7ed', weight: 800, align: 'center' });
    text(ctx, `HP ${bp.hp} · Move ${bp.move} · Dmg ${bp.dmg} · Range ${bp.rangeMin === bp.rangeMax ? bp.rangeMax : bp.rangeMin + '–' + bp.rangeMax}`,
      x + w / 2, y + 190, { size: 12.5, color: '#5eead4', weight: 700, align: 'center', font: 'system-ui, sans-serif' });
    wrap(ctx, bp.weapon, x + w / 2, y + 212, w - 32, 16, { size: 12, color: '#fde68a', weight: 600, align: 'center', font: 'system-ui, sans-serif' });
    text(ctx, `✦ ${bp.special}`, x + w / 2, y + h - 14, { size: 12.5, color: '#c084fc', weight: 700, align: 'center', font: 'system-ui, sans-serif' });
  });

  button(ctx, view, 'start', 500, 552, 280, 68, '⚔  DEFEND THE HEART', { primary: true, sub: 'Enter · mouse + keyboard' });
  // How to play strip.
  const tips = [
    ['1', 'Red arrows = foe blows'],
    ['2', 'Move + act each Warden'],
    ['3', 'Shove foes into vents'],
    ['4', 'End turn: blows resolve'],
  ];
  tips.forEach(([n, label], i) => {
    const x = 196 + i * 228;
    ctx.fillStyle = '#9a3412';
    ctx.beginPath(); ctx.arc(x + 14, 664, 14, 0, Math.PI * 2); ctx.fill();
    text(ctx, n, x + 14, 665, { size: 15, color: '#fff', weight: 900, align: 'center', font: 'system-ui, sans-serif' });
    text(ctx, label, x + 36, 665, { size: 13.5, color: '#e7e5e4', weight: 600, font: 'system-ui, sans-serif' });
  });
  text(ctx, 'Click / Tab select · teal = move · orange = strike · E end turn · U undo · deterministic: no dice, only decisions',
    640, 716, { size: 13, color: '#a8a29e', weight: 500, align: 'center', font: 'system-ui, sans-serif' });
}

function drawEndCard(ctx, view) {
  const { state } = view;
  const won = state.phase === 'won';
  ctx.fillStyle = 'rgba(10,6,24,0.66)';
  ctx.fillRect(0, 0, VIEW.w, VIEW.h);
  const x = 390, y = 140, w = 500, h = 492;
  panel(ctx, x, y, w, h);
  const g = ctx.createRadialGradient(640, y + 120, 10, 640, y + 120, 300);
  g.addColorStop(0, won ? 'rgba(251,191,36,0.35)' : 'rgba(239,68,68,0.30)');
  g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g;
  ctx.fillRect(x, y, w, 260);
  text(ctx, won ? '✦ VICTORY ✦' : 'THE HEART FALLS', 640, y + 66, {
    size: 46, color: won ? '#fbbf24' : '#f87171', weight: 800, align: 'center',
  });
  wrap(ctx, state.result || '', 640, y + 112, w - 100, 22, {
    size: 16, color: '#e7e5e4', weight: 600, align: 'center', font: 'system-ui, sans-serif',
  });
  if (won) {
    ['bulwark', 'thornshot', 'tidecaller'].forEach((kind, i) => {
      const alive = state.units.some((u) => u.kind === kind && u.alive);
      ctx.save();
      if (!alive) ctx.globalAlpha = 0.3;
      drawFigure(ctx, kind, 520 + i * 120, y + 252, 1.35, 1, view.time);
      ctx.restore();
    });
  } else {
    drawFigure(ctx, 'brute', 640, y + 252, 1.7, -1, view.time);
  }
  const stats = [
    ['Rounds held', `${state.round}`],
    ['Foes unmade', `${state.kills}`],
    ['Wardens standing', `${heroes(state).length} / 3`],
    ['Heart HP', `${Math.max(0, state.crystal.hp)} / ${state.crystal.maxHp}`],
  ];
  stats.forEach(([k, v], i) => {
    const sx = x + 36 + (i % 2) * 224, sy = y + 282 + Math.floor(i / 2) * 62;
    ctx.fillStyle = 'rgba(255,255,255,0.05)';
    rr(ctx, sx, sy, 204, 52, 9); ctx.fill();
    text(ctx, k.toUpperCase(), sx + 102, sy + 16, { size: 10.5, color: '#a8a29e', weight: 800, align: 'center', font: 'system-ui, sans-serif' });
    text(ctx, v, sx + 102, sy + 37, { size: 19, color: '#fff7ed', weight: 800, align: 'center', font: 'system-ui, sans-serif' });
  });
  text(ctx, `SCORE  ${state.score}`, 640, y + h - 86, { size: 24, color: '#fbbf24', weight: 800, align: 'center', font: 'system-ui, sans-serif' });
  button(ctx, view, 'restart', 500, y + h - 58, 280, 46, won ? '↻  PLAY AGAIN' : '↻  TRY AGAIN', { primary: true, sub: 'R' });
}

/** Draw one frame. `view.buttons` is refilled with this frame's hit rects. */
export function render(ctx, view) {
  view.buttons.length = 0;
  const { state, time } = view;
  ctx.save();
  if (view.shake > 0.2) {
    const s = view.shake;
    ctx.translate((Math.random() - 0.5) * s, (Math.random() - 0.5) * s);
  }
  drawBackdrop(ctx, time);
  // Board frame.
  ctx.fillStyle = 'rgba(12,8,28,0.9)';
  rr(ctx, BX - 10, BY - 10, W * TS + 20, H * TS + 20, 16); ctx.fill();
  ctx.strokeStyle = 'rgba(251,146,60,0.55)';
  ctx.lineWidth = 2;
  rr(ctx, BX - 10, BY - 10, W * TS + 20, H * TS + 20, 16); ctx.stroke();
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) drawTile(ctx, state, x, y, time);
  drawHighlights(ctx, view);
  drawCrystal(ctx, state, time);
  drawIntents(ctx, view);
  drawUnits(ctx, view);
  drawFx(ctx, view);
  drawLeftPanel(ctx, view);
  drawRightPanel(ctx, view);
  drawTopBar(ctx, view);
  // Footer hint under the board.
  text(ctx, view.hint || '', 620, 762, {
    size: 14.5, color: '#d6d3d1', weight: 600, align: 'center', font: 'system-ui, sans-serif',
  });
  drawBanner(ctx, view);
  if (view.screen === 'title') drawTitle(ctx, view);
  if (view.screen === 'won' || view.screen === 'lost') drawEndCard(ctx, view);
  ctx.restore();
}
