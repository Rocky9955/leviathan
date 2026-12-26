// LEVIATHAN audio: everything synthesised with WebAudio, no samples.
const hz = (m) => 440 * Math.pow(2, (m - 69) / 12);
const rnd = (a, b) => a + Math.random() * (b - a);

// D dorian pad voicings with a lydian lift (MIDI notes)
const CHORDS = [[38, 50, 57, 60, 64], [43, 50, 55, 59, 64], [36, 48, 55, 59, 66], [41, 48, 57, 60, 67]];
const BELLS = [74, 76, 79, 81, 84, 86, 88, 91];
// Whale contours: low = body glide, high = harmonic answer (MIDI notes)
const CALLS = [
  { d: 3.6, low: [42, 57, 50], high: [69, 74, 72] },
  { d: 3.9, low: [45, 52, 57, 50], high: [72, 76, 74] },
  { d: 3.3, low: [50, 43, 55], high: [74, 71, 76] },
  { d: 4.1, low: [43, 55, 53, 45], high: [76, 77, 72] },
  { d: 3.7, low: [38, 53, 57, 45], high: [69, 77, 74] },
];

export function createAudio() {
  let ctx = null, started = false, muted = false, night = 0, live = 0, last = -1;
  let master, bus, wet, stream, padFilter, shimmer, delay, voices = [], chord = 0;

  function noiseBuffer(sec) {
    const b = ctx.createBuffer(1, Math.floor(ctx.sampleRate * sec), ctx.sampleRate), d = b.getChannelData(0);
    for (let i = 0, p = 0; i < d.length; i++) { p = p * 0.96 + (Math.random() * 2 - 1) * 0.2; d[i] = p; }
    const f = 4000; // crossfade the seam (loopStart skips these samples)
    for (let i = 0; i < f; i++) { const k = i / f, e = d.length - f + i; d[e] = d[e] * (1 - k) + d[i] * k; }
    return b;
  }
  function impulse(sec) {
    const n = Math.floor(ctx.sampleRate * sec), b = ctx.createBuffer(2, n, ctx.sampleRate);
    for (let c = 0; c < 2; c++) {
      const d = b.getChannelData(c); let lp = 0;
      for (let i = 0; i < n; i++) {
        const t = i / n, a = 0.65 - 0.55 * t; // tail darkens over time
        lp += a * ((Math.random() * 2 - 1) - lp);
        d[i] = lp * Math.pow(1 - t, 2.6) * Math.min(1, i / 600);
      }
    }
    return b;
  }
  const gain = (v, to) => { const g = ctx.createGain(); g.gain.value = v; if (to) g.connect(to); return g; };
  const filt = (type, f, q, to) => { const x = ctx.createBiquadFilter(); x.type = type; x.frequency.value = f; x.Q.value = q; if (to) x.connect(to); return x; };
  const osc = (type, f, to, det = 0) => { const o = ctx.createOscillator(); o.type = type; o.frequency.value = f; o.detune.value = det; o.connect(to); return o; };
  const lfo = (rate, depth, param) => osc('sine', rate, gain(depth, param)).start();

  function build() {
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -16; comp.ratio.value = 5; comp.knee.value = 18; comp.attack.value = 0.01; comp.release.value = 0.35;
    master = gain(0);
    bus = gain(1, comp); comp.connect(master); master.connect(ctx.destination);
    try { stream = ctx.createMediaStreamDestination(); master.connect(stream); } catch (e) { stream = null; }
    const rev = ctx.createConvolver(); rev.buffer = impulse(4.5); rev.connect(gain(0.9, bus));
    wet = gain(1, rev);

    // Pad
    padFilter = filt('lowpass', 750, 0.7);
    padFilter.connect(gain(0.5, bus)); padFilter.connect(gain(0.6, wet));
    lfo(0.045, 220, padFilter.frequency);
    shimmer = gain(0, wet); shimmer.connect(gain(0.3, bus));
    voices = CHORDS[0].map((m, i) => {
      const g = gain(i === 0 ? 0.1 : 0.05, padFilter), sg = gain(0.012, shimmer), f = hz(m);
      const os = [osc('sawtooth', f, g, -7), osc('sawtooth', f, g, 6), osc('triangle', f, g, 1)];
      const hi = osc('sine', f * 4, sg, rnd(-5, 5));
      lfo(rnd(0.05, 0.13), 0.02, g.gain); lfo(rnd(0.1, 0.35), 0.01, sg.gain);
      [...os, hi].forEach((o) => o.start());
      return { os, hi };
    });
    setInterval(nextChord, 14000);

    // Wind
    const w = ctx.createBufferSource(); w.buffer = noiseBuffer(7); w.loop = true; w.loopStart = 4000 / ctx.sampleRate;
    const wg = gain(0.11, bus), wf = filt('bandpass', 420, 0.8, wg); wg.connect(gain(0.3, wet));
    w.connect(wf); w.start();
    lfo(0.07, 0.06, wg.gain); lfo(0.031, 0.035, wg.gain); lfo(0.05, 210, wf.frequency);

    // Tiny-city bells through a feedback delay
    delay = ctx.createDelay(2); delay.delayTime.value = 0.46;
    const fb = gain(0.42, delay); delay.connect(fb); delay.connect(gain(0.5, bus)); delay.connect(gain(0.6, wet));
    setTimeout(bells, 3000);
  }
  function nextChord() {
    if (!ctx || ctx.state !== 'running') return;
    chord = (chord + 1) % CHORDS.length;
    const t = ctx.currentTime;
    voices.forEach((v, i) => {
      const f = hz(CHORDS[chord][i]), at = t + i * 0.35;
      v.os.forEach((o) => o.frequency.setTargetAtTime(f, at, 0.9));
      v.hi.frequency.setTargetAtTime(f * 4, at, 0.9);
    });
  }
  function bell(m, t, v) {
    const g = gain(0, delay); g.connect(gain(0.5, bus)); g.connect(gain(0.5, wet));
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(v, t + 0.005); g.gain.exponentialRampToValueAtTime(0.0001, t + 2.4);
    [[1, 1], [2.76, 0.22], [5.4, 0.07]].forEach(([r, a]) => { const o = osc('sine', hz(m) * r, gain(a, g)); o.start(t); o.stop(t + 2.5); });
  }
  function bells() {
    if (ctx.state === 'running' && !(typeof document !== 'undefined' && document.hidden)) {
      const n = 1 + Math.floor(Math.random() * 4); let i = Math.floor(Math.random() * BELLS.length), t = ctx.currentTime + 0.05;
      for (let k = 0; k < n; k++) {
        bell(BELLS[i], t, rnd(0.025, 0.055));
        i = Math.max(0, Math.min(BELLS.length - 1, i + Math.floor(rnd(-2, 3)))); t += 0.23 * (1 + Math.floor(rnd(0, 3)));
      }
    }
    setTimeout(bells, rnd(2800, 7500));
  }
  const glide = (param, notes, t, d) => {
    const n = 64, c = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const x = (i / (n - 1)) * (notes.length - 1), k = Math.min(notes.length - 2, Math.floor(x)), u = x - k, s = u * u * (3 - 2 * u);
      c[i] = hz(notes[k] + (notes[k + 1] - notes[k]) * s);
    }
    param.setValueCurveAtTime(c, t, d);
  };
  function voice(notes, t, d, vol, out, bright) {
    const env = gain(0, out);
    env.gain.setValueAtTime(0, t); env.gain.linearRampToValueAtTime(vol, t + d * 0.28);
    env.gain.setValueAtTime(vol, t + d * 0.55); env.gain.linearRampToValueAtTime(0, t + d);
    const f1 = filt('bandpass', 300 * bright, 2.2, env), f2 = filt('bandpass', 800 * bright, 4, gain(0.6, env));
    [[f1, 260, 620, 340], [f2, 700, 1500, 850]].forEach(([f, a, b, c]) => {
      f.frequency.setValueAtTime(a * bright, t); f.frequency.linearRampToValueAtTime(b * bright, t + d * 0.45); f.frequency.linearRampToValueAtTime(c * bright, t + d);
    });
    const vib = gain(0), v = osc('sine', rnd(4.4, 5.6), vib);
    vib.gain.setValueAtTime(0, t); vib.gain.linearRampToValueAtTime(28, t + d * 0.6);
    const s = osc('sine', 100, gain(0.55, env)), w = osc('sawtooth', 100, f1, 5); w.connect(f2);
    [s, w].forEach((o) => { glide(o.frequency, notes, t, d); vib.connect(o.detune); });
    [s, w, v].forEach((o) => { o.start(t); o.stop(t + d + 0.1); });
  }
  function sing(strength = 1, note = null) {
    if (!started || !ctx || ctx.state !== 'running' || live >= 4) return;
    let i = Number.isFinite(note) ? Math.abs(Math.floor(note)) % CALLS.length : Math.floor(Math.random() * CALLS.length);
    if (note === null && i === last) i = (i + 1) % CALLS.length;
    last = i; live++;
    const c = CALLS[i], t = ctx.currentTime + 0.03, s = Math.max(0.15, Math.min(1.5, Number(strength) || 1));
    const out = gain(0.95 * s, wet), dry = gain(0.4); out.connect(dry); dry.connect(bus);
    voice(c.low, t, c.d, 0.5, out, 1);
    voice(c.low.map((m) => m + 12), t + 0.12, c.d * 0.92, 0.42, out, 1.5) // the octave carries on small speakers;
    voice(c.high, t + c.d * 0.42, c.d * 0.62, 0.34, out, 2.1);
    const sg = gain(0, bus), sub = osc('sine', 36.7, sg); // sub swell on low D
    sg.gain.setValueAtTime(0, t); sg.gain.linearRampToValueAtTime(0.3 * s, t + c.d * 0.4); sg.gain.linearRampToValueAtTime(0, t + c.d);
    sub.start(t); sub.stop(t + c.d + 0.1);
    setTimeout(() => { live--; out.disconnect(); sg.disconnect(); }, (c.d + 0.6) * 1000);
  }
  function applyNight(tc) {
    padFilter.frequency.setTargetAtTime(750 - 380 * night, ctx.currentTime, tc);
    shimmer.gain.setTargetAtTime(night * 0.9, ctx.currentTime, tc);
  }
  function fade(v, sec) {
    const t = ctx.currentTime, g = master.gain;
    g.cancelScheduledValues(t); g.setValueAtTime(g.value, t); g.linearRampToValueAtTime(v, t + sec);
  }
  return {
    start() {
      try {
        if (!ctx) {
          const AC = globalThis.AudioContext || globalThis.webkitAudioContext;
          if (!AC) return;
          ctx = new AC(); build(); started = true; applyNight(0.1); fade(muted ? 0 : 0.5, 2.5);
        }
        if (ctx.state === 'suspended') ctx.resume().catch(() => {});
      } catch (e) { console.warn('audio unavailable', e); }
    },
    toggleMute() { muted = !muted; if (started) fade(muted ? 0 : 0.5, 0.4); return muted; },
    sing(strength, note) { try { sing(strength, note); } catch (e) { console.warn('sing failed', e); } },
    setNight(v) { const n = Math.max(0, Math.min(1, +v || 0)); if (Math.abs(n - night) < 0.004) return; night = n; if (started) applyNight(1.2); },
    get started() { return started; },
    get muted() { return muted; },
    get destination() { return stream ? stream.stream : null; },
  };
}
