const canvas = document.createElement("canvas");
const ctx = canvas.getContext("2d", { alpha: false });
document.getElementById("game").appendChild(canvas);

const WORLD_W = 2600;
const WORLD_H = 1600;
const SAVE_KEY = "glow-scoop-save-v2";
const BIOMES = [
  "Midnight Zone",
  "Jellyfish Forest",
  "Abyssal Trench",
  "Hydrothermal Vent Area",
  "Ancient Ruins",
];

const state = {
  running: false,
  t: 0,
  score: 0,
  depth: 0,
  energy: 100,
  danger: 0,
  glow: false,
  reason: "",
};

const save = loadSave();
const player = {
  x: WORLD_W / 2,
  y: WORLD_H / 2,
  vx: 0,
  vy: 0,
  facing: 1,
  dashCooldown: 0,
};

const camera = { x: 0, y: 0, shake: 0 };
const input = {
  keys: new Set(),
  pointer: { active: false, x: 0, y: 0 },
  glowToggle: false,
  mobileGlow: false,
  dashQueued: false,
};

let prey = [];
let predators = [];
let particles = [];
let bubbles = [];
let backgroundDots = [];
let biomeProps = [];
let spawnTimer = 0;
let predatorTimer = 5;
let last = performance.now();
let lastPearls = 0;
let audio;

function loadSave() {
  const base = {
    glowEfficiency: 0,
    dashSpeed: 0,
    magnet: 0,
    calmPulse: 0,
    creature: 0,
    biome: 0,
    pearls: 0,
  };
  try {
    return { ...base, ...JSON.parse(localStorage.getItem(SAVE_KEY) || "{}") };
  } catch {
    return base;
  }
}

function saveProgress() {
  localStorage.setItem(SAVE_KEY, JSON.stringify(save));
}

function resize() {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  canvas.width = Math.floor(innerWidth * dpr);
  canvas.height = Math.floor(innerHeight * dpr);
  canvas.style.width = `${innerWidth}px`;
  canvas.style.height = `${innerHeight}px`;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
}

function rand(min, max) {
  return min + Math.random() * (max - min);
}

function choice(list) {
  return list[Math.floor(Math.random() * list.length)];
}

function clamp(n, min, max) {
  return Math.max(min, Math.min(max, n));
}

function wrap(n, min, max) {
  const span = max - min;
  return ((((n - min) % span) + span) % span) + min;
}

function dist(a, b, c, d) {
  return Math.hypot(a - c, b - d);
}

function makeAudio() {
  const AudioCtor = window.AudioContext || window.webkitAudioContext;
  if (!AudioCtor) return { start() {}, blip() {}, threat() {} };
  const ac = new AudioCtor();
  const gain = ac.createGain();
  gain.gain.value = 0.028;
  gain.connect(ac.destination);
  const ambient = ac.createOscillator();
  ambient.type = "sine";
  ambient.frequency.value = 64;
  ambient.connect(gain);
  ambient.start();
  return {
    start() {
      ac.resume();
    },
    blip(freq = 540, duration = 0.08, volume = 0.055) {
      const osc = ac.createOscillator();
      const g = ac.createGain();
      osc.type = "triangle";
      osc.frequency.value = freq;
      g.gain.value = volume;
      g.gain.exponentialRampToValueAtTime(0.001, ac.currentTime + duration);
      osc.connect(g);
      g.connect(ac.destination);
      osc.start();
      osc.stop(ac.currentTime + duration);
    },
    threat() {
      this.blip(46, 0.5, 0.11);
    },
  };
}

