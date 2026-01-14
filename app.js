const video = document.getElementById("video");
const canvas = document.getElementById("canvas");
const ctx = canvas.getContext("2d");
const statusEl = document.getElementById("status");

canvas.width = 800;
canvas.height = 600;

function setStatus(msg) {
  if (statusEl) statusEl.textContent = "Status: " + msg;
}

// =====================
// PARAMS
// =====================
const targetFPS = 30;
const alpha = 0.18;
const maxStep = 42;

// trail của kiếm (phần mờ đen phủ lên trên) — giữ vừa phải để thấy nền vũ trụ
const backgroundFade = 0.12;

const controlGain = 1.6;
const controlWindow = { xMin: 0.12, xMax: 0.88, yMin: 0.12, yMax: 0.88 };

const swordsConfig = {
  count: 12,

  length: 60,
  width: 4,
  handleLen: 10,
  glow: 12,
  trailLen: 5,

  mainScale: 1.30,
  subScaleMin: 0.45,
  subScaleMax: 0.85,

  // MOVE mode swirl radius
  moveOrbitMin: 8,
  moveOrbitMax: 28,

  // ORBIT mode (open palm): fixed circle
  orbitRadiusFixed: 95,
  orbitSpeed: 1.1,
  orbitBoost: 1.9,

  // FORMATION layout (symmetric 2 rows)
  formationSpacing: 24,
  formationLateral: 14,

  // angular physics
  steer: 0.18,
  damping: 0.82,
  maxAngVel: 0.40,
};

const sparksCfg = {
  max: 220,
  speedThresh: 12,
  spawnRate: 0.60,
  lifeMin: 10,
  lifeMax: 18,
  onlyMain: true
};

const stillSpeedThresh = 2.2;     // FORMATION: < ngưỡng này coi như đứng yên
const fingerAngleSmooth = 0.25;   // mượt góc 2 ngón

// =====================
// SPACE BACKGROUND
// =====================
const spaceCfg = {
  starsNear: 120,
  starsFar: 180,
  nearSpeed: 0.55,
  farSpeed: 0.18,
  twinkle: 0.6,      // 0..1
  nebulaAlpha: 0.12, // độ mờ nebula
  parallax: 18       // sao lệch theo tay
};

let spaceReady = false;
let nebulaCanvas = null;
let nebulaCtx = null;

const starsNear = [];
const starsFar = [];

// =====================
// STATE
// =====================
let mode = "MOVE";          // MOVE | ORBIT_LOCK | FORMATION
let lastMode = "";

let tx = canvas.width / 2;
let ty = canvas.height / 2;

let sx = tx, sy = ty;
let lastSeen = performance.now();
let t = 0;

let mainLockX = null;
let mainLockY = null;

let fingerAngle = -Math.PI / 2;

// swords
const swords = Array.from({ length: swordsConfig.count }, (_, i) => {
  const p = i / Math.max(1, swordsConfig.count - 1);
  const follow = 0.30 - p * 0.18;
  return {
    x: canvas.width / 2,
    y: canvas.height / 2,
    prevX: canvas.width / 2,
    prevY: canvas.height / 2,
    angle: 0,
    angVel: 0,
    follow,
    phase: Math.random() * Math.PI * 2,
    trail: []
  };
});

// =====================
// HELPERS
// =====================
function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }

function mapClamp(v, inMin, inMax, outMin, outMax) {
  v = clamp(v, inMin, inMax);
  return outMin + ((v - inMin) / (inMax - inMin)) * (outMax - outMin);
}

function mapWithGain(v, inMin, inMax, outMin, outMax, gain) {
  const mapped = mapClamp(v, inMin, inMax, outMin, outMax);
  const center = (outMin + outMax) / 2;
  return clamp(center + (mapped - center) * gain, outMin, outMax);
}

function smoothTarget(targetX, targetY) {
  const dx = targetX - sx;
  const dy = targetY - sy;
  const dist = Math.hypot(dx, dy);

  if (dist > maxStep) {
    sx += (dx / dist) * maxStep;
    sy += (dy / dist) * maxStep;
  } else {
    sx += alpha * dx;
    sy += alpha * dy;
  }
  return { x: sx, y: sy };
}

