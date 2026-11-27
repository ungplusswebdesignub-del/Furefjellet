// Prosedyrelt lydbilde: rolig fjordvind + bølgebrus, og diskret UI-klikk. Alltid av til brukeren slår det på.
let ctx = null, master = null, on = false;
function build() {
  ctx = new AudioContext();
  master = ctx.createGain(); master.gain.value = 0; master.connect(ctx.destination);
  const len = ctx.sampleRate * 6, buf = ctx.createBuffer(2, len, ctx.sampleRate);
  for (let c = 0; c < 2; c++) { // brun støy, tonet i skjøten så loopen ikke klikker
    const d = buf.getChannelData(c), fade = ctx.sampleRate >> 1; let v = 0;
    for (let i = 0; i < len; i++) { v = (v + 0.02 * (Math.random() * 2 - 1)) / 1.02; d[i] = v * 3.2; }
    for (let i = 0; i < fade; i++) { const k = i / fade; d[i] = d[i] * k + d[len - fade + i] * (1 - k); }
  }
  const layer = (type, freq, q, gain, lfoHz, depth, loopEnd) => {
    const s = ctx.createBufferSource(); s.buffer = buf; s.loop = true; s.loopEnd = 5.5;
    const f = ctx.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = q;
    const g = ctx.createGain(); g.gain.value = gain;
    const o = ctx.createOscillator(), og = ctx.createGain(); o.frequency.value = lfoHz; og.gain.value = gain * depth; o.connect(og).connect(g.gain); o.start();
    s.connect(f).connect(g).connect(master); s.start(0, Math.random() * 4);
  };
  layer('lowpass', 420, 0.3, 0.5, 0.085, 0.75);   // dønning
  layer('bandpass', 1500, 0.5, 0.5, 0.13, 0.85);  // skum mot svaberg
  layer('bandpass', 620, 0.7, 0.4, 0.047, 0.6);   // vind
}
export function setSound(v) {
  on = v;
  if (on && !ctx) build();
  if (!ctx) return;
  if (on) ctx.resume();
  master.gain.cancelScheduledValues(ctx.currentTime);
  master.gain.setTargetAtTime(on ? 0.22 : 0, ctx.currentTime, on ? 0.9 : 0.25);
  if (!on) setTimeout(() => { if (!on) ctx.suspend(); }, 1500);
}
export function click() {
  if (!on || !ctx) return;
  const t = ctx.currentTime, o = ctx.createOscillator(), g = ctx.createGain();
  o.type = 'sine'; o.frequency.setValueAtTime(1150, t); o.frequency.exponentialRampToValueAtTime(520, t + 0.05);
  g.gain.setValueAtTime(0.06, t); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.07);
  o.connect(g).connect(ctx.destination); o.start(t); o.stop(t + 0.08);
}
document.addEventListener('visibilitychange', () => { if (ctx && on) document.hidden ? ctx.suspend() : ctx.resume(); });