function initWorld() {
  backgroundDots = Array.from({ length: 150 }, () => ({
    x: rand(0, WORLD_W),
    y: rand(0, WORLD_H),
    r: rand(1, 3.6),
    a: rand(0.12, 0.42),
    drift: rand(1, 6),
  }));
  biomeProps = [];
  const biome = BIOMES[save.biome] || BIOMES[0];
  const count = biome === "Midnight Zone" ? 16 : 28;
  for (let i = 0; i < count; i += 1) {
    biomeProps.push({
      x: rand(80, WORLD_W - 80),
      y: rand(120, WORLD_H - 80),
      s: rand(0.6, 1.4),
      rot: rand(-0.2, 0.2),
      type: biome,
    });
  }
}

function startRun() {
  if (!audio) audio = makeAudio();
  audio.start();
  state.running = true;
  state.t = 0;
  state.score = 0;
  state.depth = 0;
  state.energy = 100;
  state.danger = 0;
  state.glow = false;
  state.reason = "";
  player.x = WORLD_W / 2;
  player.y = WORLD_H / 2;
  player.vx = 0;
  player.vy = 0;
  player.dashCooldown = 0;
  prey = [];
  predators = [];
  particles = [];
  bubbles = [];
  spawnTimer = 0;
  predatorTimer = 5;
  lastPearls = 0;
  document.getElementById("menu").classList.add("hidden");
  for (let i = 0; i < 28; i += 1) spawnPrey(false);
}

function endRun(reason) {
  if (!state.running) return;
  state.running = false;
  state.reason = reason;
  camera.shake = 22;
  if (audio) audio.threat();
  setTimeout(() => showMenu(true), 450);
}

function spawnPrey(nearEdge = true) {
  const roll = Math.random();
  const kind = roll > 0.975 ? "gold" : roll > 0.78 ? "shrimp" : roll > 0.48 ? "jelly" : "plankton";
  const angle = rand(0, Math.PI * 2);
  const radius = rand(430, 760);
  const p = {
    id: Math.random() * 99999,
    kind,
    x: nearEdge ? clamp(player.x + Math.cos(angle) * radius, 25, WORLD_W - 25) : rand(60, WORLD_W - 60),
    y: nearEdge ? clamp(player.y + Math.sin(angle) * radius, 25, WORLD_H - 25) : rand(60, WORLD_H - 60),
    vx: rand(-30, 30),
    vy: rand(-30, 30),
    size: { plankton: 6, jelly: 14, shrimp: 10, gold: 13 }[kind],
    speed: { plankton: 72, jelly: 54, shrimp: 138, gold: 98 }[kind],
    value: { plankton: 8, jelly: 18, shrimp: 28, gold: 95 }[kind],
    energy: { plankton: 5, jelly: 9, shrimp: 12, gold: 24 }[kind],
  };
  prey.push(p);
}

function spawnPredator() {
  const kind = choice(["angler", "squid", "eel", "maw"]);
  const angle = rand(0, Math.PI * 2);
  const radius = rand(660, 920);
  predators.push({
    kind,
    x: clamp(player.x + Math.cos(angle) * radius, 90, WORLD_W - 90),
    y: clamp(player.y + Math.sin(angle) * radius, 90, WORLD_H - 90),
    vx: 0,
    vy: 0,
    age: 0,
    warning: 1.65,
    phase: rand(0, 9),
  });
  camera.shake = 10;
  if (audio) audio.threat();
}

function burst(x, y, count, color) {
  for (let i = 0; i < count; i += 1) {
    const a = rand(0, Math.PI * 2);
    const speed = rand(25, 115);
    particles.push({
      x,
      y,
      vx: Math.cos(a) * speed,
      vy: Math.sin(a) * speed,
      life: rand(0.45, 1.2),
      maxLife: 1.2,
      r: rand(1.5, 4),
      color,
    });
  }
}

function dashBubbles(x, y) {
  for (let i = 0; i < 20; i += 1) {
    bubbles.push({
      x: x + rand(-16, 16),
      y: y + rand(-10, 10),
      vx: rand(-22, 22),
      vy: rand(-90, -24),
      life: rand(0.7, 1.5),
      r: rand(2, 5),
    });
  }
}

