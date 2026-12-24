(() => {
  "use strict";

  const canvas = document.getElementById("game-canvas");
  const ctx = canvas.getContext("2d");

  const scoreEl = document.getElementById("score-val");
  const tierEl = document.getElementById("tier-val");
  const comboEl = document.getElementById("combo-val");
  const levelEl = document.getElementById("level-val");
  const trainStatusEl = document.getElementById("train-status-val");
  const livesEl = document.getElementById("lives-val");
  const bestEl = document.getElementById("best-val");
  const muteBtn = document.getElementById("mute-btn");
  const pauseBtn = document.getElementById("pause-btn");
  const restartBtn = document.getElementById("restart-btn");
  const overlay = document.getElementById("overlay");
  const overlayTitle = document.getElementById("overlay-title");
  const overlayDesc = document.getElementById("overlay-desc");
  const overlayStats = document.getElementById("overlay-stats");
  const finalScoreEl = document.getElementById("final-score");
  const finalRoutedEl = document.getElementById("final-routed");
  const startBtn = document.getElementById("start-btn");
  const lvl1Btn = document.getElementById("lvl1-btn");
  const lvl2Btn = document.getElementById("lvl2-btn");

  const W = canvas.width;
  const H = canvas.height;

  // 2 parallel railway lanes: Blue (top) and Red (bottom)
  const LANES = [195, 385];
  const FINISH_X = W - 110;
  const SPAWN_X = -65;

  const COLORS = [
    { name: "BLUE", main: "#3b82f6", dark: "#1e40af", rail: "#60a5fa", glow: "rgba(59, 130, 246, 0.35)" },
    { name: "RED", main: "#ef4444", dark: "#991b1b", rail: "#f87171", glow: "rgba(239, 68, 68, 0.35)" }
  ];

  // Level 1: 2 junctions (Training)
  const SWITCH_DEFS_L1 = [
    { id: 1, x: 330, fromLane: 0, toLane: 1 },
    { id: 2, x: 670, fromLane: 1, toLane: 0 }
  ];

  // Level 2: 4 junctions (Challenge)
  const SWITCH_DEFS_L2 = [
    { id: 1, x: 220, fromLane: 0, toLane: 1 },
    { id: 2, x: 420, fromLane: 1, toLane: 0 },
    { id: 3, x: 620, fromLane: 0, toLane: 1 },
    { id: 4, x: 800, fromLane: 1, toLane: 0 }
  ];

  const SWITCH_SPAN = 120;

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
    selectedLevel: 1,
    lives: 3,
    routed: 0,
    best: Number(localStorage.getItem("train_switch_best") || 0),
    spawnTimer: 0,
    spawnInterval: 2.5,
    trains: [],
    switches: [],
    blockers: [],
    particles: [],
    popups: [],
    statusAlert: null, // { text, timer }
    lastTime: 0
  };

  bestEl.textContent = state.best;

  function getSwitchDefsForLevel(level) {
    return level >= 2 ? SWITCH_DEFS_L2 : SWITCH_DEFS_L1;
  }

  function resetGame() {
    state.score = 0;
    state.combo = 1;
    state.level = state.selectedLevel;
    state.lives = 3;
    state.routed = 0;
    state.spawnTimer = 0.8;
    state.spawnInterval = state.level === 1 ? 4.5 : 2.3;
    state.trains = [];
    state.particles = [];
    state.popups = [];
    state.statusAlert = null;
    state.switches = getSwitchDefsForLevel(state.level).map((s) => ({
      ...s,
      active: false // false = straight, true = diverging
    }));
    state.blockers =
      state.level >= 2
        ? [
            { x: 320, y: 290, centerY: 290, amplitude: 105, speed: 1.5, phase: 0, width: 22, height: 42 },
            { x: 710, y: 290, centerY: 290, amplitude: 105, speed: 1.5, phase: Math.PI, width: 22, height: 42 }
          ]
        : [];
    updateHUD();
  }
    // Update popups
    for (let i = state.popups.length - 1; i >= 0; i--) {
      const pop = state.popups[i];
      pop.y -= 32 * dt;
      pop.life -= dt;
      if (pop.life <= 0) state.popups.splice(i, 1);
    }

    if (state.statusAlert && state.statusAlert.timer > 0) {
      state.statusAlert.timer -= dt;
    }

    updateHUD();
  }

  function getTierName(level) {
    if (level >= 7) return "LEGEND";
    if (level >= 5) return "MASTER";
    if (level >= 3) return "EXPRESS";
    if (level === 2) return "ROOKIE";
    return "TRAINING";
  }

  function getTrainStatusText() {
    if (!state.running) return "READY";
    if (state.paused) return "PAUSED";
    if (state.statusAlert && state.statusAlert.timer > 0) return state.statusAlert.text;
    if (state.trains.some((t) => t.switching)) return "SWITCHING";
    if (state.trains.length > 0) {
      const leadX = Math.max(...state.trains.map((t) => t.x));
      const pct = Math.max(0, Math.min(100, Math.round((leadX / FINISH_X) * 100)));
      return `PROGRESS ${pct}%`;
    }
    return "CLEAR";
  }

  function updateHUD() {
    scoreEl.textContent = state.score;
    tierEl.textContent = getTierName(state.level);
    comboEl.textContent = `x${state.combo}`;
    levelEl.textContent = state.level;
    trainStatusEl.textContent = getTrainStatusText();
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
    const isPlayer = colorIdx === 0;
    const isTraining = state.level === 1;
    const isExpress = !isTraining && state.level >= 2 && Math.random() < 0.28;
    const baseSpeed = isTraining ? 65 : 105 + state.level * 12;
    const speed = isPlayer
      ? isTraining
        ? baseSpeed
        : isExpress
          ? baseSpeed * 1.42
          : baseSpeed * 1.12
      : isTraining
        ? 48
        : isExpress
          ? baseSpeed * 1.38
          : baseSpeed * 1.18;

    state.trains.push({
      x: SPAWN_X,
      y: LANES[lane],
      angle: 0,
      lane,
      targetLane: lane,
      switching: null, // { fromLane, toLane, startX, endX }
      colorIdx,
      role: isPlayer ? "PLAYER" : "RIVAL",
      speed,
      isExpress,
      width: isExpress ? 78 : 66,
      height: 28,
      smokeTimer: 0
    });
  }

  function setStatusAlert(text, duration = 1.4) {
    state.statusAlert = { text, timer: duration };
  }

  function toggleSwitch(id) {
    if (!state.running || state.paused) return;
    const sw = state.switches.find((s) => s.id === id);
    if (!sw) return;

    // Prevent switching if a train is currently crossing this junction
    const trainInJunction = state.trains.some(
      (t) => t.switching && t.switching.startX === sw.x
    );
    if (trainInJunction) {
      addPopup(sw.x, LANES[sw.fromLane] - 32, "INVALID ROUTE: OCCUPIED!", "#ef4444");
      setStatusAlert("INVALID ROUTE!");
      playTone(180, 0.2, "sawtooth", 0.1);
      updateHUD();
      return;
    }

    // Warn if activating this switch routes directly into a train in the merge zone
    if (!sw.active) {
      const mergeBlocked = state.trains.some(
        (t) => t.lane === sw.toLane && t.x > sw.x - 20 && t.x < sw.x + SWITCH_SPAN + 45
      );
      if (mergeBlocked) {
        addPopup(sw.x, LANES[sw.fromLane] - 32, "INVALID ROUTE: BLOCKED!", "#ef4444");
        setStatusAlert("INVALID ROUTE!");
        playTone(180, 0.2, "sawtooth", 0.1);
        updateHUD();
        return;
      }
    }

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
    if (evt.key >= "1" && evt.key <= "4") {
      toggleSwitch(Number(evt.key));
    } else if (evt.key.toLowerCase() === "p") {
      if (state.running) togglePause();
    } else if (evt.key.toLowerCase() === "r") {
      restartGame();
    }
  });

  function togglePause() {
    state.paused = !state.paused;
    pauseBtn.textContent = state.paused ? "▶" : "⏸";
    if (state.paused) {
      overlayTitle.textContent = "PAUSED";
      overlayTitle.style.color = "#f59e0b";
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

  function startGame() {
    resetGame();
    state.running = true;
    state.paused = false;
    pauseBtn.textContent = "⏸";
    overlay.classList.add("hidden");
    if (state.statusAlert && state.statusAlert.timer > 0) {
      state.statusAlert.timer -= dt;
    }

    updateHUD();
    render();
    state.lastTime = performance.now();
    requestAnimationFrame(loop);
  }

  function restartGame() {
    startGame();
  }

  function selectLevel(lvl) {
    state.selectedLevel = lvl;
    lvl1Btn.classList.toggle("active", lvl === 1);
    lvl2Btn.classList.toggle("active", lvl === 2);
    resetGame();
    render();
  }

  lvl1Btn.addEventListener("click", () => selectLevel(1));
  lvl2Btn.addEventListener("click", () => selectLevel(2));

  restartBtn.addEventListener("click", restartGame);

  startBtn.addEventListener("click", () => {
    if (state.paused && state.running) {
      togglePause();
      return;
    }
    startGame();
  });

  function finishRace(winnerRole) {
    state.running = false;
    if (state.score > state.best) {
      state.best = state.score;
      localStorage.setItem("train_switch_best", String(state.best));
    }
    updateHUD();

    if (winnerRole === "PLAYER") {
      overlayTitle.textContent = "VICTORY!";
      overlayTitle.style.color = "#22c55e";
      overlayDesc.textContent = "Your Player train reached the finish line first!";
      setStatusAlert("PLAYER WINS!", 3.0);
      playTone(784, 0.18, "sine", 0.1);
    } else {
      overlayTitle.textContent = "DEFEAT!";
      overlayTitle.style.color = "#ef4444";
      overlayDesc.textContent = "The Rival train reached the finish line first. Try again!";
      setStatusAlert("RIVAL WINS!", 3.0);
      playTone(150, 0.3, "sawtooth", 0.1);
    }

    finalScoreEl.textContent = state.score;
    finalRoutedEl.textContent = state.routed;
    overlayStats.classList.remove("hidden");
    startBtn.textContent = "PLAY AGAIN";
    overlay.classList.remove("hidden");
  }

  function endGame() {
    state.running = false;
    if (state.score > state.best) {
      state.best = state.score;
      localStorage.setItem("train_switch_best", String(state.best));
    }
    updateHUD();
    overlayTitle.textContent = "RACE OVER";
    overlayTitle.style.color = "#f59e0b";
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

      // Check if player's train enters an active switch
      if (!t.switching && t.role === "PLAYER") {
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

      // Interpolate Y and track alignment angle while switching lanes
      if (t.switching) {
        const span = t.switching.endX - t.switching.startX;
        const progress = Math.min(1, (t.x - t.switching.startX) / span);
        const y0 = LANES[t.switching.fromLane];
        const y1 = LANES[t.switching.toLane];
        const dy = y1 - y0;
        // Smoothstep position and its derivative for tangent angle
        const ease = progress * progress * (3 - 2 * progress);
        const dEase = 6 * progress * (1 - progress);
        const minY = Math.min(y0, y1);
        const maxY = Math.max(y0, y1);
        t.y = Math.max(minY, Math.min(maxY, y0 + dy * ease));
        t.angle = Math.atan2(dy * dEase, span);
        if (progress >= 1) {
          t.lane = t.switching.toLane;
          t.y = LANES[t.lane];
          t.angle = 0;
          t.switching = null;
        }
      } else {
        t.y = LANES[t.lane];
        t.angle = 0;
      }

      // Check arrival at shared finish line — first train across wins!
      if (t.x >= FINISH_X) {
        if (t.role === "PLAYER") {
          const pts = (t.isExpress ? 150 : 100) * state.combo;
          state.score += pts;
          state.routed += 1;
          state.combo = Math.min(8, state.combo + 1);
          state.level = 1 + Math.floor(state.routed / 6);
          state.spawnInterval = state.level === 1 ? 4.5 : Math.max(1.05, 2.6 - (state.level - 1) * 0.18);
          addPopup(FINISH_X - 30, t.y - 24, `PLAYER WINS! +${pts}`, "#22c55e");
        } else {
          addPopup(FINISH_X - 30, t.y - 24, "RIVAL WINS!", "#ef4444");
        }
        finishRace(t.role);
        return;
      }
        if (state.statusAlert && state.statusAlert.timer > 0) {
      state.statusAlert.timer -= dt;
    }

    updateHUD();
      }
    }

    // Update moving blockers smoothly (Level 2+)
    for (const b of state.blockers) {
      b.phase += b.speed * dt;
      b.y = b.centerY + Math.sin(b.phase) * b.amplitude;
    }

    // Check train-to-blocker collisions
    for (let i = state.trains.length - 1; i >= 0; i--) {
      const t = state.trains[i];
      let hitBlocker = false;
      for (const b of state.blockers) {
        if (
          Math.abs(t.x - b.x) < t.width * 0.45 + b.width * 0.5 &&
          Math.abs(t.y - b.y) < t.height * 0.45 + b.height * 0.5
        ) {
          hitBlocker = true;
          break;
        }
      }
      if (hitBlocker) {
        addSmoke(t.x, t.y, 10);
        addPopup(t.x, t.y - 22, "BLOCKER CRASH!", "#ef4444");
        setStatusAlert("BLOCKER CRASH!");
        playTone(120, 0.3, "sawtooth", 0.12);
        state.trains.splice(i, 1);
        state.combo = 1;
        state.lives -= 1;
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
          if (state.statusAlert && state.statusAlert.timer > 0) {
      state.statusAlert.timer -= dt;
    }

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

    if (state.statusAlert && state.statusAlert.timer > 0) {
      state.statusAlert.timer -= dt;
    }

    updateHUD();
  }

  function drawTracks() {
    // Background sleepers & colored rails for Blue (top) and Red (bottom) tracks
    for (let i = 0; i < LANES.length; i++) {
      const y = LANES[i];
      const c = COLORS[i];

      // Wooden sleepers
      ctx.fillStyle = "#334155";
      for (let x = 10; x < FINISH_X; x += 26) {
        ctx.fillRect(x, y - 15, 7, 30);
      }

      // Colored steel rails
      ctx.save();
      ctx.strokeStyle = c.rail;
      ctx.shadowColor = c.glow;
      ctx.shadowBlur = 8;
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(0, y - 9);
      ctx.lineTo(FINISH_X, y - 9);
      ctx.moveTo(0, y + 9);
      ctx.lineTo(FINISH_X, y + 9);
      ctx.stroke();
      ctx.restore();
    }

    // Draw 2 crossover junction tracks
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

      // Junction node button with clear direction indicator
      const dirArrow = !sw.active ? "→" : y1 > y0 ? "↘" : "↗";
      ctx.save();
      ctx.beginPath();
      ctx.arc(x0, y0, 19, 0, Math.PI * 2);
      ctx.fillStyle = sw.active ? "#f59e0b" : "#1e293b";
      ctx.fill();
      ctx.lineWidth = 2.5;
      ctx.strokeStyle = sw.active ? "#fef3c7" : "#60a5fa";
      ctx.stroke();

      ctx.fillStyle = sw.active ? "#0f172a" : "#f8fafc";
      ctx.font = "bold 15px Segoe UI, sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(dirArrow, x0, y0 + 0.5);

      // Small switch number badge above the node
      ctx.fillStyle = "#94a3b8";
      ctx.font = "bold 11px Segoe UI, sans-serif";
      ctx.fillText(`SW ${sw.id}`, x0, y0 - 27);
      ctx.restore();
    }
  }

  function drawStations() {
    // Shared finish line spanning both tracks
    const topY = LANES[0] - 55;
    const bottomY = LANES[1] + 55;
    const height = bottomY - topY;
    const cellSize = 14;
    const cols = 2;

    ctx.save();
    for (let row = 0; row * cellSize < height; row++) {
      for (let col = 0; col < cols; col++) {
        ctx.fillStyle = (row + col) % 2 === 0 ? "#f8fafc" : "#0f172a";
        ctx.fillRect(
          FINISH_X + col * cellSize,
          topY + row * cellSize,
          cellSize,
          Math.min(cellSize, height - row * cellSize)
        );
      }
    }

    ctx.strokeStyle = "#f59e0b";
    ctx.lineWidth = 3;
    ctx.strokeRect(FINISH_X, topY, cols * cellSize, height);

    ctx.fillStyle = "#f8fafc";
    ctx.font = "bold 13px Segoe UI, sans-serif";
    ctx.textAlign = "center";
    ctx.fillText("FINISH", FINISH_X + cellSize, topY - 12);
    ctx.restore();
  }

  function drawTrains() {
    for (const t of state.trains) {
      const c = COLORS[t.colorIdx];
      const hw = t.width / 2;
      const hh = t.height / 2;

      ctx.save();
      ctx.translate(t.x, t.y);
      ctx.rotate(t.angle);

      // Headlight beam
      const grad = ctx.createLinearGradient(hw, 0, hw + 55, 0);
      grad.addColorStop(0, "rgba(254, 240, 138, 0.45)");
      grad.addColorStop(1, "rgba(254, 240, 138, 0)");
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.moveTo(hw, -6);
      ctx.lineTo(hw + 55, -18);
      ctx.lineTo(hw + 55, 18);
      ctx.lineTo(hw, 6);
      ctx.closePath();
      ctx.fill();

      // Wheels along the track
      ctx.fillStyle = "#0f172a";
      ctx.strokeStyle = "#94a3b8";
      ctx.lineWidth = 1.5;
      for (const wx of [-hw + 12, 0, hw - 14]) {
        ctx.beginPath();
        ctx.arc(wx, hh - 1, 4.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }

      // Locomotive body
      ctx.fillStyle = c.main;
      ctx.strokeStyle = t.role === "PLAYER" ? "#bfdbfe" : "#fecaca";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.roundRect(-hw, -hh, t.width - 6, t.height, 6);
      ctx.fill();
      ctx.stroke();

      // Front nose / cowcatcher
      ctx.fillStyle = c.dark;
      ctx.beginPath();
      ctx.moveTo(hw - 6, -hh + 3);
      ctx.lineTo(hw + 4, 0);
      ctx.lineTo(hw - 6, hh - 3);
      ctx.closePath();
      ctx.fill();

      // Smokestack
      ctx.fillStyle = "#1e293b";
      ctx.fillRect(hw - 20, -hh - 4, 8, 5);

      // Cabin window
      ctx.fillStyle = "#0f172a";
      ctx.fillRect(-hw + 8, -hh + 5, 14, t.height - 10);

      // Express stripe
      if (t.isExpress) {
        ctx.fillStyle = "#fef08a";
        ctx.fillRect(-hw + 26, -2.5, t.width - 42, 5);
      }

      // Role label (P for Player, R for Rival)
      ctx.fillStyle = "#f8fafc";
      ctx.font = "bold 10px Segoe UI, sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(t.role === "PLAYER" ? "P" : "R", -hw + 15, 0.5);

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

  function drawBlockers() {
    for (const b of state.blockers) {
      // Predictable vertical guide rail
      ctx.save();
      ctx.strokeStyle = "rgba(148, 163, 184, 0.25)";
      ctx.setLineDash([5, 5]);
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(b.x, b.centerY - b.amplitude - 15);
      ctx.lineTo(b.x, b.centerY + b.amplitude + 15);
      ctx.stroke();
      ctx.restore();

      // Hazard blocker body
      ctx.save();
      ctx.translate(b.x, b.y);
      ctx.fillStyle = "#f59e0b";
      ctx.strokeStyle = "#fef3c7";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.roundRect(-b.width / 2, -b.height / 2, b.width, b.height, 5);
      ctx.fill();
      ctx.stroke();

      // Dark hazard stripes
      ctx.fillStyle = "#0f172a";
      ctx.fillRect(-b.width / 2 + 3, -10, b.width - 6, 6);
      ctx.fillRect(-b.width / 2 + 3, 4, b.width - 6, 6);
      ctx.restore();
    }
  }

  function render() {
    ctx.clearRect(0, 0, W, H);
    drawTracks();
    drawStations();
    drawBlockers();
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
