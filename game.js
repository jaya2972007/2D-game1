(() => {
  "use strict";

  const canvas = document.getElementById("game-canvas");
  const ctx = canvas.getContext("2d");

  const scoreEl = document.getElementById("score-val");
  const comboEl = document.getElementById("combo-val");
  const levelEl = document.getElementById("level-val");
  const livesEl = document.getElementById("lives-val");
  const bestEl = document.getElementById("best-val");
  const muteBtn = document.getElementById("mute-btn");
  const pauseBtn = document.getElementById("pause-btn");
  const overlay = document.getElementById("overlay");
  const overlayTitle = document.getElementById("overlay-title");
  const overlayDesc = document.getElementById("overlay-desc");
  const overlayStats = document.getElementById("overlay-stats");
  const finalScoreEl = document.getElementById("final-score");
  const finalRoutedEl = document.getElementById("final-routed");
  const startBtn = document.getElementById("start-btn");

  const W = canvas.width;
  const H = canvas.height;

  // 4 parallel railway lanes
  const LANES = [115, 235, 355, 475];
  const STATION_X = W - 92;
  const SPAWN_X = -65;

  const COLORS = [
    { name: "RED", main: "#ef4444", dark: "#991b1b", glow: "rgba(239, 68, 68, 0.35)" },
    { name: "BLUE", main: "#3b82f6", dark: "#1e40af", glow: "rgba(59, 130, 246, 0.35)" },
    { name: "GREEN", main: "#22c55e", dark: "#166534", glow: "rgba(34, 197, 94, 0.35)" },
    { name: "GOLD", main: "#f59e0b", dark: "#92400e", glow: "rgba(245, 158, 11, 0.35)" }
  ];

  // 6 interactive switches connecting adjacent lanes
  const SWITCH_DEFS = [
    { id: 1, x: 250, fromLane: 0, toLane: 1 },
    { id: 2, x: 380, fromLane: 1, toLane: 2 },
    { id: 3, x: 510, fromLane: 2, toLane: 3 },
    { id: 4, x: 640, fromLane: 1, toLane: 0 },
    { id: 5, x: 760, fromLane: 2, toLane: 1 },
    { id: 6, x: 880, fromLane: 3, toLane: 2 }
  ];

  const SWITCH_SPAN = 90;

  let audioCtx = null;
  let muted = false;

  function playTone(freq, duration, type = "sine", volume = 0.08) {
    if (muted) return;
    if (!audioCtx) {
      const AudioContext = window.AudioContext || window.webkitAudioContext;
      if (!AudioContext) return;
      audioCtx = new AudioContext();
    }
    if (audioCtx.state === "suspended") {
      audioCtx.resume();
    }
    const osc = audioCtx.createOscillator();
    const gain = audioCtx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, audioCtx.currentTime);
    gain.gain.setValueAtTime(volume, audioCtx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + duration);
    osc.connect(gain);
    gain.connect(audioCtx.destination);
    osc.start();
    osc.stop(audioCtx.currentTime + duration);
  }

  const state = {
    running: false,
    paused: false,
    score: 0,
    combo: 1,
    level: 1,
    lives: 3,
    routed: 0,
    best: Number(localStorage.getItem("train_switch_best") || 0),
    spawnTimer: 0,
    spawnInterval: 2.5,
    trains: [],
    switches: [],
    particles: [],
    popups: [],
    lastTime: 0
  };

  bestEl.textContent = state.best;

  function resetGame() {
    state.score = 0;
    state.combo = 1;
    state.level = 1;
    state.lives = 3;
    state.routed = 0;
    state.spawnTimer = 0.8;
    state.spawnInterval = 2.6;
    state.trains = [];
    state.particles = [];
    state.popups = [];
    state.switches = SWITCH_DEFS.map((s) => ({
      ...s,
      active: false // false = straight, true = diverging
    }));
    updateHUD();
  }

  function updateHUD() {
    scoreEl.textContent = state.score;
    comboEl.textContent = `x${state.combo}`;
    levelEl.textContent = state.level;
    livesEl.textContent = state.lives;
    bestEl.textContent = state.best;
  }

  function addPopup(x, y, text, color) {
    state.popups.push({ x, y, text, color, life: 1.0 });
  }

  function addSmoke(x, y, count = 1) {
    for (let i = 0; i < count; i++) {
      state.particles.push({
        x: x + (Math.random() - 0.5) * 6,
        y: y + (Math.random() - 0.5) * 6,
        vx: -20 - Math.random() * 25,
        vy: -18 - Math.random() * 20,
        r: 4 + Math.random() * 5,
        life: 0.7 + Math.random() * 0.4,
        maxLife: 1.1
      });
    }
  }

  function spawnTrain() {
    const lane = Math.floor(Math.random() * LANES.length);
    // Avoid spawning on top of another train near the entrance
    const blocked = state.trains.some((t) => t.lane === lane && t.x < 120);
    if (blocked) return;

    const colorIdx = Math.floor(Math.random() * COLORS.length);
    const isExpress = state.level >= 2 && Math.random() < 0.28;
    const baseSpeed = 105 + state.level * 12;
    const speed = isExpress ? baseSpeed * 1.38 : baseSpeed * (0.9 + Math.random() * 0.2);

    state.trains.push({
      x: SPAWN_X,
      y: LANES[lane],
      lane,
      targetLane: lane,
      switching: null, // { fromLane, toLane, startX, endX }
      colorIdx,
      speed,
      isExpress,
      width: isExpress ? 74 : 62,
      height: 28,
      smokeTimer: 0
    });
  }

  function toggleSwitch(id) {
    if (!state.running || state.paused) return;
    const sw = state.switches.find((s) => s.id === id);
    if (!sw) return;
    sw.active = !sw.active;
    playTone(sw.active ? 520 : 380, 0.08, "triangle", 0.09);
  }

  function getCanvasCoords(evt) {
    const rect = canvas.getBoundingClientRect();
    const scaleX = W / rect.width;
    const scaleY = H / rect.height;
    return {
      x: (evt.clientX - rect.left) * scaleX,
      y: (evt.clientY - rect.top) * scaleY
    };
  }

  canvas.addEventListener("click", (evt) => {
    if (!state.running || state.paused) return;
    const pos = getCanvasCoords(evt);
    for (const sw of state.switches) {
      const sy = LANES[sw.fromLane];
      const dx = pos.x - sw.x;
      const dy = pos.y - sy;
      if (Math.hypot(dx, dy) <= 34) {
        toggleSwitch(sw.id);
        break;
      }
    }
  });

  window.addEventListener("keydown", (evt) => {
    if (evt.key >= "1" && evt.key <= "6") {
      toggleSwitch(Number(evt.key));
    } else if (evt.key.toLowerCase() === "p") {
      if (state.running) togglePause();
    }
  });

  function togglePause() {
    state.paused = !state.paused;
    pauseBtn.textContent = state.paused ? "▶" : "⏸";
    if (state.paused) {
      overlayTitle.textContent = "PAUSED";
      overlayDesc.textContent = "Press P or click Resume to continue the race.";
      overlayStats.classList.add("hidden");
      startBtn.textContent = "RESUME";
      overlay.classList.remove("hidden");
    } else {
      overlay.classList.add("hidden");
      state.lastTime = performance.now();
      requestAnimationFrame(loop);
    }
  }

  pauseBtn.addEventListener("click", () => {
    if (state.running) togglePause();
  });

  muteBtn.addEventListener("click", () => {
    muted = !muted;
    muteBtn.textContent = muted ? "🔇" : "🔊";
  });

  startBtn.addEventListener("click", () => {
    if (state.paused && state.running) {
      togglePause();
      return;
    }
    resetGame();
    state.running = true;
    state.paused = false;
    pauseBtn.textContent = "⏸";
    overlay.classList.add("hidden");
    state.lastTime = performance.now();
    requestAnimationFrame(loop);
  });

  function endGame() {
    state.running = false;
    if (state.score > state.best) {
      state.best = state.score;
      localStorage.setItem("train_switch_best", String(state.best));
    }
    updateHUD();
    overlayTitle.textContent = "RACE OVER";
    overlayDesc.textContent = "Too many derailments! Ready for another run?";
    finalScoreEl.textContent = state.score;
    finalRoutedEl.textContent = state.routed;
    overlayStats.classList.remove("hidden");
    startBtn.textContent = "PLAY AGAIN";
    overlay.classList.remove("hidden");
  }

  function update(dt) {
    state.spawnTimer -= dt;
    if (state.spawnTimer <= 0) {
      spawnTrain();
      state.spawnTimer = state.spawnInterval;
    }

    // Update trains
    for (let i = state.trains.length - 1; i >= 0; i--) {
      const t = state.trains[i];
      const prevX = t.x;
      t.x += t.speed * dt;

      t.smokeTimer -= dt;
      if (t.smokeTimer <= 0) {
        addSmoke(t.x - t.width * 0.3, t.y - 14, 1);
        t.smokeTimer = t.isExpress ? 0.06 : 0.11;
      }

      // Check if train enters an active switch
      if (!t.switching) {
        for (const sw of state.switches) {
          if (sw.active && sw.fromLane === t.lane && prevX < sw.x && t.x >= sw.x) {
            t.switching = {
              fromLane: sw.fromLane,
              toLane: sw.toLane,
              startX: sw.x,
              endX: sw.x + SWITCH_SPAN
            };
            break;
          }
        }
      }

      // Interpolate Y while switching lanes
      if (t.switching) {
        const progress = Math.min(
          1,
          (t.x - t.switching.startX) / (t.switching.endX - t.switching.startX)
        );
        const y0 = LANES[t.switching.fromLane];
        const y1 = LANES[t.switching.toLane];
        // Smoothstep interpolation
        const ease = progress * progress * (3 - 2 * progress);
        t.y = y0 + (y1 - y0) * ease;
        if (progress >= 1) {
          t.lane = t.switching.toLane;
          t.y = LANES[t.lane];
          t.switching = null;
        }
      } else {
        t.y = LANES[t.lane];
      }

      // Check arrival at station
      if (t.x >= STATION_X) {
        if (t.lane === t.colorIdx) {
          const pts = (t.isExpress ? 150 : 100) * state.combo;
          state.score += pts;
          state.routed += 1;
          state.combo = Math.min(8, state.combo + 1);
          state.level = 1 + Math.floor(state.routed / 6);
          state.spawnInterval = Math.max(1.05, 2.6 - (state.level - 1) * 0.18);
          addPopup(STATION_X - 20, t.y - 20, `+${pts}`, COLORS[t.colorIdx].main);
          playTone(660, 0.12, "sine", 0.09);
        } else {
          state.combo = 1;
          state.lives -= 1;
          addPopup(STATION_X - 20, t.y - 20, "WRONG STATION!", "#ef4444");
          playTone(150, 0.25, "sawtooth", 0.1);
        }
        state.trains.splice(i, 1);
        updateHUD();
        if (state.lives <= 0) {
          endGame();
          return;
        }
      }
    }

    // Check train-to-train collisions
    for (let i = 0; i < state.trains.length; i++) {
      for (let j = i + 1; j < state.trains.length; j++) {
        const a = state.trains[i];
        const b = state.trains[j];
        if (Math.abs(a.x - b.x) < (a.width + b.width) * 0.44 && Math.abs(a.y - b.y) < 22) {
          addSmoke((a.x + b.x) / 2, (a.y + b.y) / 2, 12);
          addPopup((a.x + b.x) / 2, (a.y + b.y) / 2 - 20, "CRASH!", "#ef4444");
          playTone(110, 0.35, "sawtooth", 0.12);
          state.trains.splice(j, 1);
          state.trains.splice(i, 1);
          state.combo = 1;
          state.lives -= 1;
          updateHUD();
          if (state.lives <= 0) {
            endGame();
            return;
          }
          i--;
          break;
        }
      }
    }

    // Update particles
    for (let i = state.particles.length - 1; i >= 0; i--) {
      const p = state.particles[i];
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.r += 8 * dt;
      p.life -= dt;
      if (p.life <= 0) state.particles.splice(i, 1);
    }

    // Update popups
    for (let i = state.popups.length - 1; i >= 0; i--) {
      const pop = state.popups[i];
      pop.y -= 32 * dt;
      pop.life -= dt;
      if (pop.life <= 0) state.popups.splice(i, 1);
    }
  }

  function drawTracks() {
    // Background sleepers & rails for each lane
    for (let i = 0; i < LANES.length; i++) {
      const y = LANES[i];

      // Wooden sleepers
      ctx.fillStyle = "#334155";
      for (let x = 10; x < STATION_X; x += 24) {
        ctx.fillRect(x, y - 13, 6, 26);
      }

      // Steel rails
      ctx.strokeStyle = "#64748b";
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(0, y - 8);
      ctx.lineTo(STATION_X, y - 8);
      ctx.moveTo(0, y + 8);
      ctx.lineTo(STATION_X, y + 8);
      ctx.stroke();
    }

    // Draw crossover switch tracks
    for (const sw of state.switches) {
      const y0 = LANES[sw.fromLane];
      const y1 = LANES[sw.toLane];
      const x0 = sw.x;
      const x1 = sw.x + SWITCH_SPAN;

      ctx.save();
      ctx.lineWidth = sw.active ? 5 : 3;
      ctx.strokeStyle = sw.active ? "#f59e0b" : "#475569";
      if (sw.active) {
        ctx.shadowColor = "rgba(245, 158, 11, 0.6)";
        ctx.shadowBlur = 10;
      }

      ctx.beginPath();
      ctx.moveTo(x0, y0);
      ctx.bezierCurveTo(x0 + SWITCH_SPAN * 0.5, y0, x0 + SWITCH_SPAN * 0.5, y1, x1, y1);
      ctx.stroke();
      ctx.restore();

      // Switch node button
      ctx.save();
      ctx.beginPath();
      ctx.arc(x0, y0, 15, 0, Math.PI * 2);
      ctx.fillStyle = sw.active ? "#f59e0b" : "#1e293b";
      ctx.fill();
      ctx.lineWidth = 2.5;
      ctx.strokeStyle = sw.active ? "#fef3c7" : "#94a3b8";
      ctx.stroke();

      ctx.fillStyle = sw.active ? "#0f172a" : "#f8fafc";
      ctx.font = "bold 12px Segoe UI, sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(String(sw.id), x0, y0 + 0.5);
      ctx.restore();
    }
  }

  function drawStations() {
    for (let i = 0; i < COLORS.length; i++) {
      const y = LANES[i];
      const c = COLORS[i];

      ctx.save();
      ctx.fillStyle = c.dark;
      ctx.strokeStyle = c.main;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.roundRect(STATION_X, y - 28, 78, 56, 8);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = "#f8fafc";
      ctx.font = "bold 12px Segoe UI, sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(c.name, STATION_X + 39, y);
      ctx.restore();
    }
  }

  function drawTrains() {
    for (const t of state.trains) {
      const c = COLORS[t.colorIdx];
      ctx.save();
      ctx.translate(t.x, t.y);

      // Headlight beam
      const grad = ctx.createLinearGradient(t.width / 2, 0, t.width / 2 + 55, 0);
      grad.addColorStop(0, "rgba(254, 240, 138, 0.45)");
      grad.addColorStop(1, "rgba(254, 240, 138, 0)");
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.moveTo(t.width / 2, -6);
      ctx.lineTo(t.width / 2 + 55, -18);
      ctx.lineTo(t.width / 2 + 55, 18);
      ctx.lineTo(t.width / 2, 6);
      ctx.closePath();
      ctx.fill();

      // Train body
      ctx.fillStyle = c.main;
      ctx.strokeStyle = "#f8fafc";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.roundRect(-t.width / 2, -t.height / 2, t.width, t.height, 6);
      ctx.fill();
      ctx.stroke();

      // Cabin window
      ctx.fillStyle = "#0f172a";
      ctx.fillRect(t.width / 2 - 18, -t.height / 2 + 5, 11, t.height - 10);

      // Express stripe
      if (t.isExpress) {
        ctx.fillStyle = "#fef08a";
        ctx.fillRect(-t.width / 2 + 6, -3, t.width - 28, 6);
      }

      ctx.restore();
    }
  }

  function drawParticlesAndPopups() {
    for (const p of state.particles) {
      ctx.save();
      ctx.globalAlpha = Math.max(0, p.life / p.maxLife) * 0.45;
      ctx.fillStyle = "#cbd5e1";
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    for (const pop of state.popups) {
      ctx.save();
      ctx.globalAlpha = Math.min(1, pop.life * 1.5);
      ctx.fillStyle = pop.color;
      ctx.font = "bold 16px Segoe UI, sans-serif";
      ctx.textAlign = "center";
      ctx.fillText(pop.text, pop.x, pop.y);
      ctx.restore();
    }
  }

  function render() {
    ctx.clearRect(0, 0, W, H);
    drawTracks();
    drawStations();
    drawTrains();
    drawParticlesAndPopups();
  }

  function loop(now) {
    if (!state.running || state.paused) return;
    const dt = Math.min(0.05, (now - state.lastTime) / 1000);
    state.lastTime = now;

    update(dt);
    render();

    if (state.running && !state.paused) {
      requestAnimationFrame(loop);
    }
  }

  // Initial static render behind start overlay
  resetGame();
  render();
})();