function update(dt) {
  state.t += dt;
  updateBackground(dt);
  if (!state.running) return;
  updateInput(dt);
  updatePlayer(dt);
  updateMeters(dt);
  updateSpawns(dt);
  updatePrey(dt);
  updatePredators(dt);
  updateParticles(dt);
  updateHud();
  if (state.energy <= 0) endRun("Out of energy");
}

function updateBackground(dt) {
  for (const dot of backgroundDots) {
    dot.y -= dot.drift * dt;
    if (dot.y < -10) dot.y = WORLD_H + 10;
  }
}

function updateInput(dt) {
  let mx = 0;
  let my = 0;
  if (input.keys.has("arrowleft") || input.keys.has("a")) mx -= 1;
  if (input.keys.has("arrowright") || input.keys.has("d")) mx += 1;
  if (input.keys.has("arrowup") || input.keys.has("w")) my -= 1;
  if (input.keys.has("arrowdown") || input.keys.has("s")) my += 1;
  if (input.pointer.active) {
    const cx = innerWidth * 0.23;
    const cy = innerHeight * 0.68;
    mx = input.pointer.x - cx;
    my = input.pointer.y - cy;
  }
  const len = Math.hypot(mx, my) || 1;
  player.vx = mx / len;
  player.vy = my / len;
  if (Math.abs(mx) + Math.abs(my) < 0.1) {
    player.vx = 0;
    player.vy = 0;
  }
  state.glow = input.glowToggle || input.mobileGlow;
  player.dashCooldown = Math.max(0, player.dashCooldown - dt);
  if ((input.keys.has("shift") || input.dashQueued) && player.dashCooldown <= 0) {
    input.keys.delete("shift");
    input.dashQueued = false;
    const dirX = player.vx || player.facing;
    const dirY = player.vy;
    const dash = 92 + save.dashSpeed * 10;
    player.x += dirX * dash;
    player.y += dirY * dash;
    player.dashCooldown = Math.max(0.45, 1.05 - save.dashSpeed * 0.08);
    state.energy = Math.max(4, state.energy - 7);
    camera.shake = 9;
    dashBubbles(player.x, player.y);
    if (audio) audio.blip(250, 0.08, 0.07);
  }
}

function updatePlayer(dt) {
  const speed = 205 + save.dashSpeed * 7;
  player.x = clamp(player.x + player.vx * speed * dt, 30, WORLD_W - 30);
  player.y = clamp(player.y + player.vy * speed * dt, 30, WORLD_H - 30);
  if (Math.abs(player.vx) > 0.05) player.facing = player.vx < 0 ? -1 : 1;
}

function updateMeters(dt) {
  if (state.glow) {
    state.energy -= (8.8 - save.glowEfficiency * 0.85) * dt;
    state.danger += (10 + state.t * 0.05) * dt;
  } else {
    state.energy -= 1.05 * dt;
    state.danger -= (7.5 + save.calmPulse * 1.3) * dt;
  }
  state.energy = clamp(state.energy, 0, 100);
  state.danger = clamp(state.danger, 0, 100);
  state.depth += (10 + state.t * 0.06) * dt;
  const pearls = Math.floor(state.score / 90);
  if (pearls > lastPearls) {
    save.pearls += pearls - lastPearls;
    lastPearls = pearls;
    saveProgress();
    if (audio) audio.blip(820, 0.1, 0.07);
  }
}

function updateSpawns(dt) {
  spawnTimer -= dt;
  if (spawnTimer <= 0 && prey.length < 72) {
    spawnPrey(true);
    spawnTimer = state.glow ? 0.17 : 0.72;
  }
  predatorTimer -= dt * (state.danger > 65 ? 1.9 : 1);
  if (state.danger > 34 && predatorTimer <= 0) {
    spawnPredator();
    predatorTimer = rand(5.2, 9.4) - state.danger / 22;
  }
}

