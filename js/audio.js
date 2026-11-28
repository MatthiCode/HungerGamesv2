// Effets sonores synthétisés (aucun fichier audio). L'audio iOS doit être débloqué par un geste.
let ctx = null, master = null, muted = false, noiseBuf = null;
try { muted = localStorage.getItem('ir_mute') === '1'; } catch (e) {}

export function unlock() {
  try {
    if (!ctx) {
      const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return;
      ctx = new AC(); master = ctx.createGain(); master.gain.value = muted ? 0 : 0.5; master.connect(ctx.destination);
      noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 0.6, ctx.sampleRate);
      const d = noiseBuf.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    }
    if (ctx.state === 'suspended') ctx.resume();
  } catch (e) {}
}
export function isMuted() { return muted; }
export function setMuted(m) { muted = m; try { localStorage.setItem('ir_mute', m ? '1' : '0'); } catch (e) {} if (master) master.gain.value = m ? 0 : 0.5; }

function tone(f0, f1, dur, type = 'square', vol = 0.2, delay = 0) {
  if (!ctx || muted) return;
  const t = ctx.currentTime + delay; const o = ctx.createOscillator(); const g = ctx.createGain();
  o.type = type; o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
  g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
  o.connect(g); g.connect(master); o.start(t); o.stop(t + dur + 0.02);
}
function noise(dur, vol = 0.2, f = 2000, q = 1, delay = 0, type = 'lowpass') {
  if (!ctx || muted) return;
  const t = ctx.currentTime + delay; const s = ctx.createBufferSource(); s.buffer = noiseBuf;
  const fl = ctx.createBiquadFilter(); fl.type = type; fl.frequency.value = f; fl.Q.value = q;
  const g = ctx.createGain(); g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
  s.connect(fl); fl.connect(g); g.connect(master); s.start(t); s.stop(t + dur + 0.02);
}

const lib = {
  slash: () => noise(0.12, 0.18, 3000, 0.7, 0, 'bandpass'),
  slash2: () => { noise(0.1, 0.2, 2500, 0.7, 0, 'bandpass'); tone(220, 90, 0.12, 'square', 0.15); },
  bow: () => { tone(500, 160, 0.14, 'triangle', 0.18); noise(0.08, 0.1, 5000, 1, 0, 'highpass'); },
  pick: () => { tone(660, 990, 0.09, 'square', 0.13); tone(990, 1320, 0.1, 'square', 0.13, 0.08); },
  heal: () => { tone(520, 780, 0.15, 'sine', 0.2); tone(780, 1170, 0.2, 'sine', 0.2, 0.12); },
  spray: () => noise(0.35, 0.18, 6000, 0.5, 0, 'highpass'),
  hit_melee: () => { tone(160, 60, 0.12, 'sawtooth', 0.2); },
  hit_arrow: () => { tone(200, 70, 0.1, 'sawtooth', 0.2); },
  hit_spider: () => { tone(300, 120, 0.08, 'square', 0.12); },
  hit_gas: () => { noise(0.2, 0.1, 700, 1); },
  hit_tide: () => { noise(0.25, 0.14, 500, 1); },
  hit_bolt: () => { },
  die: () => { tone(300, 40, 0.5, 'sawtooth', 0.22); },
  spiderdie: () => { tone(500, 100, 0.2, 'square', 0.12); },
  tp: () => { tone(200, 1600, 0.6, 'sine', 0.2); tone(1600, 200, 0.5, 'sine', 0.15, 0.55); },
  alarm: () => { for (let i = 0; i < 3; i++) { tone(660, 660, 0.12, 'square', 0.14, i * 0.22); tone(880, 880, 0.12, 'square', 0.14, i * 0.22 + 0.11); } },
  spider: () => { tone(900, 300, 0.25, 'sawtooth', 0.12); tone(700, 200, 0.3, 'sawtooth', 0.1, 0.18); },
  thunder: () => { noise(1.0, 0.3, 300, 1); },
  zap: () => { noise(0.4, 0.4, 900, 0.8); tone(120, 40, 0.4, 'sawtooth', 0.3); },
  tide: () => { noise(1.2, 0.18, 400, 1); tone(110, 80, 1, 'sine', 0.2); },
  win: () => { [523, 659, 784, 1046].forEach((f, i) => tone(f, f, 0.22, 'square', 0.16, i * 0.15)); },
  tick: () => tone(880, 880, 0.06, 'square', 0.12),
  go: () => tone(440, 880, 0.2, 'square', 0.16),
};

export function sfx(name) { try { if (lib[name]) lib[name](); } catch (e) {} }