function wrapAngle(a) {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

function rand(a, b) { return a + Math.random() * (b - a); }

// =====================
// SPACE INIT + DRAW
// =====================
function initSpace() {
  starsNear.length = 0;
  starsFar.length = 0;

  for (let i = 0; i < spaceCfg.starsNear; i++) {
    starsNear.push({
      x: Math.random() * canvas.width,
      y: Math.random() * canvas.height,
      r: rand(1.0, 1.8),
      a: rand(0.6, 1.0),
      tw: rand(0, Math.PI * 2),
    });
  }
  for (let i = 0; i < spaceCfg.starsFar; i++) {
    starsFar.push({
      x: Math.random() * canvas.width,
      y: Math.random() * canvas.height,
      r: rand(0.6, 1.2),
      a: rand(0.25, 0.8),
      tw: rand(0, Math.PI * 2),
    });
  }

  // nebula offscreen
  nebulaCanvas = document.createElement("canvas");
  nebulaCanvas.width = canvas.width;
  nebulaCanvas.height = canvas.height;
  nebulaCtx = nebulaCanvas.getContext("2d");

  // paint some soft blobs
  nebulaCtx.clearRect(0, 0, canvas.width, canvas.height);
  for (let i = 0; i < 10; i++) {
    const x = rand(0, canvas.width);
    const y = rand(0, canvas.height);
    const rad = rand(120, 260);
    const hue = rand(180, 260);
    const g = nebulaCtx.createRadialGradient(x, y, 0, x, y, rad);
    g.addColorStop(0, `hsla(${hue}, 90%, 60%, 0.18)`);
    g.addColorStop(0.45, `hsla(${hue + 20}, 90%, 55%, 0.08)`);
    g.addColorStop(1, `hsla(${hue + 40}, 90%, 50%, 0.0)`);
    nebulaCtx.fillStyle = g;
    nebulaCtx.beginPath();
    nebulaCtx.arc(x, y, rad, 0, Math.PI * 2);
    nebulaCtx.fill();
  }

  spaceReady = true;
}

function drawSpaceBackground() {
  if (!spaceReady) initSpace();

  // clear fully for stable background
  ctx.fillStyle = "rgba(0,0,0,1)";
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  // parallax offset by target
  const px = ((tx / canvas.width) - 0.5) * spaceCfg.parallax;
  const py = ((ty / canvas.height) - 0.5) * spaceCfg.parallax;

  // nebula (static-ish)
  ctx.save();
  ctx.globalAlpha = spaceCfg.nebulaAlpha;
  ctx.drawImage(nebulaCanvas, px * 0.4, py * 0.4);
  ctx.restore();

  // stars far
  ctx.save();
  for (const s of starsFar) {
    s.y += spaceCfg.farSpeed;
    if (s.y > canvas.height + 2) s.y = -2;

    const tw = 0.75 + 0.25 * Math.sin(s.tw + t * 0.8) * spaceCfg.twinkle;
    ctx.globalAlpha = s.a * tw;
    ctx.fillStyle = "white";
    ctx.beginPath();
    ctx.arc(s.x + px * 0.2, s.y + py * 0.2, s.r, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();

  // stars near
  ctx.save();
  for (const s of starsNear) {
    s.y += spaceCfg.nearSpeed;
    if (s.y > canvas.height + 3) s.y = -3;

    const tw = 0.65 + 0.35 * Math.sin(s.tw + t * 1.4) * spaceCfg.twinkle;
    ctx.globalAlpha = s.a * tw;
    ctx.fillStyle = "white";
    ctx.beginPath();
    ctx.arc(s.x + px, s.y + py, s.r, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

// =====================
// GESTURES
// =====================
function isFingerExtended(hand, tipIdx, pipIdx) {
  return hand[tipIdx].y < hand[pipIdx].y;
}
function countExtendedFingers(hand) {
  let c = 0;
  if (isFingerExtended(hand, 8, 6)) c++;
  if (isFingerExtended(hand, 12, 10)) c++;
  if (isFingerExtended(hand, 16, 14)) c++;
  if (isFingerExtended(hand, 20, 18)) c++;
  return c;
}
function isTwoFingers(hand) {
  const idx = isFingerExtended(hand, 8, 6);
  const mid = isFingerExtended(hand, 12, 10);
  const ring = isFingerExtended(hand, 16, 14);
  const pink = isFingerExtended(hand, 20, 18);
  return idx && mid && !ring && !pink;
}
function isOpenPalm(hand) {
  return countExtendedFingers(hand) >= 3;
}

// =====================
// SPARKS
// =====================
const sparks = [];
function addSparks(x, y, angle, speed, hue) {
  const intensity = clamp((speed - sparksCfg.speedThresh) / 20, 0, 1);
  const n = Math.floor(intensity * 6 * sparksCfg.spawnRate);
  if (n <= 0) return;

  for (let i = 0; i < n; i++) {
    const spread = rand(-0.9, 0.9);
    const a = angle + Math.PI + spread;
    const v = rand(2, 8) + intensity * 12;

    const life = rand(sparksCfg.lifeMin, sparksCfg.lifeMax);
    sparks.push({
      x: x + rand(-4, 4),
      y: y + rand(-4, 4),
      vx: Math.cos(a) * v + rand(-0.8, 0.8),
      vy: Math.sin(a) * v + rand(-0.8, 0.8),
      life,
      maxLife: life,
      hue: (hue + rand(-20, 20)) % 360,
      size: rand(1.0, 2.4) + intensity * 1.0
    });
  }
  if (sparks.length > sparksCfg.max) sparks.splice(0, sparks.length - sparksCfg.max);
}

function updateDrawSparks() {
  for (let i = sparks.length - 1; i >= 0; i--) {
    const p = sparks[i];
    p.life -= 1;

    p.vx *= 0.96;
    p.vy = p.vy * 0.96 + 0.22;
    p.x += p.vx;
    p.y += p.vy;

    const k = clamp(p.life / p.maxLife, 0, 1);

    ctx.save();
    ctx.globalAlpha = 0.85 * k;
    ctx.shadowBlur = 14 * k;
    ctx.shadowColor = `hsla(${p.hue}, 100%, 60%, 1)`;
    ctx.fillStyle = `hsla(${p.hue}, 100%, 70%, 1)`;
    ctx.beginPath();
    ctx.arc(p.x, p.y, p.size * k, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    if (p.life <= 0) sparks.splice(i, 1);
  }
}

// =====================
// RENDER: SWORD
// =====================
function drawSwordAt(x, y, angle, glow, hueShift = 0, opacity = 1, scale = 1, isMain = false) {
  ctx.save();
  ctx.globalAlpha = opacity;
  ctx.translate(x, y);
  ctx.rotate(angle);
  ctx.scale(scale, scale);

  const L = swordsConfig.length;
  const W = swordsConfig.width;
  const HL = swordsConfig.handleLen;

  const grad = ctx.createLinearGradient(0, 0, L, 0);
  grad.addColorStop(0, `hsla(${(180 + hueShift) % 360}, 90%, 60%, 1)`);
  grad.addColorStop(0.5, `hsla(${(205 + hueShift) % 360}, 95%, 72%, 1)`);
  grad.addColorStop(1, `hsla(${(240 + hueShift) % 360}, 90%, 60%, 1)`);

  ctx.shadowColor = `hsla(${(190 + hueShift) % 360}, 100%, 60%, 1)`;
  ctx.shadowBlur = glow * (isMain ? 1.2 : 0.9);

  // blade
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.moveTo(0, -W * 0.55);
  ctx.lineTo(L - 14, -W * 0.35);
  ctx.lineTo(L, 0);
  ctx.lineTo(L - 14, W * 0.35);
  ctx.lineTo(0, W * 0.55);
  ctx.closePath();
  ctx.fill();

  // core highlight
  ctx.shadowBlur = glow * 0.5;
  const coreA = isMain ? 0.95 : 0.55;
  ctx.fillStyle = `hsla(${(210 + hueShift) % 360}, 100%, 88%, ${coreA})`;
  ctx.fillRect(10, -1.4, L - 26, 2.8);

  // guard
  ctx.shadowBlur = glow * 0.6;
  const guardHue = isMain ? (55 + hueShift) : (30 + hueShift);
  const guardAlpha = isMain ? 0.95 : 0.60;
  ctx.fillStyle = `hsla(${guardHue % 360}, 90%, 65%, ${guardAlpha})`;
  ctx.fillRect(-6, -10, 10, 20);

  // handle
  ctx.shadowBlur = glow * 0.25;
  ctx.fillStyle = `hsla(0, 0%, ${isMain ? 18 : 22}%, ${isMain ? 0.9 : 0.75})`;
  ctx.fillRect(-HL, -6, HL, 12);

  // pommel
  ctx.shadowBlur = glow * 0.35;
  ctx.fillStyle = `hsla(${(330 + hueShift) % 360}, 90%, 60%, ${isMain ? 0.9 : 0.6})`;
  ctx.beginPath();
  ctx.arc(-HL - 6, 0, 6, 0, Math.PI * 2);
  ctx.fill();

  ctx.restore();
}

function pushTrail(s, x, y, angle) {
  s.trail.unshift({ x, y, angle });
  if (s.trail.length > swordsConfig.trailLen) s.trail.pop();
}

function drawTrail(s, hueShift, scale) {
  for (let i = s.trail.length - 1; i >= 0; i--) {
    const p = s.trail[i];
    const k = 1 - i / s.trail.length;
    const opacity = 0.05 + 0.20 * k;
    const glow = swordsConfig.glow * (0.25 + 0.85 * k);
    drawSwordAt(p.x, p.y, p.angle, glow, hueShift, opacity, scale, false);
  }
}

// =====================
// MediaPipe Hands
// =====================
if (typeof Hands === "undefined") {
  setStatus("MediaPipe Hands not loaded. Check hands.js CDN / internet.");
  throw new Error("Hands is undefined");
}

const hands = new Hands({
  locateFile: (file) => `https://cdn.jsdelivr.net/npm/@mediapipe/hands@0.4.1675469240/${file}`,
});

hands.setOptions({
  maxNumHands: 1,
  modelComplexity: 1,
  minDetectionConfidence: 0.7,
  minTrackingConfidence: 0.7,
  selfieMode: true,
});

hands.onResults((results) => {
  // 1) draw space background fresh every frame
  drawSpaceBackground();

  // 2) overlay a slight fade for sword trails
  ctx.fillStyle = `rgba(0,0,0,${backgroundFade})`;
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  const hasHand = results.multiHandLandmarks && results.multiHandLandmarks.length > 0;

  if (hasHand) {
    lastSeen = performance.now();

    const hand = results.multiHandLandmarks[0];
    const tip = hand[8];

    // update fingerAngle from 2 fingers direction
    const mcpX = (hand[5].x + hand[9].x) * 0.5;
    const mcpY = (hand[5].y + hand[9].y) * 0.5;
    const tipX = (hand[8].x + hand[12].x) * 0.5;
    const tipY = (hand[8].y + hand[12].y) * 0.5;

    const dx = (tipX - mcpX) * canvas.width;
    const dy = (tipY - mcpY) * canvas.height;

    if (Math.hypot(dx, dy) > 1) {
      const fa = Math.atan2(dy, dx);
      fingerAngle = fingerAngle + fingerAngleSmooth * wrapAngle(fa - fingerAngle);
    }

    // mode detect
    if (isOpenPalm(hand)) mode = "ORBIT_LOCK";
    else if (isTwoFingers(hand)) mode = "FORMATION";
    else mode = "MOVE";

    if (mode !== lastMode) {
      lastMode = mode;
      if (mode === "ORBIT_LOCK") setStatus("Open palm: ORBIT ✅ (main up + subs circle)");
      else if (mode === "FORMATION") setStatus("Two fingers: FORMATION ✅");
      else setStatus("MOVE ✅");
    }

    // map -> target
    const mappedX = mapWithGain(tip.x, controlWindow.xMin, controlWindow.xMax, 0, canvas.width, controlGain);
    const mappedY = mapWithGain(tip.y, controlWindow.yMin, controlWindow.yMax, 0, canvas.height, controlGain);
    const smooth = smoothTarget(mappedX, mappedY);

    if (mode === "ORBIT_LOCK") {
      if (mainLockX === null) {
        mainLockX = swords[0].x;
        mainLockY = swords[0].y;
      }
      tx = mainLockX;
      ty = mainLockY;
    } else {
      mainLockX = null;
      mainLockY = null;
      tx = smooth.x;
      ty = smooth.y;
    }
  } else {
    const dt = performance.now() - lastSeen;
    if (dt < 500) setStatus("Tracking...");
    else setStatus("No hand (more light / move closer / center hand)");
  }

  updateAndRender();
  updateDrawSparks();
});

// =====================
// UPDATE + RENDER
// =====================
function updateAndRender() {
  t += 0.016;

  // save prev
  for (const s of swords) { s.prevX = s.x; s.prevY = s.y; }

  for (let i = 0; i < swords.length; i++) {
    const s = swords[i];
    const isMain = (i === 0);
    const p01 = i / Math.max(1, swords.length - 1);

    const subScale = swordsConfig.subScaleMin + (1 - p01) * (swordsConfig.subScaleMax - swordsConfig.subScaleMin);
    const scale = isMain ? swordsConfig.mainScale : subScale;

    // desired position
    let desiredX, desiredY;

    if (mode === "ORBIT_LOCK") {
      if (isMain) {
        desiredX = tx; desiredY = ty;
      } else {
        const r = swordsConfig.orbitRadiusFixed;
        const basePhase = (i / swords.length) * Math.PI * 2;
        const phase = basePhase + t * swordsConfig.orbitSpeed * swordsConfig.orbitBoost;
        desiredX = tx + Math.cos(phase) * r;
        desiredY = ty + Math.sin(phase) * r;
      }
    } else if (mode === "FORMATION") {
      if (isMain) {
        desiredX = tx; desiredY = ty;
      } else {
        const j = i - 1;
        const subCount = swords.length - 1;
        const columns = Math.ceil(subCount / 2);

        const col = j % columns;
        const row = Math.floor(j / columns);

        const centerCol = (columns - 1) / 2;
        const offsetX = (col - centerCol) * swordsConfig.formationSpacing;
        const offsetY = (row === 0 ? -1 : 1) * swordsConfig.formationLateral;

        desiredX = tx + offsetX;
        desiredY = ty + offsetY;
      }
    } else {
      if (isMain) {
        desiredX = tx; desiredY = ty;
      } else {
        const r = swordsConfig.moveOrbitMin + p01 * (swordsConfig.moveOrbitMax - swordsConfig.moveOrbitMin);
        const phase = s.phase + t * swordsConfig.orbitSpeed * (0.6 + p01);
        desiredX = tx + Math.cos(phase) * r;
        desiredY = ty + Math.sin(phase) * r;
      }
    }

    // follow + speed
    const prevX = s.x, prevY = s.y;

    if (mode === "ORBIT_LOCK" && isMain) {
      s.x = desiredX; s.y = desiredY;
    } else {
      s.x += (desiredX - s.x) * s.follow;
      s.y += (desiredY - s.y) * s.follow;
    }

    const speed = Math.hypot(s.x - prevX, s.y - prevY);

    // target angle
    let targetAngle;

    if (mode === "ORBIT_LOCK") {
      if (isMain) {
        targetAngle = -Math.PI / 2; // main points up
      } else {
        const vx = desiredX - s.x;
        const vy = desiredY - s.y;
        targetAngle = Math.atan2(vy, vx);
        if (Math.hypot(vx, vy) < 1.5) targetAngle = s.angle;
      }
    } else if (mode === "FORMATION") {
      const main = swords[0];
      const mainSpeed = Math.hypot(main.x - main.prevX, main.y - main.prevY);

      if (mainSpeed < stillSpeedThresh) {
        targetAngle = fingerAngle; // still: follow 2-finger direction
      } else {
        const vx = desiredX - s.x;
        const vy = desiredY - s.y;
        targetAngle = Math.atan2(vy, vx);
        if (Math.hypot(vx, vy) < 1.5) targetAngle = s.angle;
      }
    } else {
      const vx = desiredX - s.x;
      const vy = desiredY - s.y;
      targetAngle = Math.atan2(vy, vx);
      if (Math.hypot(vx, vy) < 1.5) targetAngle = s.angle;
    }

    // angular inertia
    const angleError = wrapAngle(targetAngle - s.angle);
    s.angVel += angleError * swordsConfig.steer;
    s.angVel *= swordsConfig.damping;
    s.angVel = clamp(s.angVel, -swordsConfig.maxAngVel, swordsConfig.maxAngVel);
    s.angle = wrapAngle(s.angle + s.angVel);

    // lock main angle in ORBIT
    if (mode === "ORBIT_LOCK" && isMain) {
      s.angle = -Math.PI / 2;
      s.angVel = 0;
    }

    // sparks main only
    const hueShift = i * 14 + t * 20;
    if (!sparksCfg.onlyMain || isMain) addSparks(s.x, s.y, s.angle, speed, hueShift);

    // draw
    pushTrail(s, s.x, s.y, s.angle);
    drawTrail(s, hueShift, scale);
    drawSwordAt(s.x, s.y, s.angle, swordsConfig.glow, hueShift, 1, scale, isMain);
  }
}

// =====================
// WEBCAM LOOP
// =====================
async function startWebcam() {
  try {
    setStatus("Requesting camera permission...");

    const stream = await navigator.mediaDevices.getUserMedia({
      video: { width: { ideal: 640 }, height: { ideal: 480 }, facingMode: "user" },
      audio: false,
    });

    video.srcObject = stream;
    await video.play();
    setStatus("Camera started ✅");

    let lastTime = 0;
    async function frameLoop(time) {
      if (time - lastTime >= 1000 / targetFPS) {
        lastTime = time;
        await hands.send({ image: video });
      }
      requestAnimationFrame(frameLoop);
    }
    requestAnimationFrame(frameLoop);
  } catch (e) {
    console.error(e);
    setStatus(`Camera error: ${e.name} - ${e.message}`);
  }
}

startWebcam();