function updatePrey(dt) {
  const lureRadius = (state.glow ? 380 : 86) + save.magnet * 36;
  for (const p of prey) {
    const d = Math.max(1, dist(p.x, p.y, player.x, player.y));
    const dx = (player.x - p.x) / d;
    const dy = (player.y - p.y) / d;
    if (d < lureRadius) {
      const pull = state.glow ? 2.5 : 0.42;
      p.vx += dx * p.speed * pull * dt;
      p.vy += dy * p.speed * pull * dt;
    } else {
      p.vx += Math.sin(state.t * 0.8 + p.id) * 13 * dt;
      p.vy += Math.cos(state.t * 0.7 + p.id) * 13 * dt;
    }
    const max = p.speed * (p.kind === "shrimp" && d < lureRadius ? 1.55 : 1);
    const len = Math.hypot(p.vx, p.vy);
    if (len > max) {
      p.vx = (p.vx / len) * max;
      p.vy = (p.vy / len) * max;
    }
    p.x = wrap(p.x + p.vx * dt, -35, WORLD_W + 35);
    p.y = wrap(p.y + p.vy * dt, -35, WORLD_H + 35);
  }
  prey = prey.filter((p) => {
    if (dist(p.x, p.y, player.x, player.y) > 31) return true;
    state.score += p.value;
    state.energy = Math.min(100, state.energy + p.energy);
    state.danger = Math.max(0, state.danger - (p.kind === "gold" ? 5 : 1.2));
    burst(p.x, p.y, p.kind === "gold" ? 30 : 13, preyColor(p.kind));
    if (audio) audio.blip(p.kind === "gold" ? 980 : 610, 0.07, 0.05);
    return false;
  });
}

function updatePredators(dt) {
  for (const p of predators) {
    p.age += dt;
    p.warning -= dt;
    const d = Math.max(1, dist(p.x, p.y, player.x, player.y));
    const dx = (player.x - p.x) / d;
    const dy = (player.y - p.y) / d;
    const active = p.warning <= 0;
    const stealth = state.glow ? 1 : 0.34;
    const base = { angler: 92, squid: 62, eel: 185, maw: 84 }[p.kind];
    if (active) {
      p.vx += dx * base * (0.8 + state.danger / 160) * stealth * dt * 1.8;
      p.vy += dy * base * (0.8 + state.danger / 160) * stealth * dt * 1.8;
    } else {
      p.vx += Math.cos(p.phase + p.age) * 12 * dt;
      p.vy += Math.sin(p.phase + p.age) * 12 * dt;
    }
    const max = p.kind === "eel" ? 236 : 134;
    const len = Math.hypot(p.vx, p.vy);
    if (len > max) {
      p.vx = (p.vx / len) * max;
      p.vy = (p.vy / len) * max;
    }
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    if (active && d < (p.kind === "maw" ? 102 : 74)) endRun("The abyss found you");
  }
  predators = predators.filter((p) => p.age < 18 && dist(p.x, p.y, player.x, player.y) < 1350);
}

function updateParticles(dt) {
  if (state.glow && state.running) {
    for (let i = 0; i < 3; i += 1) burst(player.x + rand(-8, 8), player.y + rand(-8, 8), 1, choice(["#35f5ff", "#b86cff", "#ff67c7"]));
  }
  for (const p of particles) {
    p.life -= dt;
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    p.vx *= 0.985;
    p.vy *= 0.985;
  }
  for (const b of bubbles) {
    b.life -= dt;
    b.x += b.vx * dt;
    b.y += b.vy * dt;
  }
  particles = particles.filter((p) => p.life > 0);
  bubbles = bubbles.filter((b) => b.life > 0);
  camera.shake = Math.max(0, camera.shake - dt * 24);
}

