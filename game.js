/* Ottex – Hauptspiel
 * Snake-Verwandter mit weicher Gleit-Bewegung: Otter sammelt Fische und wächst,
 * verwandelt sich per Ei in einen Otter-T-Rex, frisst Jäger und wird zurückverwandelt.
 */
(function () {
  'use strict';

  // ---------------------------------------------------------------- Canvas
  const canvas = document.getElementById('game');
  const ctx = canvas.getContext('2d');
  let W = 0, H = 0, DPR = 1;

  function resize() {
    DPR = window.devicePixelRatio || 1;
    W = window.innerWidth;
    H = window.innerHeight;
    canvas.width = Math.floor(W * DPR);
    canvas.height = Math.floor(H * DPR);
    canvas.style.width = W + 'px';
    canvas.style.height = H + 'px';
    ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
    buildBubbles();
  }
  window.addEventListener('resize', resize);

  // ---------------------------------------------------------------- Config
  const CFG = {
    FISH_TO_EGG: 10,
    HUNTERS_TO_REVERT: 5,
    RUSH_TIME: 20,          // Sekunden T-Rex-Rausch
    RUSH_BONUS: 3,          // Sekunden pro gefressenem Jäger
    MAX_FISH: 4,
    MAX_HUNTERS: 5,
    HUNTER_SPAWN: 1.5,      // Sekunden zwischen Jäger-Spawns
    HUNTER_SPEED: 95,
    BASE_SPEED: 190,        // px/s
    SPEED_PER_CYCLE: 12,
    TURN_RATE: 3.4,         // rad/s (Lenkgeschwindigkeit beim Gedrückthalten)
    BOOST: 1.5,             // Tempo-Faktor beim Beschleunigen (▲ / W)
    BRAKE: 0.55,            // Tempo-Faktor beim Bremsen (▼ / S)
    STICK_RADIUS: 72,       // Radius des virtuellen Joysticks (px)
    HUNTER_GRACE: 0.8,      // Sekunden Schonzeit: frisch gespawnter Jäger tötet den Körper nicht
    SEG_SPACING: 14,
    TRAIL_STEP: 4,
    START_SEGMENTS: 6,
    GROW_PER_FISH: 2,
    // Kombo
    COMBO_WINDOW: 2.5,      // Sekunden bis die Kombo verfällt
    COMBO_MAX: 5,           // maximaler Multiplikator (volle Kombo schrumpft den Otter um 5 Fische)
    // Power-Ups
    POWERUP_INTERVAL: 13,   // Sekunden zwischen Power-Up-Spawns
    SHIELD_TIME: 8,         // Kugelfisch: Schutzschild-Dauer
    SLOWMO_TIME: 5,         // Seestern: Zeitlupe-Dauer
    SLOWMO_FACTOR: 0.5,     // Tempo-Faktor in Zeitlupe
    MAGNET_TIME: 7,         // Muschel: Magnet-Dauer
    MAGNET_PULL: 300,       // px/s, mit der Fische angezogen werden
    GOLD_POINTS: 60,        // Goldfisch: Bonuspunkte
    OTTER: { head: 16, body: 12, color: '#8a5a2b', color2: '#a9713b', belly: '#ecd3ac' },
    TREX:  { head: 25, body: 18, color: '#3f9f52', color2: '#57b869', belly: '#d3eccf' },
    // Umgebungen (Fluss -> See -> Ozean)
    ENVIRONMENTS: [
      { name: 'Fluss', top: '#2f9fce', bottom: '#136a4a', trexTop: '#1f7a5a', trexBottom: '#0a3a2e' },
      { name: 'See',   top: '#1f7fbf', bottom: '#0a3a66', trexTop: '#0f5a86', trexBottom: '#062a4a' },
      { name: 'Ozean', top: '#134a86', bottom: '#03122e', trexTop: '#0a2f5a', trexBottom: '#02101f' }
    ]
  };

  const STATE = { START: 'start', PLAY: 'play', OVER: 'over', PAUSE: 'pause' };
  const MODE = { OTTER: 'otter', TREX: 'trex' };

  // ---------------------------------------------------------------- State
  let state = STATE.START;
  let mode = MODE.OTTER;
  let otter = null, trail = [], fish = [], egg = null, hunters = [], particles = [], bodyPoints = [];
  let powerups = [];
  let score = 0, fishCount = 0, hunterCount = 0, rushTimer = 0, speed = CFG.BASE_SPEED, cycle = 0;
  let hunterSpawnTimer = 0, powerupTimer = 0;
  let shieldTimer = 0, slowmoTimer = 0, magnetTimer = 0;
  let comboCount = 0, comboTimer = 0;
  let envIndex = 0, envBannerTimer = 0, bannerText = '';
  let isTouch = false;
  let controlMode = localStorage.getItem('ottex_control') || 'turn'; // 'turn' | 'joystick' | 'follow'
  const stick = { active: false, baseX: 0, baseY: 0, angle: 0, mag: 0 };
  const pointer = { x: 0, y: 0, active: false };
  let shakeTime = 0, shakeDur = 0, shakeMag = 0;
  let T = 0; // Animationszeit
  let highscore = +(localStorage.getItem('ottex_highscore') || 0);
  let scores = [];
  try { scores = JSON.parse(localStorage.getItem('ottex_scores') || '[]'); } catch (e) { scores = []; }
  if (scores[0] && scores[0].score > highscore) highscore = scores[0].score;
  let playerName = localStorage.getItem('ottex_name') || '';
  let names = [];
  try { names = JSON.parse(localStorage.getItem('ottex_names') || '[]'); } catch (e) { names = []; }
  let pb = {};
  try { pb = JSON.parse(localStorage.getItem('ottex_pb') || '{}'); } catch (e) { pb = {}; }
  let autopilot = localStorage.getItem('ottex_cheat') === '1';
  let cheatUsedThisRun = false;
  let apStuckT = 0, apRot = 0, apLastScore = 0; // Anti-Festfahr-/Orbit-Erkennung für den Autopilot

  // ---------------------------------------------------------------- Helpers
  const rand = (a, b) => a + Math.random() * (b - a);
  const dist2 = (a, b) => { const dx = a.x - b.x, dy = a.y - b.y; return dx * dx + dy * dy; };
  const dist = (a, b) => Math.sqrt(dist2(a, b));

  // Wrap-around (Snake-Wände) + toroidale Distanzen
  const wrap = (v, M) => ((v % M) + M) % M;
  function headWrapped() { return { x: wrap(otter.x, W), y: wrap(otter.y, H) }; }
  function tdelta(a, b, M) { let d = a - b; if (d > M / 2) d -= M; else if (d < -M / 2) d += M; return d; }
  function tdist2(ax, ay, bx, by) { const dx = tdelta(ax, bx, W), dy = tdelta(ay, by, H); return dx * dx + dy * dy; }

  // Winkel cur schrittweise Richtung target drehen (kürzester Weg)
  function turnToward(cur, target, maxStep) {
    let d = target - cur;
    while (d > Math.PI) d -= Math.PI * 2;
    while (d < -Math.PI) d += Math.PI * 2;
    if (Math.abs(d) <= maxStep) return target;
    return cur + Math.sign(d) * maxStep;
  }

  function conf() { return mode === MODE.TREX ? CFG.TREX : CFG.OTTER; }

  function shake(dur, mag) { shakeTime = dur; shakeDur = dur; shakeMag = mag; }

  // ---------------------------------------------------------------- Spawning
  // Freie Position (toroidaler Abstand zum Kopf; optional zum ganzen Körper)
  function freePos(margin, clear, avoidBody) {
    const head = otter ? headWrapped() : null;
    let p, tries = 0;
    do {
      p = { x: rand(margin, W - margin), y: rand(margin, H - margin) };
      tries++;
      if (!head) return p;
      let ok = tdist2(p.x, p.y, head.x, head.y) >= clear * clear;
      if (ok && avoidBody) {
        for (const bp of bodyPoints) {
          if (tdist2(p.x, p.y, wrap(bp.x, W), wrap(bp.y, H)) < clear * clear) { ok = false; break; }
        }
      }
      if (ok) return p;
    } while (tries < 40);
    return p;
  }

  function spawnFish() {
    const p = freePos(50, 130);
    fish.push({ x: p.x, y: p.y, phase: rand(0, Math.PI * 2), dir: Math.random() < 0.5 ? -1 : 1 });
  }

  function spawnEgg() {
    const p = freePos(70, 160);
    egg = { x: p.x, y: p.y, r: 16, phase: 0 };
  }

  function spawnHunter() {
    const p = freePos(60, 120, true); // nicht im Otter-Körper spawnen
    hunters.push({ x: p.x, y: p.y, r: 14, angle: rand(0, Math.PI * 2), retime: rand(0.4, 1.2), grace: CFG.HUNTER_GRACE });
  }

  function spawnPowerup() {
    // Im Otter-Modus alle 4, im T-Rex-Modus nur die kampf-nützlichen
    const types = mode === MODE.TREX ? ['shield', 'slow'] : ['gold', 'shield', 'slow', 'magnet'];
    const type = types[Math.floor(Math.random() * types.length)];
    const p = freePos(60, 140, mode === MODE.TREX);
    powerups.push({ type: type, x: p.x, y: p.y, phase: rand(0, Math.PI * 2), r: 16 });
  }

  function applyPowerup(type, p) {
    spawnParticles(p.x, p.y, '#ffffff', 16);
    Sound.power();
    if (type === 'gold') {
      addFishScore(CFG.GOLD_POINTS);
      otter.segCount += CFG.GROW_PER_FISH;
      if (mode === MODE.OTTER && fishCount < CFG.FISH_TO_EGG) {
        fishCount++;
        if (fishCount >= CFG.FISH_TO_EGG) { fish = []; spawnEgg(); }
      }
    } else if (type === 'shield') { shieldTimer = CFG.SHIELD_TIME; }
    else if (type === 'slow') { slowmoTimer = CFG.SLOWMO_TIME; }
    else if (type === 'magnet') { magnetTimer = CFG.MAGNET_TIME; }
  }

  // Kombo-Punkte: baut Multiplikator auf, wenn schnell hintereinander gefressen wird
  function addFishScore(base) {
    if (comboTimer > 0) comboCount++; else comboCount = 1;
    comboTimer = CFG.COMBO_WINDOW;
    const mult = Math.min(CFG.COMBO_MAX, comboCount);
    score += base * mult;
    if (comboCount >= 2) Sound.combo(comboCount);
    if (comboCount % CFG.COMBO_MAX === 0) shrinkOtter(); // volle ×5-Kombo -> häuten
  }

  // Volle ×5-Kombo: Otter schrumpft um genau diese 5 Fische (netto kein Wachstum -> zieht das Spiel in die Länge)
  function shrinkOtter() {
    if (!otter) return;
    const drop = CFG.COMBO_MAX * CFG.GROW_PER_FISH; // Wachstum von 5 Fischen rückgängig machen
    if (otter.segCount <= CFG.START_SEGMENTS) return;
    otter.segCount = Math.max(CFG.START_SEGMENTS, otter.segCount - drop);
    const hp = headWrapped();
    spawnParticles(hp.x, hp.y, '#bff0ff', 24);
    bannerText = '🌀 Schlank & flink!'; envBannerTimer = 1.5;
    shake(0.2, 7);
    Sound.shrink();
  }

  function spawnParticles(x, y, color, n) {
    for (let i = 0; i < n; i++) {
      const a = rand(0, Math.PI * 2), s = rand(30, 160);
      particles.push({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s - 20, life: rand(0.4, 0.9), max: 0.9, color, size: rand(2, 5) });
    }
  }

  // ---------------------------------------------------------------- Trail / Körper
  function pointAtDistance(target) {
    let prev = otter, acc = 0;
    for (let i = 0; i < trail.length; i++) {
      const p = trail[i];
      const d = Math.hypot(p.x - prev.x, p.y - prev.y);
      if (acc + d >= target) {
        const t = (target - acc) / (d || 1);
        return { x: prev.x + (p.x - prev.x) * t, y: prev.y + (p.y - prev.y) * t };
      }
      acc += d;
      prev = p;
    }
    return { x: prev.x, y: prev.y };
  }

  function computeBody() {
    const pts = [];
    for (let i = 0; i < otter.segCount; i++) pts.push(pointAtDistance((i + 1) * CFG.SEG_SPACING));
    return pts;
  }

  // ---------------------------------------------------------------- Game flow
  function resetGame() {
    cycle = 0;
    speed = CFG.BASE_SPEED;
    mode = MODE.OTTER;
    score = 0; fishCount = 0; hunterCount = 0; rushTimer = 0;
    otter = { x: W / 2, y: H / 2, angle: 0, segCount: CFG.START_SEGMENTS };
    trail = [{ x: otter.x, y: otter.y }];
    fish = []; egg = null; hunters = []; particles = []; powerups = [];
    hunterSpawnTimer = 0; powerupTimer = CFG.POWERUP_INTERVAL;
    shieldTimer = 0; slowmoTimer = 0; magnetTimer = 0;
    comboCount = 0; comboTimer = 0;
    cheatUsedThisRun = false; apStuckT = 0; apRot = 0; apLastScore = 0;
    envIndex = 0; envBannerTimer = 0; bannerText = '';
    shakeTime = 0;
    for (let i = 0; i < CFG.MAX_FISH; i++) spawnFish();
    bodyPoints = computeBody();
  }

  function toTrex() {
    mode = MODE.TREX;
    hunterCount = 0;
    rushTimer = CFG.RUSH_TIME;
    egg = null; fish = []; hunters = []; hunterSpawnTimer = 0.3;
    powerups = []; powerupTimer = CFG.POWERUP_INTERVAL * 0.6;
    const hp = headWrapped();
    spawnParticles(hp.x, hp.y, '#ffcf4d', 34);
    shake(0.5, 15);
    Sound.roar();
    Sound.setMode('trex');
  }

  function toOtter(bonus) {
    mode = MODE.OTTER;
    fishCount = 0;
    if (bonus) score += 250;
    cycle++;
    speed += CFG.SPEED_PER_CYCLE;
    hunters = []; rushTimer = 0;
    powerups = []; powerupTimer = CFG.POWERUP_INTERVAL;
    const newEnv = Math.min(cycle, CFG.ENVIRONMENTS.length - 1);
    if (newEnv !== envIndex) { envIndex = newEnv; bannerText = '🌊 ' + CFG.ENVIRONMENTS[envIndex].name; envBannerTimer = 2.6; }
    const hp = headWrapped();
    spawnParticles(hp.x, hp.y, '#8ad6ff', 26);
    shake(0.35, 10);
    Sound.revert();
    Sound.setMode('otter');
    for (let i = 0; i < CFG.MAX_FISH; i++) spawnFish();
  }

  function gameOver() {
    if (state !== STATE.PLAY) return;
    state = STATE.OVER;
    if (score > highscore) { highscore = score; localStorage.setItem('ottex_highscore', highscore); }
    Sound.stopMusic();
    Sound.gameover();
    shake(0.4, 16);
    const hp = headWrapped();
    spawnParticles(hp.x, hp.y, '#ff6b6b', 30);
    showOver();
  }

  // ---------------------------------------------------------------- Autopilot (Cheat)
  function apNearest(head, groups) {
    let best = null, bd = Infinity;
    for (const g of groups) { if (!g) continue; for (const it of g) { const d = tdist2(head.x, head.y, it.x, it.y); if (d < bd) { bd = d; best = it; } } }
    return best;
  }
  function autopilotDesired() {
    const head = headWrapped();
    let target;
    if (mode === MODE.OTTER) target = egg ? egg : apNearest(head, [fish, powerups]);
    else target = apNearest(head, [hunters, powerups]);
    if (!target) return otter.angle; // kein Ziel -> geradeaus weiter
    return Math.atan2(tdelta(target.y, head.y, H), tdelta(target.x, head.x, W));
  }
  // Abstand zum eigenen Körper entlang einer Richtung (Vorausschau)
  function headingClearance(theta) {
    const skip = Math.ceil((conf().head * 2) / CFG.SEG_SPACING) + 3;
    const look = 80, steps = 6;
    let minC = Infinity;
    for (let s = 1; s <= steps; s++) {
      const d = look * s / steps;
      const px = otter.x + Math.cos(theta) * d, py = otter.y + Math.sin(theta) * d;
      for (let i = skip; i < bodyPoints.length; i++) {
        const dx = px - bodyPoints[i].x, dy = py - bodyPoints[i].y;
        const c = dx * dx + dy * dy;
        if (c < minC) minC = c;
      }
    }
    return Math.sqrt(minC);
  }
  // Wählt eine Richtung nahe der Wunschrichtung. „Frei genug" (cap) reicht,
  // sonst umkreist der lange Otter sein Ziel.
  function chooseSafeHeading(desired) {
    const cap = 42, pen = 9;
    // Wenn schon > halbe Umdrehung in eine Richtung gedreht wurde: Weiterdrehen dorthin bestrafen
    const antiSign = Math.abs(apRot) > Math.PI ? Math.sign(apRot) : 0;
    const offs = [0, 0.15, -0.15, 0.3, -0.3, 0.5, -0.5, 0.75, -0.75, 1.05, -1.05, 1.4, -1.4, 1.9, -1.9, 2.5, -2.5, Math.PI];
    let best = desired, bestScore = -Infinity;
    for (const o of offs) {
      const th = desired + o;
      const clr = Math.min(headingClearance(th), cap);
      let score = clr - Math.abs(o) * pen;
      if (antiSign) {
        let dd = th - otter.angle; while (dd > Math.PI) dd -= Math.PI * 2; while (dd < -Math.PI) dd += Math.PI * 2;
        if (Math.sign(dd) === antiSign) score -= 16; // nicht weiter im Kreis drehen
      }
      if (score > bestScore) { bestScore = score; best = th; }
    }
    return best;
  }
  // Ausbruch aus einem Orbit: Richtung mit dem meisten Freiraum (leicht Richtung Ziel)
  function bestOpenHeading() {
    const desired = autopilotDesired();
    let bestTh = otter.angle, bestScore = -Infinity;
    for (let k = 0; k < 24; k++) {
      const th = otter.angle + (k / 24) * Math.PI * 2;
      const clr = Math.min(headingClearance(th), 120);
      let dd = th - desired; while (dd > Math.PI) dd -= Math.PI * 2; while (dd < -Math.PI) dd += Math.PI * 2;
      const score = clr - Math.abs(dd) * 6; // v.a. Freiraum, leichte Vorliebe Richtung Ziel
      if (score > bestScore) { bestScore = score; bestTh = th; }
    }
    return bestTh;
  }

  // ---------------------------------------------------------------- Update
  function update(dt) {
    const c = conf();
    const headR = c.head, bodyR = c.body;

    // Zeitlupe (Seestern): skaliert die Spielzeit. Effekt-Timer laufen in Echtzeit.
    const gdt = dt * (slowmoTimer > 0 ? CFG.SLOWMO_FACTOR : 1);
    if (shieldTimer > 0) shieldTimer -= dt;
    if (slowmoTimer > 0) slowmoTimer -= dt;
    if (magnetTimer > 0) magnetTimer -= dt;
    if (comboTimer > 0) comboTimer -= dt; else comboCount = 0;
    if (envBannerTimer > 0) envBannerTimer -= dt;

    // Lenken je nach Steuerungsmodus (Autopilot überschreibt, wenn aktiv)
    let spd = speed;
    if (autopilot) {
      cheatUsedThisRun = true; // Lauf zählt nicht mehr für Highscore
      const orbiting = apStuckT > 4 || Math.abs(apRot) > 2.6 * Math.PI; // ~1,75 Umdrehungen ohne Fressen
      const desired = orbiting ? bestOpenHeading() : autopilotDesired();
      const prev = otter.angle;
      otter.angle = turnToward(otter.angle, chooseSafeHeading(desired), CFG.TURN_RATE * gdt);
      let d = otter.angle - prev; while (d > Math.PI) d -= Math.PI * 2; while (d < -Math.PI) d += Math.PI * 2;
      apRot += d;
    } else if (controlMode === 'turn') {
      // 2 Tasten: gedrückt halten dreht stufenlos
      if (keys.left) otter.angle -= CFG.TURN_RATE * gdt;
      if (keys.right) otter.angle += CFG.TURN_RATE * gdt;
      if (keys.up) spd *= CFG.BOOST;
      if (keys.down) spd *= CFG.BRAKE;
    } else {
      // Joystick / Folgen: Zielrichtung bestimmen, weich dorthin drehen
      let desired = null;
      if (controlMode === 'joystick') {
        if (stick.active && stick.mag > 0.15) desired = stick.angle;
      } else { // follow
        if (pointer.active) { const hp = headWrapped(); desired = Math.atan2(pointer.y - hp.y, pointer.x - hp.x); }
      }
      if (desired === null) { // Tastatur-Fallback (8 Richtungen)
        const dx = (keys.right ? 1 : 0) - (keys.left ? 1 : 0);
        const dy = (keys.down ? 1 : 0) - (keys.up ? 1 : 0);
        if (dx || dy) desired = Math.atan2(dy, dx);
      }
      if (desired !== null) otter.angle = turnToward(otter.angle, desired, CFG.TURN_RATE * gdt);
      if (controlMode === 'joystick' && stick.active) spd = speed * (0.7 + 0.6 * stick.mag);
    }

    // Kopf bewegen (keine Wände – Wrap-around passiert bei Anzeige & Kollision)
    otter.x += Math.cos(otter.angle) * spd * gdt;
    otter.y += Math.sin(otter.angle) * spd * gdt;

    // Trail pflegen
    const last = trail[0];
    if (!last || Math.hypot(otter.x - last.x, otter.y - last.y) >= CFG.TRAIL_STEP) {
      trail.unshift({ x: otter.x, y: otter.y });
    }
    const maxPts = Math.ceil(((otter.segCount + 1) * CFG.SEG_SPACING) / CFG.TRAIL_STEP) + 8;
    if (trail.length > maxPts) trail.length = maxPts;

    bodyPoints = computeBody();
    const head = headWrapped();

    if (mode === MODE.OTTER) {
      // Magnet (Muschel): zieht Fische zum Kopf
      if (magnetTimer > 0) {
        for (const f of fish) {
          const mdx = tdelta(head.x, f.x, W), mdy = tdelta(head.y, f.y, H);
          const md = Math.hypot(mdx, mdy) || 1;
          f.x = wrap(f.x + (mdx / md) * CFG.MAGNET_PULL * gdt, W);
          f.y = wrap(f.y + (mdy / md) * CFG.MAGNET_PULL * gdt, H);
        }
      }
      // Fische fressen (max. einer pro Frame)
      for (let i = 0; i < fish.length; i++) {
        if (tdist2(head.x, head.y, fish[i].x, fish[i].y) < (headR + 9) * (headR + 9)) {
          const f = fish[i]; fish.splice(i, 1);
          addFishScore(10);
          otter.segCount += CFG.GROW_PER_FISH;
          spawnParticles(f.x, f.y, '#bfeaff', 9);
          Sound.blip();
          if (fishCount < CFG.FISH_TO_EGG) {
            fishCount++;
            if (fishCount >= CFG.FISH_TO_EGG) { fish = []; spawnEgg(); }
            else spawnFish();
          } else spawnFish();
          break;
        }
      }
      // Fischwackeln
      for (const f of fish) f.phase += gdt * 3;
      // Ei fressen -> Verwandlung
      if (egg) {
        egg.phase += gdt * 4;
        if (tdist2(head.x, head.y, egg.x, egg.y) < (headR + egg.r) * (headR + egg.r)) toTrex();
      }
    } else { // TREX
      rushTimer -= gdt;
      // Jäger spawnen
      hunterSpawnTimer -= gdt;
      if (hunters.length < CFG.MAX_HUNTERS && hunterSpawnTimer <= 0) {
        spawnHunter();
        hunterSpawnTimer = CFG.HUNTER_SPAWN;
      }
      // Jäger bewegen (umherwandern + an Wänden abprallen); Schonzeit runterzählen
      for (const h of hunters) {
        if (h.grace > 0) h.grace -= dt;
        h.retime -= gdt;
        if (h.retime <= 0) { h.angle += rand(-1.4, 1.4); h.retime = rand(0.5, 1.3); }
        h.x += Math.cos(h.angle) * CFG.HUNTER_SPEED * gdt;
        h.y += Math.sin(h.angle) * CFG.HUNTER_SPEED * gdt;
        if (h.x < h.r) { h.x = h.r; h.angle = Math.PI - h.angle; }
        if (h.x > W - h.r) { h.x = W - h.r; h.angle = Math.PI - h.angle; }
        if (h.y < h.r) { h.y = h.r; h.angle = -h.angle; }
        if (h.y > H - h.r) { h.y = H - h.r; h.angle = -h.angle; }
      }
      // Jäger mit dem Kopf fressen
      for (let i = hunters.length - 1; i >= 0; i--) {
        if (tdist2(head.x, head.y, hunters[i].x, hunters[i].y) < (headR + hunters[i].r) * (headR + hunters[i].r)) {
          const h = hunters[i]; hunters.splice(i, 1);
          hunterCount++;
          score += 50;
          rushTimer = Math.min(CFG.RUSH_TIME, rushTimer + CFG.RUSH_BONUS);
          spawnParticles(h.x, h.y, '#ffd36b', 12);
          Sound.chomp();
          if (hunterCount >= CFG.HUNTERS_TO_REVERT) { toOtter(true); break; }
        }
      }
      // Jäger berührt Körper: mit Stachel-Schild gehen sie kaputt, sonst Game Over (nach Schonzeit)
      {
        const skip = Math.ceil((headR * 2) / CFG.SEG_SPACING) + 2;
        for (let hi = hunters.length - 1; hi >= 0; hi--) {
          const h = hunters[hi];
          if (h.grace > 0) continue;
          let touch = false;
          for (let i = skip; i < bodyPoints.length; i++) {
            if (tdist2(h.x, h.y, wrap(bodyPoints[i].x, W), wrap(bodyPoints[i].y, H)) < (bodyR + h.r * 0.7) * (bodyR + h.r * 0.7)) { touch = true; break; }
          }
          if (!touch) continue;
          if (shieldTimer > 0) {
            // Stachel-Schild: Jäger wird zerstört (zählt wie gefressen)
            hunters.splice(hi, 1);
            hunterCount++;
            score += 50;
            rushTimer = Math.min(CFG.RUSH_TIME, rushTimer + CFG.RUSH_BONUS);
            spawnParticles(h.x, h.y, '#8fe3ff', 16);
            Sound.chomp();
            if (hunterCount >= CFG.HUNTERS_TO_REVERT) { toOtter(true); break; }
          } else {
            gameOver(); break;
          }
        }
      }
      // Rausch abgelaufen -> zurück ohne Bonus
      if (state === STATE.PLAY && rushTimer <= 0) toOtter(false);
    }

    // Power-Ups: spawnen (in beiden Modi) und einsammeln
    powerupTimer -= gdt;
    if (powerups.length === 0 && powerupTimer <= 0) { spawnPowerup(); powerupTimer = CFG.POWERUP_INTERVAL; }
    for (let i = powerups.length - 1; i >= 0; i--) {
      powerups[i].phase += dt * 3;
      if (tdist2(head.x, head.y, powerups[i].x, powerups[i].y) < (headR + powerups[i].r) * (headR + powerups[i].r)) {
        applyPowerup(powerups[i].type, powerups[i]);
        powerups.splice(i, 1);
      }
    }

    // Selbstkollision (in beiden Modi) – Schild schützt
    if (state === STATE.PLAY && shieldTimer <= 0) {
      const skip = Math.ceil((headR * 2) / CFG.SEG_SPACING) + 3;
      const cr = bodyR * 0.8;
      for (let i = skip; i < bodyPoints.length; i++) {
        if (dist2(otter, bodyPoints[i]) < cr * cr) { gameOver(); break; }
      }
    }

    // Autopilot: Fortschritt/Orbit überwachen
    if (autopilot) {
      if (score !== apLastScore) { apStuckT = 0; apRot = 0; apLastScore = score; } // gefressen -> alles zurück
      else {
        apStuckT += dt;
        // sobald wieder freies Wasser voraus liegt, gilt der Orbit als aufgelöst
        if ((apStuckT > 4 || Math.abs(apRot) > 2.6 * Math.PI) && headingClearance(otter.angle) > 95) { apStuckT = 0; apRot = 0; }
      }
    } else { apStuckT = 0; apRot = 0; apLastScore = score; }

    // Partikel
    for (let i = particles.length - 1; i >= 0; i--) {
      const p = particles[i];
      p.x += p.vx * gdt; p.y += p.vy * gdt; p.vy -= 30 * gdt; p.life -= gdt;
      if (p.life <= 0) particles.splice(i, 1);
    }

    if (shakeTime > 0) shakeTime -= dt;
  }

  // ---------------------------------------------------------------- Rendering
  let bubbles = [];
  function buildBubbles() {
    bubbles = [];
    const n = Math.round((W * H) / 45000);
    for (let i = 0; i < n; i++) {
      bubbles.push({ x: rand(0, W), y: rand(0, H), r: rand(2, 6), spd: rand(15, 45), phase: rand(0, Math.PI * 2) });
    }
  }

  function drawWater(dt) {
    const g = ctx.createLinearGradient(0, 0, 0, H);
    const env = CFG.ENVIRONMENTS[envIndex] || CFG.ENVIRONMENTS[0];
    const trex = mode === MODE.TREX && (state === STATE.PLAY || state === STATE.PAUSE);
    g.addColorStop(0, trex ? env.trexTop : env.top);
    g.addColorStop(1, trex ? env.trexBottom : env.bottom);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);

    // Lichtstrahlen
    ctx.save();
    ctx.globalAlpha = 0.05;
    ctx.fillStyle = '#ffffff';
    for (let i = 0; i < 4; i++) {
      const x = ((i * 260 + T * 12) % (W + 240)) - 120;
      ctx.beginPath();
      ctx.moveTo(x, 0); ctx.lineTo(x + 70, 0); ctx.lineTo(x + 160, H); ctx.lineTo(x + 90, H);
      ctx.closePath(); ctx.fill();
    }
    ctx.restore();

    // Blasen
    ctx.save();
    ctx.fillStyle = 'rgba(255,255,255,0.18)';
    for (const b of bubbles) {
      b.y -= b.spd * dt;
      b.x += Math.sin(T * 2 + b.phase) * 0.3;
      if (b.y < -10) { b.y = H + 10; b.x = rand(0, W); }
      ctx.beginPath(); ctx.arc(b.x, b.y, b.r, 0, Math.PI * 2); ctx.fill();
    }
    ctx.restore();
  }

  function blob(x, y, r, fill, stroke) {
    ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fillStyle = fill; ctx.fill();
    if (stroke) { ctx.lineWidth = 2; ctx.strokeStyle = stroke; ctx.stroke(); }
  }

  function drawFish(f) {
    const w = Math.sin(f.phase) * 3;
    ctx.save();
    ctx.translate(0, w);
    // Körper
    ctx.fillStyle = '#ff9f43';
    ctx.beginPath(); ctx.ellipse(0, 0, 11, 7, 0, 0, Math.PI * 2); ctx.fill();
    // Schwanz
    ctx.beginPath(); ctx.moveTo(-9, 0); ctx.lineTo(-17, -6); ctx.lineTo(-17, 6); ctx.closePath(); ctx.fill();
    // Auge
    blob(5, -2, 2.2, '#fff'); blob(5.6, -2, 1.1, '#222');
    ctx.restore();
  }

  function drawEgg(e) {
    const pulse = 1 + Math.sin(e.phase) * 0.06;
    ctx.save();
    ctx.scale(pulse, pulse);
    // Glühen
    ctx.globalAlpha = 0.35 + Math.sin(e.phase) * 0.15;
    blob(0, 0, e.r + 12, '#ffe89a');
    ctx.globalAlpha = 1;
    // Ei
    ctx.fillStyle = '#f6f0dc';
    ctx.beginPath(); ctx.ellipse(0, 0, e.r, e.r * 1.25, 0, 0, Math.PI * 2); ctx.fill();
    ctx.lineWidth = 2; ctx.strokeStyle = '#c9bd93'; ctx.stroke();
    // Flecken
    ctx.fillStyle = '#8fbf6b';
    blob(-4, -3, 3, '#8fbf6b'); blob(5, 4, 2.4, '#8fbf6b'); blob(2, -8, 2, '#8fbf6b');
    ctx.restore();
  }

  const GLOW = { gold: '#ffe07a', shield: '#8fe3ff', slow: '#bfe8a6', magnet: '#ffb3b3' };
  function drawPowerup(p) {
    const bob = Math.sin(p.phase) * 2;
    ctx.save();
    ctx.translate(0, bob);
    ctx.globalAlpha = 0.3 + Math.sin(p.phase) * 0.12;
    blob(0, 0, p.r + 10, GLOW[p.type]);
    ctx.globalAlpha = 1;
    if (p.type === 'gold') drawGoldFish();
    else if (p.type === 'shield') drawShieldIcon();
    else if (p.type === 'slow') drawSnail();
    else if (p.type === 'magnet') drawMagnet();
    ctx.restore();
  }
  function drawGoldFish() {
    ctx.fillStyle = '#ffcf33';
    ctx.beginPath(); ctx.ellipse(0, 0, 12, 8, 0, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.moveTo(-10, 0); ctx.lineTo(-19, -7); ctx.lineTo(-19, 7); ctx.closePath(); ctx.fill();
    ctx.lineWidth = 2; ctx.strokeStyle = '#dca000'; ctx.stroke();
    blob(5, -2, 2.3, '#fff'); blob(5.6, -2, 1.1, '#222');
    ctx.strokeStyle = 'rgba(255,255,255,0.85)'; ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.moveTo(-3, -4); ctx.lineTo(2, -6.5); ctx.stroke();
  }
  function drawShieldIcon() { // Schutzschild
    ctx.save();
    ctx.fillStyle = '#7fd8f5';
    ctx.strokeStyle = '#e8fbff'; ctx.lineWidth = 2.5; ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(0, -14); ctx.lineTo(12, -9); ctx.lineTo(12, 2);
    ctx.quadraticCurveTo(12, 12, 0, 16);
    ctx.quadraticCurveTo(-12, 12, -12, 2);
    ctx.lineTo(-12, -9); ctx.closePath();
    ctx.fill(); ctx.stroke();
    // Glanzhälfte
    ctx.fillStyle = 'rgba(255,255,255,0.32)';
    ctx.beginPath();
    ctx.moveTo(0, -14); ctx.lineTo(-12, -9); ctx.lineTo(-12, 2);
    ctx.quadraticCurveTo(-12, 12, 0, 16); ctx.closePath(); ctx.fill();
    // Häkchen
    ctx.strokeStyle = '#0e5a74'; ctx.lineWidth = 2.5; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    ctx.beginPath(); ctx.moveTo(-5, 0); ctx.lineTo(-1, 5); ctx.lineTo(6, -6); ctx.stroke();
    ctx.restore();
  }
  function drawSnail() { // Schnecke = Zeitlupe
    ctx.save();
    // Fuß/Körper
    ctx.fillStyle = '#cde6b0';
    ctx.beginPath(); ctx.ellipse(-2, 8, 15, 5, 0, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.ellipse(12, 4, 5, 6, 0, 0, Math.PI * 2); ctx.fill(); // Kopf
    // Fühler
    ctx.strokeStyle = '#a7cd86'; ctx.lineWidth = 1.6; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(13, 0); ctx.lineTo(16, -9); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(9, 0); ctx.lineTo(10, -8); ctx.stroke();
    blob(16, -9, 1.7, '#3a2416'); blob(10, -8, 1.7, '#3a2416');
    blob(13.5, 3, 1.3, '#333');
    // Haus
    ctx.fillStyle = '#e2a24a';
    ctx.beginPath(); ctx.arc(-3, -2, 11, 0, Math.PI * 2); ctx.fill();
    ctx.lineWidth = 2; ctx.strokeStyle = '#a86a24'; ctx.stroke();
    // Spirale
    ctx.beginPath();
    for (let a = 0; a < Math.PI * 5; a += 0.2) {
      const rr = 1 + a * 0.62, x = -3 + Math.cos(a) * rr, y = -2 + Math.sin(a) * rr;
      a === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y);
    }
    ctx.stroke();
    ctx.restore();
  }
  function drawMagnet() { // Hufeisenmagnet
    ctx.save();
    const w = 8, topY = -6, botY = 10;
    ctx.lineWidth = 7; ctx.lineJoin = 'round'; ctx.lineCap = 'butt';
    ctx.strokeStyle = '#d83a3a';
    ctx.beginPath();
    ctx.moveTo(-w, botY); ctx.lineTo(-w, topY);
    ctx.arc(0, topY, w, Math.PI, 2 * Math.PI, false);
    ctx.lineTo(w, botY); ctx.stroke();
    // Silberne Polkappen
    ctx.strokeStyle = '#cfd6dd';
    ctx.beginPath(); ctx.moveTo(-w, botY - 4); ctx.lineTo(-w, botY); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(w, botY - 4); ctx.lineTo(w, botY); ctx.stroke();
    // Funken
    ctx.strokeStyle = 'rgba(255,255,255,0.85)'; ctx.lineWidth = 1.6; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(-w, botY + 3); ctx.lineTo(-w - 4, botY + 6); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(w, botY + 3); ctx.lineTo(w + 4, botY + 6); ctx.stroke();
    ctx.restore();
  }

  function drawHunter(h) {
    ctx.save();
    ctx.rotate(h.angle);
    const dark = '#4f6b34', mid = '#5d7c3d';
    // Langer, verjüngter Schwanz (zuerst)
    ctx.fillStyle = mid;
    ctx.beginPath();
    ctx.moveTo(-14, -7); ctx.lineTo(-38, -3); ctx.lineTo(-46, 0); ctx.lineTo(-38, 3); ctx.lineTo(-14, 7);
    ctx.closePath(); ctx.fill();
    // Vier Beine, seitlich abgespreizt
    ctx.fillStyle = dark;
    [[0, 12, 0.5], [0, -12, -0.5], [-13, 13, 0.5], [-13, -13, -0.5]].forEach(([lx, ly, rot]) => {
      ctx.save(); ctx.translate(lx, ly); ctx.rotate(rot);
      ctx.beginPath(); ctx.ellipse(0, 0, 7, 3.5, 0, 0, Math.PI * 2); ctx.fill();
      ctx.restore();
    });
    // Körper
    ctx.fillStyle = mid;
    ctx.beginPath(); ctx.ellipse(-2, 0, 18, 11, 0, 0, Math.PI * 2); ctx.fill();
    ctx.lineWidth = 2; ctx.strokeStyle = dark; ctx.stroke();
    // Lange Schnauze
    ctx.fillStyle = mid;
    ctx.beginPath();
    ctx.moveTo(12, -7); ctx.lineTo(34, -5); ctx.quadraticCurveTo(39, 0, 34, 5); ctx.lineTo(12, 7);
    ctx.closePath(); ctx.fill();
    ctx.lineWidth = 1.5; ctx.strokeStyle = dark; ctx.stroke();
    // Zahnreihen oben und unten
    ctx.fillStyle = '#fff';
    for (let i = 0; i < 5; i++) {
      const tx = 15 + i * 4;
      ctx.beginPath(); ctx.moveTo(tx, -6); ctx.lineTo(tx + 2, -3); ctx.lineTo(tx + 4, -6); ctx.closePath(); ctx.fill();
      ctx.beginPath(); ctx.moveTo(tx, 6); ctx.lineTo(tx + 2, 3); ctx.lineTo(tx + 4, 6); ctx.closePath(); ctx.fill();
    }
    // Nüstern
    blob(35, -2.2, 1.3, dark); blob(35, 2.2, 1.3, dark);
    // Rückenschuppen (Scutes)
    ctx.fillStyle = dark;
    for (let i = 0; i < 4; i++) {
      const sx = -10 + i * 6;
      ctx.beginPath(); ctx.moveTo(sx, -3); ctx.lineTo(sx + 3, -7); ctx.lineTo(sx + 6, -3); ctx.closePath(); ctx.fill();
      ctx.beginPath(); ctx.moveTo(sx, 3); ctx.lineTo(sx + 3, 7); ctx.lineTo(sx + 6, 3); ctx.closePath(); ctx.fill();
    }
    // Erhabene Augen mit Schlitzpupille
    [-1, 1].forEach((sgn) => {
      blob(8, sgn * 8, 4.5, dark);
      blob(8, sgn * 8, 3.2, '#e9d24a');
      ctx.save(); ctx.translate(8, sgn * 8); ctx.fillStyle = '#111';
      ctx.beginPath(); ctx.ellipse(0, 0, 0.9, 2.6, 0, 0, Math.PI * 2); ctx.fill(); ctx.restore();
    });
    ctx.restore();
  }

  // Breitenprofil des Körpers (0 = Kopf, 1 = Schwanzspitze)
  function bodyWidth(s, maxW) {
    const chest = Math.exp(-Math.pow((s - 0.15) / 0.18, 2)); // Brust-/Schulterbeule
    const taper = Math.pow(1 - s, 0.55);
    let w = maxW * (0.30 + 0.70 * taper);
    w *= (1 + 0.20 * chest);
    return Math.max(2.5, w);
  }

  function normalAt(center, i) {
    const n = center.length;
    const a = center[Math.max(0, i - 1)], b = center[Math.min(n - 1, i + 1)];
    let tx = b.x - a.x, ty = b.y - a.y;
    const len = Math.hypot(tx, ty) || 1; tx /= len; ty /= len;
    return { tx, ty, nx: -ty, ny: tx };
  }

  // Durchgehender, glatt gefüllter Körper entlang der Mittellinie
  function drawSmoothBody(center, maxW, fill, stroke, wscale, alpha) {
    const n = center.length;
    if (n < 2) return;
    const L = n - 1;
    ctx.save();
    if (alpha != null) ctx.globalAlpha = alpha;
    ctx.beginPath();
    for (let i = 0; i < n; i++) {
      const nrm = normalAt(center, i), w = bodyWidth(i / L, maxW) * (wscale || 1);
      const x = center[i].x + nrm.nx * w, y = center[i].y + nrm.ny * w;
      if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    }
    for (let i = n - 1; i >= 0; i--) {
      const nrm = normalAt(center, i), w = bodyWidth(i / L, maxW) * (wscale || 1);
      ctx.lineTo(center[i].x - nrm.nx * w, center[i].y - nrm.ny * w);
    }
    ctx.closePath();
    ctx.fillStyle = fill; ctx.fill();
    if (stroke) { ctx.lineWidth = 3; ctx.lineJoin = 'round'; ctx.strokeStyle = stroke; ctx.stroke(); }
    ctx.restore();
  }

  function drawPaw(px, py, ang, len, col) {
    ctx.save();
    ctx.translate(px, py); ctx.rotate(ang);
    ctx.fillStyle = col;
    ctx.beginPath(); ctx.ellipse(0, 0, len, len * 0.5, 0, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
  }

  function drawCreature() {
    const c = conf();
    // Mittellinie (Kopf + Körperpunkte); zu dichte Punkte entfernen (stabilere Normalen)
    const raw = [{ x: otter.x, y: otter.y }].concat(bodyPoints);
    const center = [raw[0]];
    for (let i = 1; i < raw.length; i++) {
      const p = raw[i], q = center[center.length - 1];
      if ((p.x - q.x) * (p.x - q.x) + (p.y - q.y) * (p.y - q.y) > 4) center.push(p);
    }
    if (center.length < 2) center.push({ x: otter.x - Math.cos(otter.angle) * 8, y: otter.y - Math.sin(otter.angle) * 8 });
    const maxW = mode === MODE.TREX ? 22 : 16;
    const L = center.length - 1;

    // Pfoten (nur Otter) – hinter dem Körper, damit sie seitlich rausschauen
    if (mode === MODE.OTTER) {
      [0.12, 0.36].forEach((s) => {
        const i = Math.round(s * L);
        const nrm = normalAt(center, i), w = bodyWidth(i / L, maxW);
        const cx = center[i].x, cy = center[i].y, ang = Math.atan2(nrm.ny, nrm.nx);
        drawPaw(cx + nrm.nx * (w + 3), cy + nrm.ny * (w + 3), ang, 7, '#6f4622');
        drawPaw(cx - nrm.nx * (w + 3), cy - nrm.ny * (w + 3), ang, 7, '#6f4622');
      });
    }

    // Körper + heller Bauchstreifen
    drawSmoothBody(center, maxW, c.color, 'rgba(0,0,0,0.18)');
    drawSmoothBody(center, maxW, c.belly, null, 0.5, 0.5);

    // T-Rex-Rückenstacheln entlang des Rückens
    if (mode === MODE.TREX) {
      ctx.fillStyle = '#2c6f3a';
      for (let i = 2; i < center.length - 1; i += 2) {
        const nrm = normalAt(center, i), w = bodyWidth(i / L, maxW), sp = w + 8;
        const bx = center[i].x, by = center[i].y;
        ctx.beginPath();
        ctx.moveTo(bx + nrm.nx * (w - 1) + nrm.tx * 5, by + nrm.ny * (w - 1) + nrm.ty * 5);
        ctx.lineTo(bx + nrm.nx * sp, by + nrm.ny * sp);
        ctx.lineTo(bx + nrm.nx * (w - 1) - nrm.tx * 5, by + nrm.ny * (w - 1) - nrm.ty * 5);
        ctx.closePath(); ctx.fill();
      }
    }

    // Stachel-Schild: Stacheln rundum am Körper, wenn der Schild aktiv ist
    if (shieldTimer > 0) {
      ctx.fillStyle = '#e6f8ff';
      for (let i = 1; i < center.length; i++) {
        const nrm = normalAt(center, i), w = bodyWidth(i / L, maxW), sp = w + 9;
        const bx = center[i].x, by = center[i].y;
        for (const side of [1, -1]) {
          ctx.beginPath();
          ctx.moveTo(bx + side * nrm.nx * (w - 1) + nrm.tx * 4, by + side * nrm.ny * (w - 1) + nrm.ty * 4);
          ctx.lineTo(bx + side * nrm.nx * sp, by + side * nrm.ny * sp);
          ctx.lineTo(bx + side * nrm.nx * (w - 1) - nrm.tx * 4, by + side * nrm.ny * (w - 1) - nrm.ty * 4);
          ctx.closePath(); ctx.fill();
        }
      }
    }

    // Kopf
    ctx.save();
    ctx.translate(otter.x, otter.y);
    ctx.rotate(otter.angle);
    if (mode === MODE.TREX) drawTrexHead(c); else drawOtterHead(c);
    ctx.restore();

    // Schutzschild-Aura (Kugelfisch)
    if (shieldTimer > 0) {
      const rr = c.head * 2.2;
      const blink = shieldTimer < 2 && Math.sin(T * 18) < 0; // blinkt kurz vor Ablauf
      ctx.save();
      ctx.globalAlpha = blink ? 0.12 : 0.22 + 0.1 * Math.sin(T * 7);
      blob(otter.x, otter.y, rr, '#8fe3ff');
      ctx.globalAlpha = blink ? 0.4 : 0.9;
      ctx.lineWidth = 2.5; ctx.strokeStyle = '#bff0ff';
      ctx.beginPath(); ctx.arc(otter.x, otter.y, rr, 0, Math.PI * 2); ctx.stroke();
      ctx.restore();
    }
  }

  function drawOtterHead(c) {
    const r = c.head;
    // Runde Ohren mit Innenohr
    [-1, 1].forEach((sgn) => {
      blob(-r * 0.5, sgn * r * 0.78, r * 0.42, c.color, 'rgba(0,0,0,0.18)');
      blob(-r * 0.5, sgn * r * 0.78, r * 0.2, '#5f3c1e');
    });
    // Rundlicher Kopf
    ctx.beginPath(); ctx.ellipse(0, 0, r * 1.08, r * 1.02, 0, 0, Math.PI * 2);
    ctx.fillStyle = c.color2; ctx.fill();
    ctx.lineWidth = 2.5; ctx.strokeStyle = 'rgba(0,0,0,0.18)'; ctx.stroke();
    // Helle Schnauze/Wangen
    ctx.beginPath(); ctx.ellipse(r * 0.45, 0, r * 0.72, r * 0.64, 0, 0, Math.PI * 2);
    ctx.fillStyle = c.belly; ctx.fill();
    // Augen mit Glanzpunkt
    [-1, 1].forEach((sgn) => {
      blob(r * 0.2, sgn * r * 0.46, r * 0.24, '#fff');
      blob(r * 0.28, sgn * r * 0.46, r * 0.13, '#1a1a1a');
      blob(r * 0.33, sgn * r * 0.41, r * 0.05, '#fff');
    });
    // Nase
    ctx.beginPath(); ctx.ellipse(r * 0.98, 0, r * 0.22, r * 0.16, 0, 0, Math.PI * 2);
    ctx.fillStyle = '#3a2416'; ctx.fill();
    // Kleines Lächeln
    ctx.strokeStyle = '#3a2416'; ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.arc(r * 0.98, r * 0.22, r * 0.26, -0.3, 1.25); ctx.stroke();
    // Schnurrhaare
    ctx.strokeStyle = 'rgba(255,255,255,0.75)'; ctx.lineWidth = 1;
    for (let s = -1; s <= 1; s++) { ctx.beginPath(); ctx.moveTo(r * 0.88, s * 2.5); ctx.lineTo(r * 1.55, s * 7); ctx.stroke(); }
  }

  function drawTrexHead(c) {
    const r = c.head;
    // Kopf
    ctx.beginPath(); ctx.ellipse(0, 0, r * 1.15, r * 0.95, 0, 0, Math.PI * 2);
    ctx.fillStyle = c.color2; ctx.fill();
    ctx.lineWidth = 2.5; ctx.strokeStyle = 'rgba(0,0,0,0.2)'; ctx.stroke();
    // Maul (offen)
    ctx.fillStyle = '#7a1f1f';
    ctx.beginPath();
    ctx.moveTo(r * 0.35, -r * 0.5);
    ctx.quadraticCurveTo(r * 1.5, 0, r * 0.35, r * 0.5);
    ctx.closePath(); ctx.fill();
    // Zähne
    ctx.fillStyle = '#fff';
    for (let i = 0; i < 5; i++) {
      const yy = -r * 0.42 + i * r * 0.21;
      ctx.beginPath(); ctx.moveTo(r * 0.45, yy); ctx.lineTo(r * 0.85, yy + r * 0.05); ctx.lineTo(r * 0.45, yy + r * 0.16); ctx.closePath(); ctx.fill();
    }
    // Nüstern
    blob(r * 0.95, -r * 0.18, r * 0.08, '#245a30');
    // Augen (böse) + Braue
    blob(r * 0.1, -r * 0.5, r * 0.24, '#fff'); blob(r * 0.16, -r * 0.5, r * 0.12, '#111');
    blob(r * 0.1, r * 0.5, r * 0.24, '#fff'); blob(r * 0.16, r * 0.5, r * 0.12, '#111');
    ctx.strokeStyle = '#245a30'; ctx.lineWidth = 4; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(-r * 0.2, -r * 0.75); ctx.lineTo(r * 0.35, -r * 0.5); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(-r * 0.2, r * 0.75); ctx.lineTo(r * 0.35, r * 0.5); ctx.stroke();
    // Kleine, gebogene Ärmchen mit Klauen – vorn an den Seiten, ragen aus dem Körper heraus
    [-1, 1].forEach((sgn) => {
      const sh = [r * 0.34, sgn * r * 0.74];   // Schulter (an der Kopf-/Brustseite)
      const el = [r * 0.6, sgn * r * 1.05];    // Ellenbogen (raus + vor)
      const hd = [r * 0.82, sgn * r * 1.02];   // Hand
      ctx.lineCap = 'round'; ctx.lineJoin = 'round';
      ctx.strokeStyle = 'rgba(0,0,0,0.22)'; ctx.lineWidth = 6.5;
      ctx.beginPath(); ctx.moveTo(sh[0], sh[1]); ctx.lineTo(el[0], el[1]); ctx.lineTo(hd[0], hd[1]); ctx.stroke();
      ctx.strokeStyle = c.color; ctx.lineWidth = 4.5;
      ctx.beginPath(); ctx.moveTo(sh[0], sh[1]); ctx.lineTo(el[0], el[1]); ctx.lineTo(hd[0], hd[1]); ctx.stroke();
      // Klauen nach vorn
      ctx.strokeStyle = '#eaf2c8'; ctx.lineWidth = 2;
      for (let k = 0; k < 3; k++) {
        ctx.beginPath(); ctx.moveTo(hd[0], hd[1]);
        ctx.lineTo(hd[0] + r * 0.22, hd[1] + sgn * r * (-0.05 + k * 0.12)); ctx.stroke();
      }
    });
  }

  // Zeichnet fn an der gewrappten Position + Kopien nahe den Rändern (Snake-Wände)
  function drawWrapped(x, y, r, fn) {
    const wx = wrap(x, W), wy = wrap(y, H);
    const ox = wx < r ? W : (wx > W - r ? -W : 0);
    const oy = wy < r ? H : (wy > H - r ? -H : 0);
    const offs = [[0, 0]];
    if (ox) offs.push([ox, 0]);
    if (oy) offs.push([0, oy]);
    if (ox && oy) offs.push([ox, oy]);
    for (const [dx, dy] of offs) { ctx.save(); ctx.translate(wx + dx, wy + dy); fn(); ctx.restore(); }
  }

  // Kreatur an der gewrappten Kopfposition zeichnen, inkl. Rand-Kacheln
  function drawCreatureWrapped() {
    const offX = wrap(otter.x, W) - otter.x, offY = wrap(otter.y, H) - otter.y;
    let minX = otter.x, maxX = otter.x, minY = otter.y, maxY = otter.y;
    for (const p of bodyPoints) { if (p.x < minX) minX = p.x; if (p.x > maxX) maxX = p.x; if (p.y < minY) minY = p.y; if (p.y > maxY) maxY = p.y; }
    const m = 36; minX -= m; maxX += m; minY -= m; maxY += m;
    for (let tx = -W; tx <= W; tx += W) for (let ty = -H; ty <= H; ty += H) {
      if (maxX + offX + tx < 0 || minX + offX + tx > W || maxY + offY + ty < 0 || minY + offY + ty > H) continue;
      ctx.save(); ctx.translate(offX + tx, offY + ty); drawCreature(); ctx.restore();
    }
  }

  function roundRect(x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  function drawHUD() {
    ctx.save();
    ctx.textBaseline = 'top';
    ctx.shadowColor = 'rgba(0,0,0,0.5)'; ctx.shadowBlur = 4;
    ctx.fillStyle = '#fff';
    ctx.font = '700 22px system-ui, sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText('Punkte: ' + score, 18, 16);
    ctx.font = '600 15px system-ui, sans-serif';
    ctx.fillStyle = 'rgba(255,255,255,0.85)';
    const pbShown = cheatUsedThisRun ? (pb[playerName] || 0) : Math.max(pb[playerName] || 0, score);
    ctx.fillText((playerName || 'Otter') + ' · Rekord ' + pbShown, 18, 44);

    ctx.textAlign = 'center';
    if (mode === MODE.OTTER) {
      ctx.font = '700 22px system-ui, sans-serif';
      ctx.fillStyle = '#fff';
      const label = egg ? '🥚 Schnapp dir das Ei!' : '🐟 ' + fishCount + ' / ' + CFG.FISH_TO_EGG;
      ctx.fillText(label, W / 2, 16);
    } else {
      ctx.font = '700 22px system-ui, sans-serif';
      ctx.fillStyle = '#ffe08a';
      ctx.fillText('🦖 Jäger: ' + hunterCount + ' / ' + CFG.HUNTERS_TO_REVERT, W / 2, 14);
      // Rausch-Timer-Balken
      const bw = 240, bh = 14, bx = W / 2 - bw / 2, by = 46;
      ctx.shadowBlur = 0;
      ctx.fillStyle = 'rgba(0,0,0,0.35)'; roundRect(bx, by, bw, bh, 7); ctx.fill();
      const frac = Math.max(0, rushTimer / CFG.RUSH_TIME);
      const low = frac < 0.3;
      ctx.fillStyle = low ? (Math.sin(T * 12) > 0 ? '#ff5b5b' : '#ff9b3b') : '#ffcf4d';
      roundRect(bx, by, bw * frac, bh, 7); ctx.fill();
    }
    // Kombo-Anzeige
    if (comboCount >= 2) {
      const mult = Math.min(CFG.COMBO_MAX, comboCount);
      const pop = 1 + Math.max(0, (comboTimer - (CFG.COMBO_WINDOW - 0.25)) / 0.25) * 0.3;
      ctx.font = '800 ' + Math.round(24 * pop) + 'px system-ui, sans-serif';
      ctx.fillStyle = '#ffd54a';
      ctx.fillText('Kombo ×' + mult, W / 2, mode === MODE.OTTER ? 48 : 70);
    }
    ctx.restore();

    // Aktive Power-Up-Effekte (oben links)
    const chips = [];
    if (shieldTimer > 0) chips.push(['🛡', shieldTimer, '#8fe3ff']);
    if (slowmoTimer > 0) chips.push(['🐌', slowmoTimer, '#bfe8a6']);
    if (magnetTimer > 0) chips.push(['🧲', magnetTimer, '#ffb3b3']);
    if (chips.length) {
      ctx.save();
      ctx.textBaseline = 'top'; ctx.textAlign = 'left';
      ctx.font = '700 16px system-ui, sans-serif';
      chips.forEach((ch, i) => {
        const y = 72 + i * 26;
        ctx.fillStyle = ch[2];
        ctx.fillText(ch[0] + ' ' + Math.ceil(ch[1]) + 's', 18, y);
      });
      ctx.restore();
    }

    // Ton-Hinweis
    ctx.save();
    ctx.textAlign = 'right'; ctx.textBaseline = 'bottom';
    ctx.font = '600 13px system-ui, sans-serif';
    ctx.fillStyle = 'rgba(255,255,255,0.6)';
    ctx.fillText(Sound.muted ? '🔇 Ton aus (M)' : '🔊 Ton an (M)', W - 14, H - 12);
    ctx.restore();

    // Auto-Modus-Anzeige
    if (autopilot) {
      ctx.save();
      ctx.textAlign = 'left'; ctx.textBaseline = 'bottom';
      ctx.font = '700 14px system-ui, sans-serif';
      ctx.fillStyle = '#ffd54a';
      ctx.fillText('🤖 Auto-Modus (zählt nicht)', 18, H - 12);
      ctx.restore();
    }
  }

  function render(dt) {
    ctx.clearRect(0, 0, W, H);
    drawWater(dt);
    ctx.save();
    if (shakeTime > 0) {
      const k = shakeMag * (shakeTime / shakeDur);
      ctx.translate(rand(-1, 1) * k, rand(-1, 1) * k);
    }
    for (const f of fish) drawWrapped(f.x, f.y, 20, () => drawFish(f));
    if (egg) drawWrapped(egg.x, egg.y, egg.r + 14, () => drawEgg(egg));
    for (const pu of powerups) drawWrapped(pu.x, pu.y, pu.r + 14, () => drawPowerup(pu));
    for (const h of hunters) drawWrapped(h.x, h.y, 48, () => drawHunter(h));
    if (otter && state !== STATE.START) drawCreatureWrapped();
    for (const p of particles) drawWrapped(p.x, p.y, p.size + 2, () => { ctx.globalAlpha = Math.max(0, p.life / p.max); blob(0, 0, p.size, p.color); ctx.globalAlpha = 1; });
    ctx.restore();
    if (state !== STATE.START) drawHUD();
    if (state === STATE.PLAY) drawControls();
    if (state === STATE.PAUSE) drawPauseOverlay();
    if (envBannerTimer > 0) drawEnvBanner();
  }

  function drawEnvBanner() {
    ctx.save();
    ctx.globalAlpha = Math.min(1, envBannerTimer / 0.6);
    ctx.textAlign = 'center';
    ctx.shadowColor = 'rgba(0,0,0,0.5)'; ctx.shadowBlur = 6;
    ctx.fillStyle = '#fff';
    ctx.font = '800 32px system-ui, sans-serif';
    ctx.fillText(bannerText, W / 2, H * 0.3);
    ctx.restore();
  }

  function drawControls() {
    ctx.save();
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    if (controlMode === 'turn' && isTouch) {
      // Lenk-Hinweise unten links/rechts
      ctx.font = '700 30px system-ui, sans-serif';
      [['◀', 54, H - 60], ['▶', W - 54, H - 60]].forEach(([sym, x, y]) => {
        ctx.fillStyle = 'rgba(255,255,255,0.12)';
        ctx.beginPath(); ctx.arc(x, y, 34, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = 'rgba(255,255,255,0.7)'; ctx.fillText(sym, x, y);
      });
    } else if (controlMode === 'joystick' && stick.active) {
      const R = CFG.STICK_RADIUS;
      ctx.fillStyle = 'rgba(255,255,255,0.12)';
      ctx.beginPath(); ctx.arc(stick.baseX, stick.baseY, R, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,0.28)'; ctx.lineWidth = 2; ctx.stroke();
      const kx = stick.baseX + Math.cos(stick.angle) * R * stick.mag;
      const ky = stick.baseY + Math.sin(stick.angle) * R * stick.mag;
      ctx.fillStyle = 'rgba(255,255,255,0.55)';
      ctx.beginPath(); ctx.arc(kx, ky, R * 0.42, 0, Math.PI * 2); ctx.fill();
    } else if (controlMode === 'follow' && pointer.active) {
      ctx.strokeStyle = 'rgba(255,255,255,0.5)'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(pointer.x, pointer.y, 11, 0, Math.PI * 2); ctx.stroke();
      ctx.fillStyle = 'rgba(255,255,255,0.6)';
      ctx.beginPath(); ctx.arc(pointer.x, pointer.y, 3, 0, Math.PI * 2); ctx.fill();
    }
    // Pause-Button oben rechts (nur Touch)
    if (isTouch) {
      ctx.fillStyle = 'rgba(255,255,255,0.12)';
      ctx.beginPath(); ctx.arc(W - 32, 32, 22, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.8)'; ctx.font = '700 20px system-ui, sans-serif';
      ctx.fillText('⏸', W - 32, 33);
    }
    ctx.restore();
  }

  function drawPauseOverlay() {
    ctx.save();
    ctx.fillStyle = 'rgba(4,20,38,0.55)';
    ctx.fillRect(0, 0, W, H);
    ctx.textAlign = 'center';
    ctx.fillStyle = '#fff';
    ctx.font = '800 44px system-ui, sans-serif';
    ctx.fillText('⏸ Pausiert', W / 2, H / 2 - 30);
    ctx.font = '600 20px system-ui, sans-serif';
    ctx.fillStyle = 'rgba(255,255,255,0.85)';
    ctx.fillText('Leertaste zum Weiterspielen', W / 2, H / 2 + 20);
    ctx.restore();
  }

  // ---------------------------------------------------------------- Loop
  let lastT = performance.now();
  function frame(now) {
    let dt = (now - lastT) / 1000;
    lastT = now;
    if (dt > 0.05) dt = 0.05;
    T += dt;
    if (state === STATE.PLAY) update(dt);
    render(dt);
    requestAnimationFrame(frame);
  }

  // ---------------------------------------------------------------- Input
  const keys = { left: false, right: false, up: false, down: false };
  function setKey(code, val) {
    switch (code) {
      case 'ArrowLeft': case 'KeyA': keys.left = val; return true;
      case 'ArrowRight': case 'KeyD': keys.right = val; return true;
      case 'ArrowUp': case 'KeyW': keys.up = val; return true;
      case 'ArrowDown': case 'KeyS': keys.down = val; return true;
    }
    return false;
  }
  window.addEventListener('keydown', (e) => {
    const tag = e.target && e.target.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA') return; // Tippen im Namensfeld nicht abfangen
    if (setKey(e.code, true)) { e.preventDefault(); return; }
    if (e.code === 'KeyM') { Sound.toggleMute(); return; }
    if (e.code === 'KeyC') { setCheat(!autopilot); return; }
    if (e.code === 'Space') {
      e.preventDefault();
      if (state === STATE.PLAY) pauseGame();
      else if (state === STATE.PAUSE) resumeGame();
      else startGame();
      return;
    }
    if (e.code === 'Enter') {
      e.preventDefault();
      if (state === STATE.START || state === STATE.OVER) startGame();
    }
  });
  window.addEventListener('keyup', (e) => { if (setKey(e.code, false)) e.preventDefault(); });

  // ---- Steuerung: Touch + Maus, abhängig vom controlMode ----
  function inPauseBtn(x, y) { return y < 64 && x > W - 64; }
  function applyTurnZones(touches) {
    keys.left = false; keys.right = false;
    for (const t of touches) {
      if (inPauseBtn(t.clientX, t.clientY)) continue;
      if (t.clientX < W / 2) keys.left = true; else keys.right = true;
    }
  }
  function stickStart(x, y) { stick.active = true; stick.baseX = x; stick.baseY = y; stick.angle = 0; stick.mag = 0; }
  function stickMove(x, y) {
    const dx = x - stick.baseX, dy = y - stick.baseY;
    stick.angle = Math.atan2(dy, dx);
    stick.mag = Math.min(1, Math.hypot(dx, dy) / CFG.STICK_RADIUS);
  }

  canvas.addEventListener('touchstart', (e) => {
    isTouch = true; e.preventDefault();
    if (state === STATE.PAUSE) { resumeGame(); return; }
    if (state !== STATE.PLAY) { startGame(); return; }
    for (const t of e.touches) if (inPauseBtn(t.clientX, t.clientY)) { pauseGame(); return; }
    const t = e.touches[0];
    if (controlMode === 'turn') applyTurnZones(e.touches);
    else if (controlMode === 'joystick') stickStart(t.clientX, t.clientY);
    else { pointer.active = true; pointer.x = t.clientX; pointer.y = t.clientY; }
  }, { passive: false });
  canvas.addEventListener('touchmove', (e) => {
    e.preventDefault(); if (state !== STATE.PLAY) return;
    const t = e.touches[0];
    if (controlMode === 'turn') applyTurnZones(e.touches);
    else if (controlMode === 'joystick') { if (stick.active) stickMove(t.clientX, t.clientY); }
    else if (pointer.active) { pointer.x = t.clientX; pointer.y = t.clientY; }
  }, { passive: false });
  const endTouch = (e) => {
    e.preventDefault();
    if (controlMode === 'turn' && state === STATE.PLAY) applyTurnZones(e.touches);
    if (e.touches.length === 0) { stick.active = false; pointer.active = false; keys.left = false; keys.right = false; }
  };
  canvas.addEventListener('touchend', endTouch, { passive: false });
  canvas.addEventListener('touchcancel', endTouch, { passive: false });

  // Maus (Desktop) für Joystick & Folgen
  canvas.addEventListener('mousedown', (e) => {
    if (state !== STATE.PLAY) return;
    if (controlMode === 'joystick') stickStart(e.clientX, e.clientY);
    else if (controlMode === 'follow') { pointer.active = true; pointer.x = e.clientX; pointer.y = e.clientY; }
  });
  canvas.addEventListener('mousemove', (e) => {
    if (state !== STATE.PLAY) return;
    if (controlMode === 'joystick') { if (stick.active) stickMove(e.clientX, e.clientY); }
    else if (controlMode === 'follow') { pointer.active = true; pointer.x = e.clientX; pointer.y = e.clientY; }
  });
  window.addEventListener('mouseup', () => { stick.active = false; });
  canvas.addEventListener('mouseleave', () => { if (controlMode === 'follow') pointer.active = false; });

  // ---------------------------------------------------------------- Overlays
  const startOverlay = document.getElementById('startOverlay');
  const overOverlay = document.getElementById('overOverlay');
  function setPlayerName(nm) {
    nm = (nm || '').trim().slice(0, 12) || 'Otter';
    playerName = nm;
    localStorage.setItem('ottex_name', nm);
    if (!names.includes(nm)) { names.unshift(nm); names = names.slice(0, 10); localStorage.setItem('ottex_names', JSON.stringify(names)); rebuildNameList(); }
  }
  function rebuildNameList() {
    const dl = document.getElementById('prevNames');
    if (!dl) return;
    dl.innerHTML = '';
    names.forEach((n) => { const o = document.createElement('option'); o.value = n; dl.appendChild(o); });
  }
  function fillBoard(ol, list, highlightName) {
    if (!ol) return;
    ol.innerHTML = '';
    if (!list || !list.length) {
      const li = document.createElement('li');
      li.className = 'empty'; li.textContent = 'Noch keine Einträge – sei die/der Erste!';
      ol.appendChild(li); return;
    }
    list.forEach((s, i) => {
      const li = document.createElement('li');
      if (highlightName && s.name === highlightName) li.className = 'you';
      const rank = document.createElement('span'); rank.className = 'rank'; rank.textContent = (i + 1) + '.';
      const nm = document.createElement('span'); nm.className = 'nm'; nm.textContent = s.name; // textContent = sicher gegen HTML
      const sc = document.createElement('span'); sc.className = 'sc'; sc.textContent = s.score;
      li.append(rank, nm, sc);
      ol.appendChild(li);
    });
  }
  // Liste in ein OL laden: sofort lokal, dann online (falls konfiguriert)
  function loadBoardInto(olId, titleId) {
    const ol = document.getElementById(olId), title = document.getElementById(titleId);
    fillBoard(ol, scores, playerName);
    if (title) title.textContent = '🏆 Bestenliste';
    if (!Leaderboard.online()) return Promise.resolve();
    if (title) title.textContent = '🏆 Bestenliste (lädt…)';
    return Leaderboard.top(10).then((list) => {
      if (title) title.textContent = '🏆 Bestenliste';
      if (list) fillBoard(ol, list, playerName);
    }).catch(() => { if (title) title.textContent = '🏆 Bestenliste'; });
  }
  async function showOver() {
    document.getElementById('finalScore').textContent = score;
    const record = score > 0 && !cheatUsedThisRun; // Auto-Läufe zählen nicht
    const note = document.getElementById('cheatNote');
    if (note) note.classList.toggle('hidden', !cheatUsedThisRun);
    if (record) {
      if (score > (pb[playerName] || 0)) { pb[playerName] = score; localStorage.setItem('ottex_pb', JSON.stringify(pb)); }
      scores.push({ name: playerName, score: score });
      scores.sort((a, b) => b.score - a.score);
      scores = scores.slice(0, 10);
      localStorage.setItem('ottex_scores', JSON.stringify(scores));
    }
    document.getElementById('finalHigh').textContent = pb[playerName] || 0;
    overOverlay.classList.remove('hidden');
    // Online: erst eintragen (nur gewertete Läufe), dann Liste laden
    if (record && Leaderboard.online()) { try { await Leaderboard.submit(playerName, score); } catch (e) {} }
    loadBoardInto('boardList', 'boardTitle');
  }
  function startGame() {
    if (state === STATE.START) {
      const inp = document.getElementById('playerNameInput');
      setPlayerName((inp && inp.value) || playerName);
    } else if (!playerName) {
      setPlayerName('Otter');
    }
    Sound.init();
    resetGame();
    state = STATE.PLAY;
    startOverlay.classList.add('hidden');
    overOverlay.classList.add('hidden');
    Sound.setMode('otter');
    Sound.startMusic();
  }
  function pauseGame() {
    if (state !== STATE.PLAY) return;
    state = STATE.PAUSE;
    Sound.stopMusic();
  }
  function resumeGame() {
    if (state !== STATE.PAUSE) return;
    state = STATE.PLAY;
    lastT = performance.now();
    Sound.setMode(mode === MODE.TREX ? 'trex' : 'otter');
    Sound.startMusic();
  }
  document.getElementById('startBtn').addEventListener('click', startGame);
  document.getElementById('restartBtn').addEventListener('click', startGame);
  const playerNameInput = document.getElementById('playerNameInput');
  if (playerNameInput) {
    playerNameInput.value = playerName;
    playerNameInput.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.code === 'Enter') { e.preventDefault(); startGame(); } });
  }
  rebuildNameList();

  // Steuerungsauswahl (auf Start- und Game-Over-Screen) + dynamischer Hinweis
  const CTRL_HINTS = {
    turn: '◀ ▶ (oder A/D) gedrückt halten zum Lenken',
    joystick: 'Stick mit Daumen/Maus ziehen – einhändig',
    follow: 'Otter folgt deinem Finger / Zeiger'
  };
  function updateCtrlButtons() {
    document.querySelectorAll('.ctrl-opt').forEach((b) => b.classList.toggle('active', b.dataset.mode === controlMode));
    const hintEl = document.getElementById('ctrlHint');
    if (hintEl) hintEl.textContent = CTRL_HINTS[controlMode] || '';
  }
  document.querySelectorAll('.ctrl-opt').forEach((b) => {
    b.addEventListener('click', () => {
      controlMode = b.dataset.mode;
      localStorage.setItem('ottex_control', controlMode);
      updateCtrlButtons();
    });
  });
  updateCtrlButtons();

  // Anleitung ein-/ausklappen
  const howToggle = document.getElementById('howToggle');
  const howDetails = document.getElementById('howDetails');
  const hsToggle = document.getElementById('hsToggle');
  const startBoard = document.getElementById('startBoard');
  if (howToggle && howDetails) {
    howToggle.addEventListener('click', () => {
      howDetails.classList.toggle('hidden');
      if (startBoard) startBoard.classList.add('hidden');
    });
  }
  if (hsToggle && startBoard) {
    hsToggle.addEventListener('click', () => {
      const nowHidden = startBoard.classList.toggle('hidden');
      if (howDetails) howDetails.classList.add('hidden');
      if (!nowHidden) loadBoardInto('startBoardList', 'startBoardTitle');
    });
  }

  function setCheat(on) {
    autopilot = !!on;
    localStorage.setItem('ottex_cheat', autopilot ? '1' : '0');
    const f = document.getElementById('cheatFlag');
    if (f) f.classList.toggle('hidden', !autopilot);
  }
  // Versteckte Aktivierung (auch am Handy): 5× schnell auf den Titel „Ottex" tippen
  const logoEl = document.getElementById('logo');
  if (logoEl) {
    let taps = 0, last = 0;
    logoEl.addEventListener('click', () => {
      const now = performance.now();
      if (now - last > 1500) taps = 0;
      last = now; taps++;
      if (taps >= 5) { taps = 0; setCheat(!autopilot); }
    });
  }
  setCheat(autopilot);

  // ---------------------------------------------------------------- Start
  resize();
  requestAnimationFrame(frame);
})();
