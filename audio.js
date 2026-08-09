/* Ottex – Audio-Engine (Web Audio API)
 * Erzeugt einen eingängigen Chiptune-Jingle in zwei Arrangements
 * (Otter = verspielt, T-Rex = schwer/basslastig) sowie alle Soundeffekte.
 * Kein externes Audio-File nötig – alles wird synthetisiert.
 */
const Sound = (function () {
  let ctx = null;
  let master = null;      // Gesamtlautstärke (auch für Stummschaltung)
  let musicGain = null;   // nur Musik
  let noiseBuf = null;
  let muted = false;
  let playing = false;
  let schedTimer = null;
  let step = 0;
  let nextTime = 0;
  let mode = 'otter';

  // --- Melodie (C-Dur-Pentatonik, 16 Achtel-Schritte) ---
  const BPM = 144;
  const stepDur = 60 / BPM / 2; // Achtelnote
  const C5 = 523.25, D5 = 587.33, E5 = 659.25, G5 = 783.99, A5 = 880.0, C6 = 1046.5;
  const MEL = [C5, E5, G5, E5,  A5, G5, E5, D5,  C5, E5, G5, C6,  A5, G5, E5, null];
  // Bass-Grundtöne (I–vi–IV–V), je einer pro Takt (4 Schritte)
  const BASS = [130.81, 110.0, 87.31, 98.0]; // C3, A2, F2, G2

  function init() {
    if (ctx) { if (ctx.state === 'suspended') ctx.resume(); return; }
    ctx = new (window.AudioContext || window.webkitAudioContext)();
    master = ctx.createGain();
    master.gain.value = muted ? 0 : 0.85;
    master.connect(ctx.destination);
    musicGain = ctx.createGain();
    musicGain.gain.value = 0.5;
    musicGain.connect(master);
  }

  function getNoise() {
    if (noiseBuf) return noiseBuf;
    const len = ctx.sampleRate;
    noiseBuf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    return noiseBuf;
  }

  function tone(freq, time, dur, type, gainVal, dest) {
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = type;
    o.frequency.value = freq;
    g.gain.setValueAtTime(0.0001, time);
    g.gain.linearRampToValueAtTime(gainVal, time + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, time + dur);
    o.connect(g).connect(dest || musicGain);
    o.start(time);
    o.stop(time + dur + 0.02);
  }

  function noiseBurst(time, dur, gainVal, hz, dest) {
    const src = ctx.createBufferSource();
    src.buffer = getNoise();
    const f = ctx.createBiquadFilter();
    f.type = 'highpass';
    f.frequency.value = hz || 4000;
    const g = ctx.createGain();
    g.gain.setValueAtTime(gainVal, time);
    g.gain.exponentialRampToValueAtTime(0.0001, time + dur);
    src.connect(f).connect(g).connect(dest || master);
    src.start(time);
    src.stop(time + dur + 0.05);
  }

  function scheduleStep(s, time) {
    const f = MEL[s];
    if (f) {
      tone(f, time, stepDur * 0.9, 'triangle', 0.33);
      if (mode === 'trex') tone(f / 2, time, stepDur * 0.9, 'sawtooth', 0.11); // Oktave tiefer
    }
    if (s % 4 === 0) {
      const root = BASS[(s / 4) % 4];
      if (mode === 'trex') {
        tone(root, time, stepDur * 3.6, 'sawtooth', 0.30);
        tone(root * 1.5, time, stepDur * 3.6, 'square', 0.05);
      } else {
        tone(root, time, stepDur * 3.6, 'sine', 0.16);
      }
    }
    if (mode === 'trex' && s % 2 === 1) noiseBurst(time, 0.03, 0.05, 7000, musicGain); // Hi-Hat
  }

  function scheduler() {
    if (!playing || !ctx) return;
    while (nextTime < ctx.currentTime + 0.15) {
      scheduleStep(step, nextTime);
      nextTime += stepDur;
      step = (step + 1) % MEL.length;
    }
  }

  function startMusic() {
    if (!ctx || playing) return;
    playing = true;
    step = 0;
    nextTime = ctx.currentTime + 0.1;
    schedTimer = setInterval(scheduler, 25);
  }

  function stopMusic() {
    playing = false;
    if (schedTimer) { clearInterval(schedTimer); schedTimer = null; }
  }

  function setMode(m) {
    mode = m;
    if (musicGain) musicGain.gain.setTargetAtTime(m === 'trex' ? 0.6 : 0.5, ctx.currentTime, 0.1);
  }

  // --- Soundeffekte ---
  function blip() { // Fisch
    if (!ctx || muted) return;
    const t = ctx.currentTime;
    tone(880, t, 0.08, 'square', 0.22, master);
    tone(1320, t + 0.04, 0.09, 'square', 0.18, master);
  }
  function chomp() { // Jäger gefressen
    if (!ctx || muted) return;
    const t = ctx.currentTime;
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.type = 'square';
    o.frequency.setValueAtTime(180, t);
    o.frequency.exponentialRampToValueAtTime(55, t + 0.12);
    g.gain.setValueAtTime(0.3, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.14);
    o.connect(g).connect(master);
    o.start(t); o.stop(t + 0.16);
    noiseBurst(t, 0.08, 0.15, 700);
  }
  function roar() { // Verwandlung in T-Rex
    if (!ctx || muted) return;
    const t = ctx.currentTime;
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.type = 'sawtooth';
    o.frequency.setValueAtTime(240, t);
    o.frequency.exponentialRampToValueAtTime(55, t + 0.6);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(0.5, t + 0.05);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.7);
    o.connect(g).connect(master);
    o.start(t); o.stop(t + 0.75);
    noiseBurst(t, 0.5, 0.22, 250);
  }
  function revert() { // Zurück zum Otter
    if (!ctx || muted) return;
    const t = ctx.currentTime;
    [523, 659, 784, 1047].forEach((f, i) => tone(f, t + i * 0.08, 0.18, 'triangle', 0.26, master));
  }
  function gameover() {
    if (!ctx || muted) return;
    const t = ctx.currentTime;
    [523, 440, 349, 262].forEach((f, i) => tone(f, t + i * 0.13, 0.32, 'triangle', 0.3, master));
  }
  function power() { // Power-Up eingesammelt
    if (!ctx || muted) return;
    const t = ctx.currentTime;
    [523, 659, 784, 1047, 1319].forEach((f, i) => tone(f, t + i * 0.06, 0.16, 'triangle', 0.24, master));
  }
  function combo(n) { // Kombo-Blip, Tonhöhe steigt mit der Kombo
    if (!ctx || muted) return;
    const t = ctx.currentTime;
    const f = 640 * Math.pow(1.06, Math.min(14, n));
    tone(f, t, 0.09, 'square', 0.18, master);
  }
  function shrink() { // Häutung / kleiner werden
    if (!ctx || muted) return;
    const t = ctx.currentTime;
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.type = 'triangle';
    o.frequency.setValueAtTime(900, t);
    o.frequency.exponentialRampToValueAtTime(300, t + 0.25);
    g.gain.setValueAtTime(0.22, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.28);
    o.connect(g).connect(master); o.start(t); o.stop(t + 0.3);
  }

  function toggleMute() {
    muted = !muted;
    if (master) master.gain.setTargetAtTime(muted ? 0 : 0.85, ctx.currentTime, 0.05);
    return muted;
  }

  return {
    init, startMusic, stopMusic, setMode,
    blip, chomp, roar, revert, gameover, power, combo, shrink, toggleMute,
    get muted() { return muted; }
  };
})();