function render() {
  const shakeX = camera.shake ? rand(-camera.shake, camera.shake) : 0;
  const shakeY = camera.shake ? rand(-camera.shake, camera.shake) : 0;
  camera.x = clamp(player.x - innerWidth / 2, 0, WORLD_W - innerWidth) + shakeX;
  camera.y = clamp(player.y - innerHeight / 2, 0, WORLD_H - innerHeight) + shakeY;
  ctx.clearRect(0, 0, innerWidth, innerHeight);
  drawBackground();
  ctx.save();
  ctx.translate(-camera.x, -camera.y);
  drawBiomeProps();
  drawPrey();
  drawPredators();
  drawParticles();
  drawPlayer();
  ctx.restore();
  drawDarkness();
}

function drawBackground() {
  const g = ctx.createLinearGradient(0, 0, 0, innerHeight);
  g.addColorStop(0, "#020817");
  g.addColorStop(0.5, "#03101f");
  g.addColorStop(1, "#01050d");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, innerWidth, innerHeight);
  ctx.save();
  ctx.translate(-camera.x * 0.25, -camera.y * 0.25);
  for (const dot of backgroundDots) {
    ctx.globalAlpha = dot.a;
    ctx.fillStyle = "#5bc9ff";
    ctx.beginPath();
    ctx.arc(dot.x, dot.y, dot.r, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
  ctx.globalAlpha = 1;
}

function drawBiomeProps() {
  for (const prop of biomeProps) {
    ctx.save();
    ctx.translate(prop.x, prop.y);
    ctx.rotate(prop.rot);
    ctx.scale(prop.s, prop.s);
    if (prop.type === "Jellyfish Forest") drawAmbientJelly();
    else if (prop.type === "Hydrothermal Vent Area") drawVent();
    else if (prop.type === "Ancient Ruins") drawRuin();
    else if (prop.type === "Abyssal Trench") drawRock();
    else drawFaintCoral();
    ctx.restore();
  }
}

function drawAmbientJelly() {
  glow(0, 0, 40, "#8b65ff", 0.12);
  ctx.strokeStyle = "rgba(120,245,255,.16)";
  ctx.lineWidth = 2;
  for (let i = 0; i < 5; i += 1) {
    ctx.beginPath();
    ctx.moveTo(-18 + i * 9, 10);
    ctx.quadraticCurveTo(-25 + i * 12, 50, -15 + i * 10, 92);
    ctx.stroke();
  }
}

function drawVent() {
  ctx.fillStyle = "rgba(35,50,72,.62)";
  ctx.beginPath();
  ctx.moveTo(-34, 66);
  ctx.lineTo(0, -18);
  ctx.lineTo(36, 66);
  ctx.closePath();
  ctx.fill();
  glow(0, -24, 34, "#ff65c7", 0.12);
}

function drawRuin() {
  ctx.fillStyle = "rgba(16,33,58,.42)";
  ctx.fillRect(-36, -78, 72, 156);
  glow(0, -82, 18, "#33edff", 0.13);
}

function drawRock() {
  ctx.fillStyle = "rgba(7,17,31,.58)";
  ctx.beginPath();
  ctx.moveTo(-60, 70);
  ctx.lineTo(-20, -45);
  ctx.lineTo(34, -28);
  ctx.lineTo(72, 70);
  ctx.closePath();
  ctx.fill();
}

function drawFaintCoral() {
  ctx.strokeStyle = "rgba(81,238,255,.13)";
  ctx.lineWidth = 5;
  for (let i = 0; i < 4; i += 1) {
    ctx.beginPath();
    ctx.moveTo(0, 50);
    ctx.quadraticCurveTo(-38 + i * 24, 0, -22 + i * 18, -58);
    ctx.stroke();
  }
}

function drawPrey() {
  for (const p of prey) {
    ctx.save();
    ctx.translate(p.x, p.y);
    ctx.rotate(Math.atan2(p.vy, p.vx) * 0.22);
    const pulse = 1 + Math.sin(state.t * 6 + p.id) * 0.12;
    glow(0, 0, p.size * 4, preyColor(p.kind), p.kind === "gold" ? 0.22 : 0.13);
    ctx.fillStyle = preyColor(p.kind);
    if (p.kind === "shrimp") {
      ellipse(0, 0, p.size * 1.6, p.size * pulse);
      ctx.beginPath();
      ctx.moveTo(-p.size, 0);
      ctx.lineTo(-p.size * 2, -p.size * 0.7);
      ctx.lineTo(-p.size * 2, p.size * 0.7);
      ctx.fill();
    } else if (p.kind === "jelly") {
      ellipse(0, 0, p.size * 1.3, p.size * 0.9 * pulse);
      ctx.strokeStyle = preyColor(p.kind);
      ctx.lineWidth = 2;
      for (let i = 0; i < 3; i += 1) {
        ctx.beginPath();
        ctx.moveTo(-8 + i * 8, p.size * 0.45);
        ctx.quadraticCurveTo(-12 + i * 8, p.size * 1.4, -7 + i * 8, p.size * 2.2);
        ctx.stroke();
      }
    } else {
      ellipse(0, 0, p.size * 1.4, p.size * pulse);
    }
    ctx.restore();
  }
}

function drawPredators() {
  for (const p of predators) {
    const d = dist(p.x, p.y, player.x, player.y);
    const alpha = p.warning > 0 ? 0.18 + Math.sin(p.age * 8) * 0.04 : clamp(1 - d / 760, 0.11, state.glow ? 0.88 : 0.52);
    ctx.save();
    ctx.translate(p.x, p.y);
    ctx.rotate(Math.atan2(p.vy, p.vx) * 0.08);
    ctx.globalAlpha = alpha;
    const scale = 1 + Math.sin(p.age * 2.1) * 0.025;
    ctx.scale(scale, scale);
    ctx.fillStyle = "#010207";
    ctx.strokeStyle = "rgba(5,12,22,.9)";
    if (p.kind === "angler") {
      ellipse(0, 0, 96, 48);
      ctx.beginPath();
      ctx.moveTo(-90, 0);
      ctx.lineTo(-52, -54);
      ctx.lineTo(-52, 54);
      ctx.fill();
      glow(54, -12, 18, "#ff58b8", 0.9);
    } else if (p.kind === "squid") {
      ellipse(0, 0, 68, 88);
      glow(18, -12, 32, "#a261ff", 0.72);
      ctx.lineWidth = 10;
      for (let i = 0; i < 6; i += 1) {
        ctx.beginPath();
        ctx.moveTo(-40 + i * 16, 60);
        ctx.quadraticCurveTo(-70 + i * 24, 100, -76 + i * 28, 150);
        ctx.stroke();
      }
    } else if (p.kind === "eel") {
      ellipse(0, 0, 124, 21);
      glow(92, -7, 14, "#68f7ff", 0.82);
    } else {
      ctx.beginPath();
      ctx.arc(0, 0, 128, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "rgba(230,248,255,.25)";
      for (let i = 0; i < 7; i += 1) {
        ctx.beginPath();
        ctx.moveTo(-50 + i * 17, -42);
        ctx.lineTo(-42 + i * 17, -12);
        ctx.lineTo(-58 + i * 17, -12);
        ctx.fill();
      }
    }
    ctx.restore();
  }
  ctx.globalAlpha = 1;
}

function drawParticles() {
  ctx.save();
  ctx.globalCompositeOperation = "lighter";
  for (const p of particles) {
    ctx.globalAlpha = clamp(p.life / p.maxLife, 0, 1);
    ctx.fillStyle = p.color;
    ctx.beginPath();
    ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
    ctx.fill();
  }
  for (const b of bubbles) {
    ctx.globalAlpha = clamp(b.life, 0, 0.45);
    ctx.strokeStyle = "#a9f7ff";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.arc(b.x, b.y, b.r, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.restore();
  ctx.globalAlpha = 1;
}

function drawPlayer() {
  ctx.save();
  ctx.translate(player.x, player.y);
  ctx.scale(player.facing, 1);
  if (state.glow) glow(4, -6, 118 + Math.sin(state.t * 3.5) * 8, "#42f5ff", 0.26);
  const bodyColor = ["#62dff6", "#88ffcf", "#ff86d2", "#d0a7ff"][save.creature] || "#62dff6";
  const squish = 1 + Math.sin(state.t * 5.6) * 0.035;
  ctx.fillStyle = "#359fc0";
  ctx.beginPath();
  ctx.moveTo(-28, 0);
  ctx.lineTo(-52, -17);
  ctx.lineTo(-52, 17);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = bodyColor;
  ellipse(0, 0, 24, 17 * squish);
  ctx.fillStyle = "rgba(215,252,255,.58)";
  ellipse(-5, 7, 17, 8);
  ctx.strokeStyle = "#6afff2";
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(8, -15);
  ctx.quadraticCurveTo(12, -28, 26, -38);
  ctx.stroke();
  glow(28, -40, state.glow ? 24 + Math.sin(state.t * 10) * 4 : 10, "#7bfff1", state.glow ? 0.9 : 0.42);
  ctx.fillStyle = "#fff";
  ctx.beginPath();
  ctx.arc(11, -6, 6, 0, Math.PI * 2);
  ctx.arc(25, -4, 5, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "#07111f";
  ctx.beginPath();
  ctx.arc(12, -5, 2.6, 0, Math.PI * 2);
  ctx.arc(26, -3, 2.2, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function drawDarkness() {
  const gradient = ctx.createRadialGradient(innerWidth / 2, innerHeight / 2, state.glow ? 120 : 40, innerWidth / 2, innerHeight / 2, state.glow ? 500 : 240);
  gradient.addColorStop(0, `rgba(0,3,10,${state.glow ? 0.06 : 0.2})`);
  gradient.addColorStop(1, `rgba(0,3,10,${clamp(0.68 + state.danger / 250, 0.68, 0.93)})`);
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, innerWidth, innerHeight);
  if (state.danger > 72) {
    ctx.fillStyle = `rgba(108,45,120,${(state.danger - 72) / 260})`;
    ctx.fillRect(0, 0, innerWidth, innerHeight);
  }
}

function glow(x, y, r, color, alpha) {
  ctx.save();
  ctx.globalCompositeOperation = "lighter";
  const g = ctx.createRadialGradient(x, y, 0, x, y, r);
  g.addColorStop(0, color);
  g.addColorStop(1, "rgba(0,0,0,0)");
  ctx.globalAlpha = alpha;
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function ellipse(x, y, rx, ry) {
  ctx.beginPath();
  ctx.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2);
  ctx.fill();
}

function preyColor(kind) {
  return { plankton: "#65ffff", jelly: "#b378ff", shrimp: "#ff78c9", gold: "#ffdc67" }[kind];
}

function updateHud() {
  document.getElementById("energyFill").style.transform = `scaleX(${state.energy / 100})`;
  document.getElementById("dangerFill").style.transform = `scaleX(${state.danger / 100})`;
  document.getElementById("scoreText").textContent = String(state.score);
  document.getElementById("depthText").textContent = `${Math.floor(state.depth)} m`;
  document.getElementById("biomeText").textContent = BIOMES[save.biome] || BIOMES[0];
  document.getElementById("runText").textContent =
    state.danger > 72 ? "Hide now" : state.glow ? "They see your light" : "Darkness is buying time";
}

function showMenu(gameOver = false) {
  const title = document.getElementById("menuTitle");
  const body = document.getElementById("menuBody");
  const start = document.getElementById("startButton");
  const grid = document.getElementById("upgradeGrid");
  title.textContent = gameOver ? state.reason : BIOMES[save.biome] || BIOMES[0];
  body.textContent = gameOver
    ? `Score ${state.score}. Depth ${Math.floor(state.depth)} m. Pearls ${save.pearls}. Spend pearls, then dive again.`
    : `Pearls ${save.pearls}. WASD or arrows move. Space glows. Shift dashes.`;
  start.textContent = gameOver ? "Dive Again" : "Start Run";
  grid.innerHTML = "";
  for (const upgrade of upgrades()) {
    const button = document.createElement("button");
    const canBuy = save.pearls >= upgrade.cost && upgrade.level < upgrade.max;
    button.className = `upgrade ${canBuy ? "can-buy" : ""}`;
    button.disabled = !canBuy;
    button.innerHTML = `<strong>${upgrade.name} ${upgrade.level}/${upgrade.max}</strong><small>${upgrade.description}<br>Cost ${upgrade.cost} pearls</small>`;
    button.addEventListener("click", () => {
      if (!canBuy) return;
      save.pearls -= upgrade.cost;
      save[upgrade.key] += 1;
      saveProgress();
      if (audio) audio.blip(680, 0.12, 0.08);
      showMenu(gameOver);
    });
    grid.appendChild(button);
  }
  document.getElementById("menu").classList.remove("hidden");
}

function upgrades() {
  return [
    ["glowEfficiency", "Glow Efficiency", "Glow drains less energy.", 5, 4 + save.glowEfficiency * 4],
    ["dashSpeed", "Dash Burst", "Dash farther and recovers sooner.", 5, 5 + save.dashSpeed * 5],
    ["magnet", "Gentle Magnet", "Snacks notice you from farther away.", 4, 6 + save.magnet * 6],
    ["calmPulse", "Calm Pulse", "Hiding lowers danger faster.", 4, 6 + save.calmPulse * 6],
    ["creature", "New Creature", "Unlock cuter glow bodies.", 3, 10 + save.creature * 10],
    ["biome", "Deep Biome", "Dive into stranger waters.", BIOMES.length - 1, 14 + save.biome * 12],
  ].map(([key, name, description, max, cost]) => ({ key, name, description, max, cost, level: save[key] }));
}

function loop(now) {
  const dt = Math.min((now - last) / 1000, 0.033);
  last = now;
  update(dt);
  render();
  requestAnimationFrame(loop);
}

addEventListener("resize", resize);
addEventListener("keydown", (e) => {
  if (e.key === " " && !e.repeat) input.glowToggle = !input.glowToggle;
  input.keys.add(e.key.toLowerCase());
  if ([" ", "arrowup", "arrowdown", "arrowleft", "arrowright"].includes(e.key.toLowerCase())) e.preventDefault();
  if (audio) audio.start();
});
addEventListener("keyup", (e) => input.keys.delete(e.key.toLowerCase()));
canvas.addEventListener("pointerdown", (e) => {
  if (!audio) audio = makeAudio();
  audio.start();
  if (e.clientX < innerWidth * 0.58) {
    input.pointer.active = true;
    input.pointer.x = e.clientX;
    input.pointer.y = e.clientY;
  }
});
canvas.addEventListener("pointermove", (e) => {
  if (!input.pointer.active) return;
  input.pointer.x = e.clientX;
  input.pointer.y = e.clientY;
});
canvas.addEventListener("pointerup", () => {
  input.pointer.active = false;
});
document.getElementById("startButton").addEventListener("click", startRun);
document.getElementById("glowButton").addEventListener("pointerdown", (e) => {
  e.preventDefault();
  input.mobileGlow = true;
  if (!audio) audio = makeAudio();
  audio.start();
});
document.getElementById("glowButton").addEventListener("pointerup", () => {
  input.mobileGlow = false;
});
document.getElementById("dashButton").addEventListener("pointerdown", (e) => {
  e.preventDefault();
  input.dashQueued = true;
  if (!audio) audio = makeAudio();
  audio.start();
});

resize();
initWorld();
showMenu(false);
requestAnimationFrame(loop);
