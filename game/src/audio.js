// Emberfall Wardens — synthesized sound. Every effect is built from
// oscillators and filtered noise at play time; there are no audio files.
// The context is created lazily on the first user gesture (browser policy)
// and a quiet ember-wind pad loops underneath the battle.

let ctx = null;
let master = null;
let muted = false;
let ambientNodes = null;

export function isMuted() { return muted; }
export function toggleMute() {
  muted = !muted;
  if (master) master.gain.value = muted ? 0 : 0.5;
  return muted;
}

/** Create/resume the context. Call from any click or key press. */
export function unlockAudio() {
  if (!ctx) {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    ctx = new AC();
    master = ctx.createGain();
    master.gain.value = muted ? 0 : 0.5;
    master.connect(ctx.destination);
    startAmbient();
  }
  if (ctx.state === 'suspended') ctx.resume();
}

function tone(freq, dur, { type = 'sine', gain = 0.2, slideTo = null, delay = 0 } = {}) {
  if (!ctx) return;
  const t0 = ctx.currentTime + delay;
  const osc = ctx.createOscillator();
  const g = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, t0);
  if (slideTo) osc.frequency.exponentialRampToValueAtTime(Math.max(20, slideTo), t0 + dur);
  g.gain.setValueAtTime(0, t0);
  g.gain.linearRampToValueAtTime(gain, t0 + 0.012);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  osc.connect(g).connect(master);
  osc.start(t0);
  osc.stop(t0 + dur + 0.05);
}

function noise(dur, { gain = 0.2, freq = 1200, q = 0.8, delay = 0, slideTo = null } = {}) {
  if (!ctx) return;
  const t0 = ctx.currentTime + delay;
  const len = Math.max(1, Math.floor(ctx.sampleRate * dur));
  const buffer = ctx.createBuffer(1, len, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / len);
  const src = ctx.createBufferSource();
  src.buffer = buffer;
  const filter = ctx.createBiquadFilter();
  filter.type = 'bandpass';
  filter.frequency.setValueAtTime(freq, t0);
  if (slideTo) filter.frequency.exponentialRampToValueAtTime(slideTo, t0 + dur);
  filter.Q.value = q;
  const g = ctx.createGain();
  g.gain.setValueAtTime(gain, t0);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  src.connect(filter).connect(g).connect(master);
  src.start(t0);
}

/** Low pad: two detuned triangles through a slow-breathing lowpass. */
function startAmbient() {
  if (!ctx || ambientNodes) return;
  const g = ctx.createGain();
  g.gain.value = 0.035;
  const filter = ctx.createBiquadFilter();
  filter.type = 'lowpass';
  filter.frequency.value = 420;
  const lfo = ctx.createOscillator();
  lfo.frequency.value = 0.07;
  const lfoGain = ctx.createGain();
  lfoGain.gain.value = 160;
  lfo.connect(lfoGain).connect(filter.frequency);
  const oscs = [110, 164.8, 220.5].map((f) => {
    const o = ctx.createOscillator();
    o.type = 'triangle';
    o.frequency.value = f;
    o.connect(filter);
    o.start();
    return o;
  });
  filter.connect(g).connect(master);
  lfo.start();
  ambientNodes = { oscs, lfo, g };
}

export const sfx = {
  // Two-note chime on Warden select; cursor ticks stay quieter so keyboard
  // play never turns into a metronome.
  select() { tone(660, 0.07, { type: 'triangle', gain: 0.08 }); tone(880, 0.09, { type: 'triangle', gain: 0.05, delay: 0.05 }); },
  cursor() { tone(440, 0.04, { type: 'triangle', gain: 0.04 }); },
  step() { noise(0.06, { gain: 0.05, freq: 500, q: 1.2 }); },
  swing() { noise(0.16, { gain: 0.14, freq: 1600, slideTo: 300, q: 2 }); },
  bow() { tone(900, 0.18, { type: 'sawtooth', gain: 0.05, slideTo: 240 }); noise(0.1, { gain: 0.06, freq: 2600 }); },
  hit() { noise(0.14, { gain: 0.22, freq: 700, q: 0.7 }); tone(140, 0.16, { gain: 0.18, slideTo: 70 }); },
  slam() { tone(90, 0.28, { gain: 0.3, slideTo: 45 }); noise(0.22, { gain: 0.2, freq: 300 }); },
  push() { noise(0.18, { gain: 0.12, freq: 900, slideTo: 400 }); },
  whiff() { noise(0.2, { gain: 0.08, freq: 2000, slideTo: 600, q: 3 }); },
  heal() { [523, 659, 784].forEach((f, i) => tone(f, 0.22, { type: 'sine', gain: 0.09, delay: i * 0.07 })); },
  shield() { tone(392, 0.3, { type: 'triangle', gain: 0.1 }); tone(587, 0.34, { type: 'triangle', gain: 0.08, delay: 0.06 }); },
  hazard() { noise(0.35, { gain: 0.16, freq: 1800, slideTo: 500, q: 0.6 }); tone(196, 0.3, { type: 'sawtooth', gain: 0.05, slideTo: 98 }); },
  spawn() { tone(196, 0.3, { type: 'sawtooth', gain: 0.06, slideTo: 392 }); noise(0.25, { gain: 0.08, freq: 2400, slideTo: 800 }); },
  telegraph() { tone(880, 0.12, { type: 'square', gain: 0.05 }); tone(880, 0.12, { type: 'square', gain: 0.05, delay: 0.16 }); },
  crystal() { tone(1175, 0.4, { gain: 0.14, slideTo: 587 }); noise(0.3, { gain: 0.14, freq: 3400, q: 4 }); },
  death() { tone(330, 0.4, { type: 'sawtooth', gain: 0.09, slideTo: 55 }); noise(0.3, { gain: 0.1, freq: 500, slideTo: 120 }); },
  endTurn() { tone(494, 0.12, { type: 'triangle', gain: 0.1 }); tone(370, 0.16, { type: 'triangle', gain: 0.1, delay: 0.1 }); },
  victory() { [523, 659, 784, 1047].forEach((f, i) => tone(f, 0.5, { type: 'triangle', gain: 0.13, delay: i * 0.14 })); },
  defeat() { [392, 330, 262, 196].forEach((f, i) => tone(f, 0.55, { type: 'triangle', gain: 0.12, delay: i * 0.18 })); },
};
