// Interface, drawing and sound for Echo Shift. Rules live in engine.js.
(function () {
  'use strict';
  const { parseLevel, initialState, openGroups, step, droneAt } = Engine;
  const $ = id => document.getElementById(id);
  const canvas = $('board');
  const ctx = canvas.getContext('2d');
  const SAVE_KEY = 'echo-shift-stars';
  const ECHO_COLORS = ['#b58cff', '#ff7ac6', '#6ea8ff', '#8dff8a', '#ff9d5c'];
  const GROUP_COLORS = { a: '#ffc857', b: '#5cc8ff', c: '#ff6fae', d: '#9dff70' };
  const MOVE_MS = 130;

  let stars = {};
  try { stars = JSON.parse(localStorage.getItem(SAVE_KEY)) || {}; } catch (e) { stars = {}; }

  let index = 0, level, recordings = [], moves = [], history = [], state, previous;
  let movedAt = 0, rewindAt = -1e9, tile = 48, particles = [], soundOn = true, audio = null;

  // ---------- sound ----------
  function tone(freq, length, type = 'square', delay = 0, slide = 0) {
    if (!soundOn) return;
    try {
      audio = audio || new (window.AudioContext || window.webkitAudioContext)();
      if (audio.state === 'suspended') audio.resume();
      const at = audio.currentTime + delay;
      const osc = audio.createOscillator(), gain = audio.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, at);
      if (slide) osc.frequency.exponentialRampToValueAtTime(Math.max(30, freq + slide), at + length);
      gain.gain.setValueAtTime(0.05, at);
      gain.gain.exponentialRampToValueAtTime(0.001, at + length);
      osc.connect(gain).connect(audio.destination);
      osc.start(at);
      osc.stop(at + length);
    } catch (e) { soundOn = false; }
  }
  const sounds = {
    move: () => tone(220, 0.05, 'triangle'),
    wait: () => tone(150, 0.05, 'sine'),
    door: () => tone(330, 0.15, 'sine', 0, 330),
    chip: () => [880, 1320].forEach((f, i) => tone(f, 0.12, 'square', i * 0.07)),
    rewind: () => tone(900, 0.45, 'sawtooth', 0, -780),
    fail: () => tone(200, 0.4, 'sawtooth', 0, -150),
    win: () => [523, 659, 784, 1047].forEach((f, i) => tone(f, 0.18, 'triangle', i * 0.1)),
  };

  // ---------- game flow ----------
  function loadLevel(i) {
    index = i;
    level = parseLevel(LEVELS[i]);
    recordings = [];
    particles = [];
    restartLoop();
    $('hint').textContent = level.def.hint;
    hideOverlay();
    resize();
  }

  function restartLoop() {
    moves = [];
    history = [];
    state = initialState(level, recordings);
    previous = state;
    movedAt = 0;
    updateHud();
  }

  function act(name) {
    if (!$('overlay').classList.contains('hidden')) return;
    if (['U', 'D', 'L', 'R', 'W'].includes(name)) return move(name);
    if (name === 'rewind') return rewind();
    if (name === 'undo') return undo();
    if (name === 'drop' && recordings.length) {
      recordings.pop();
      sounds.rewind();
      rewindAt = performance.now();
      hideOverlay();
      restartLoop();
    }
    if (name === 'reset') loadLevel(index);
  }

  function move(dir) {
    if (state.status !== 'play') return;
    const before = openGroups(level, state.actors);
    history.push(state);
    moves.push(dir);
    previous = state;
    state = step(level, recordings, state, dir);
    movedAt = performance.now();
    const after = openGroups(level, state.actors);
    if (Object.keys(after).some(k => after[k] && !before[k])) sounds.door();
    else if (dir === 'W') sounds.wait();
    else sounds.move();
    if (state.crystal && !previous.crystal) {
      sounds.chip();
      burst(level.crystal, '#fff3a0');
    }
    state.actors.forEach((a, i) => { if (!a.alive && previous.actors[i].alive) burst([a.x, a.y], '#ff4d5e'); });
    updateHud();
    if (state.status === 'won') win();
    else if (state.status !== 'play') fail();
  }

  function undo() {
    if (!history.length) return;
    state = history.pop();
    previous = state;
    moves.pop();
    updateHud();
  }

  function rewind() {
    if (!moves.length) return flash('Walk somewhere first, then rewind.');
    if (recordings.length >= level.def.echoes) {
      return flash(level.def.echoes ? 'No echoes left. Delete one (X) or restart (C).' : 'This level has no echoes.');
    }
    recordings.push(moves.slice());
    sounds.rewind();
    rewindAt = performance.now();
    hideOverlay();
    restartLoop();
  }

  function flash(text) {
    $('hint').textContent = text;
    tone(110, 0.15);
  }

  function fail() {
    sounds.fail();
    const caught = state.status === 'caught';
    const canEcho = recordings.length < level.def.echoes;
    setTimeout(() => {
      if (state.status === 'play' || state.status === 'won') return;
      showOverlay(
        `<h2>${caught ? 'Caught by a drone' : 'The shift clock ran out'}</h2>` +
        `<p>${canEcho ? 'You can undo, retry this loop, or keep this walk as an echo.' : 'Undo or retry this loop.'}</p>`,
        [['Undo step (Z)', () => { hideOverlay(); undo(); }],
         ['Retry loop (Enter)', () => { hideOverlay(); restartLoop(); }, true],
         ...(canEcho ? [['Keep as echo (R)', rewind]] : [])]);
    }, 350);
  }

  function win() {
    sounds.win();
    burst(level.exit, '#4ef0e0');
    const underPar = recordings.length <= level.def.par;
    const got = 1 + (state.crystal ? 1 : 0) + (underPar ? 1 : 0);
    stars[index] = Math.max(stars[index] || 0, got);
    try { localStorage.setItem(SAVE_KEY, JSON.stringify(stars)); } catch (e) { /* storage unavailable */ }
    const last = index === LEVELS.length - 1;
    const total = Object.values(stars).reduce((s, n) => s + n, 0);
    setTimeout(() => {
      if (state.status !== 'won') return;
      showOverlay(
        `<h2>${last ? 'Final shift complete' : 'Shift complete'}</h2>` +
        `<div class="stars">${'★'.repeat(got)}${'☆'.repeat(3 - got)}</div>` +
        `<p>✔ Reached the exit<br>${state.crystal ? '✔' : '✘'} Collected the memory chip<br>` +
        `${underPar ? '✔' : '✘'} Used ${recordings.length} echo(es), par ${level.def.par}</p>` +
        (last ? `<p>You clocked out with ${total} of ${LEVELS.length * 3} stars. Thanks for playing!</p>` : ''),
        [['Replay (C)', () => loadLevel(index)],
         last ? ['Level list (Enter)', menu, true] : ['Next level (Enter)', () => loadLevel(index + 1), true]]);
    }, 500);
  }

  // ---------- overlay and HUD ----------
  function showOverlay(html, buttons) {
    const panel = $('panel');
    panel.innerHTML = html;
    const row = document.createElement('div');
    row.className = 'row';
    buttons.forEach(([label, fn, primary]) => {
      const b = document.createElement('button');
      b.textContent = label;
      if (primary) { b.className = 'primary'; b.dataset.primary = '1'; }
      b.onclick = () => { b.blur(); fn(); };
      row.appendChild(b);
    });
    panel.appendChild(row);
    $('overlay').classList.remove('hidden');
  }
  const hideOverlay = () => $('overlay').classList.add('hidden');

  function menu() {
    const total = Object.values(stars).reduce((s, n) => s + n, 0);
    showOverlay(`<h2>Choose a shift</h2><p>${total} / ${LEVELS.length * 3} stars</p><div class="grid" id="grid"></div>`,
      [['How to play', intro], ['Close (Esc)', closeMenu, true]]);
    LEVELS.forEach((def, i) => {
      const b = document.createElement('button');
      const n = stars[i] || 0;
      b.innerHTML = `${i + 1}<small>${'★'.repeat(n)}${'☆'.repeat(3 - n)}</small>`;
      b.title = def.name;
      b.onclick = () => loadLevel(i);
      $('grid').appendChild(b);
    });
  }

  function closeMenu() {
    hideOverlay();
    if (state.status !== 'play') restartLoop();
  }

  function intro() {
    showOverlay(
      '<h2>Your shift never ends. Use that.</h2>' +
      '<p>You work nights in a lab with a broken clock. Press <b>REWIND</b> and time jumps back to the start of the loop, ' +
      'while an <b>echo</b> of you repeats everything you just did, then stays where it stopped.</p>' +
      '<p>Doors open only while <b>all plates</b> of the same colour and letter are held. ' +
      'Time moves only when you move or wait. Drones catch you and your echoes.</p>' +
      '<p>Stars: reach the exit · grab the memory chip (you or an echo) · stay within echo par.</p>',
      [['Start (Enter)', () => loadLevel(index), true]]);
  }

  function updateHud() {
    const def = level.def;
    $('levelName').textContent = `${index + 1}/${LEVELS.length} · ${def.name}`;
    $('echoCount').textContent = `Echoes ${recordings.length}/${def.echoes}`;
    $('parText').textContent = `Par ${def.par} · Chip ${state.crystal ? '✔' : '—'}`;
    const left = def.turns - state.t;
    $('clockFill').style.width = `${(100 * left) / def.turns}%`;
    $('clockText').textContent = `${left} turns left`;
    document.querySelector('[data-act="rewind"]').disabled = !moves.length || recordings.length >= def.echoes;
    document.querySelector('[data-act="undo"]').disabled = !moves.length;
    document.querySelector('[data-act="drop"]').disabled = !recordings.length;
  }

  // ---------- drawing ----------
  function resize() {
    const width = Math.min(736, document.querySelector('main').clientWidth - 24);
    const height = Math.max(300, window.innerHeight - 330);
    tile = Math.floor(Math.max(22, Math.min(60, width / level.w, height / level.h)));
    const ratio = window.devicePixelRatio || 1;
    canvas.width = level.w * tile * ratio;
    canvas.height = level.h * tile * ratio;
    canvas.style.width = `${level.w * tile}px`;
    canvas.style.height = `${level.h * tile}px`;
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
  }

  function burst([x, y], color) {
    for (let i = 0; i < 26; i++) {
      const angle = Math.random() * Math.PI * 2, speed = 0.4 + Math.random() * 2;
      particles.push({ x: x + 0.5, y: y + 0.5, vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed, life: 1, color });
    }
  }

  function roundBox(x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  function glow(color, amount) {
    ctx.shadowColor = color;
    ctx.shadowBlur = amount;
  }

  function label(text, x, y, color, size) {
    ctx.fillStyle = color;
    ctx.font = `bold ${Math.round(size)}px ui-monospace, Menlo, Consolas, monospace`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, x, y);
  }

  function drawPerson(cx, cy, color, face, alpha) {
    const s = tile;
    ctx.save();
    ctx.globalAlpha = alpha;
    glow(color, 14);
    ctx.fillStyle = color;
    roundBox(cx - s * 0.27, cy - s * 0.3, s * 0.54, s * 0.6, s * 0.22);
    ctx.fill();
    glow(color, 0);
    ctx.fillStyle = '#0b0e1a';
    roundBox(cx - s * 0.19, cy - s * 0.18, s * 0.38, s * 0.18, s * 0.08);
    ctx.fill();
    label(face, cx, cy + s * 0.13, '#0b0e1a', s * 0.22);
    ctx.fillStyle = '#fff';
    ctx.fillRect(cx - s * 0.11, cy - s * 0.12, s * 0.06, s * 0.06);
    ctx.fillRect(cx + s * 0.05, cy - s * 0.12, s * 0.06, s * 0.06);
    ctx.restore();
  }

  function draw(now) {
    const s = tile, k = Math.min(1, (now - movedAt) / MOVE_MS), ease = k * (2 - k);
    const lerp = (a, b) => (a + (b - a) * ease + 0.5) * s;
    const open = openGroups(level, state.actors);
    ctx.clearRect(0, 0, level.w * s, level.h * s);

    for (let y = 0; y < level.h; y++) {
      for (let x = 0; x < level.w; x++) {
        if (level.walls[y][x]) {
          ctx.fillStyle = '#2a315a';
          ctx.fillRect(x * s, y * s, s, s);
          ctx.fillStyle = '#39427a';
          ctx.fillRect(x * s, y * s, s, s * 0.14);
        } else {
          ctx.fillStyle = (x + y) % 2 ? '#141930' : '#171d37';
          ctx.fillRect(x * s, y * s, s, s);
        }
      }
    }

    // Drone routes
    ctx.fillStyle = 'rgba(255, 77, 94, .35)';
    level.drones.forEach(patrol => patrol.forEach(([x, y]) => ctx.fillRect((x + 0.45) * s, (y + 0.45) * s, s * 0.1, s * 0.1)));

    for (const p of level.plates) {
      const color = GROUP_COLORS[p.id];
      const held = state.actors.some(a => a.alive && a.x === p.x && a.y === p.y);
      ctx.save();
      glow(color, held ? 18 : 4);
      ctx.strokeStyle = color;
      ctx.lineWidth = 3;
      roundBox((p.x + 0.12) * s, (p.y + 0.12) * s, s * 0.76, s * 0.76, s * 0.18);
      if (held) { ctx.fillStyle = color + '55'; ctx.fill(); }
      ctx.stroke();
      ctx.restore();
      label(p.id.toUpperCase(), (p.x + 0.5) * s, (p.y + 0.5) * s, color, s * 0.38);
    }

    for (const d of level.doors) {
      const color = GROUP_COLORS[d.id];
      if (open[d.id]) {
        ctx.fillStyle = color + '55';
        ctx.fillRect(d.x * s, d.y * s, s * 0.12, s);
        ctx.fillRect((d.x + 0.88) * s, d.y * s, s * 0.12, s);
      } else {
        ctx.fillStyle = color;
        roundBox((d.x + 0.04) * s, (d.y + 0.04) * s, s * 0.92, s * 0.92, s * 0.1);
        ctx.fill();
        ctx.fillStyle = 'rgba(11, 14, 26, .45)';
        for (let i = 1; i < 4; i++) ctx.fillRect((d.x + 0.04) * s, (d.y + i * 0.25) * s - 2, s * 0.92, 4);
        label(d.id.toUpperCase(), (d.x + 0.5) * s, (d.y + 0.5) * s, '#fff', s * 0.4);
      }
    }

    // Exit
    const [ex, ey] = level.exit;
    ctx.save();
    glow('#4ef0e0', 16);
    ctx.strokeStyle = '#4ef0e0';
    ctx.lineWidth = 2;
    for (let i = 0; i < 3; i++) {
      const r = s * (0.12 + ((now / 1400 + i / 3) % 1) * 0.3);
      ctx.beginPath();
      ctx.arc((ex + 0.5) * s, (ey + 0.5) * s, r, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.restore();

    if (level.crystal && !state.crystal) {
      const [x, y] = level.crystal, bob = Math.sin(now / 300) * s * 0.05;
      ctx.save();
      ctx.translate((x + 0.5) * s, (y + 0.5) * s + bob);
      ctx.rotate(Math.PI / 4);
      glow('#fff3a0', 16);
      ctx.fillStyle = '#fff3a0';
      ctx.fillRect(-s * 0.15, -s * 0.15, s * 0.3, s * 0.3);
      ctx.restore();
    }

    // Echo trails: where each echo will be heading during the rest of the loop
    recordings.forEach((rec, i) => {
      let ghost = initialState(level, recordings);
      ctx.fillStyle = ECHO_COLORS[i];
      const end = recordings[i].length;
      for (let t = 0; t < end; t++) {
        ghost = step(level, recordings, ghost, moves[t] || 'W');
        const a = ghost.actors[i];
        if (!a.alive) break;
        if (t >= state.t) ctx.fillRect((a.x + 0.3 + i * 0.09) * s, (a.y + 0.82) * s, 3, 3);
      }
    });

    state.actors.forEach((a, i) => {
      const was = previous.actors[i] || a;
      if (!a.alive) return;
      const live = i === state.actors.length - 1;
      const shift = live ? 0 : (i - (recordings.length - 1) / 2) * s * 0.07;
      drawPerson(lerp(was.x, a.x) + shift, lerp(was.y, a.y) - (live ? 0 : Math.abs(shift) * 0.3),
        live ? '#4ef0e0' : ECHO_COLORS[i], live ? 'YOU' : String(i + 1), live ? 1 : 0.7);
    });

    level.drones.forEach(patrol => {
      const a = droneAt(patrol, previous.t), b = droneAt(patrol, state.t), next = droneAt(patrol, state.t + 1);
      const x = lerp(a[0], b[0]), y = lerp(a[1], b[1]);
      ctx.save();
      glow('#ff4d5e', 18);
      ctx.fillStyle = '#ff4d5e';
      ctx.beginPath();
      ctx.arc(x, y, s * 0.27, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
      ctx.fillStyle = '#fff';
      ctx.beginPath();
      ctx.arc(x + (next[0] - b[0]) * s * 0.11, y + (next[1] - b[1]) * s * 0.11, s * 0.09, 0, Math.PI * 2);
      ctx.fill();
      // Marker on the tile the drone enters next
      ctx.strokeStyle = 'rgba(255, 77, 94, .7)';
      ctx.setLineDash([4, 4]);
      ctx.strokeRect((next[0] + 0.1) * s, (next[1] + 0.1) * s, s * 0.8, s * 0.8);
      ctx.setLineDash([]);
    });

    particles = particles.filter(p => p.life > 0);
    for (const p of particles) {
      p.x += p.vx / 60; p.y += p.vy / 60; p.life -= 0.025;
      ctx.globalAlpha = Math.max(0, p.life);
      ctx.fillStyle = p.color;
      ctx.fillRect(p.x * s - 2, p.y * s - 2, 4, 4);
    }
    ctx.globalAlpha = 1;

    const wipe = (now - rewindAt) / 500;
    if (wipe < 1) {
      ctx.fillStyle = `rgba(122, 92, 255, ${0.5 * (1 - wipe)})`;
      ctx.fillRect(0, 0, level.w * s, level.h * s);
      ctx.fillStyle = 'rgba(255, 255, 255, .25)';
      for (let i = 0; i < 6; i++) ctx.fillRect(0, ((1 - wipe + i / 6) % 1) * level.h * s, level.w * s, 3);
    }
    requestAnimationFrame(draw);
  }

  // ---------- input ----------
  const KEYS = {
    arrowup: 'U', w: 'U', arrowdown: 'D', s: 'D', arrowleft: 'L', a: 'L', arrowright: 'R', d: 'R',
    ' ': 'W', r: 'rewind', z: 'undo', backspace: 'undo', x: 'drop', c: 'reset',
  };
  window.addEventListener('keydown', e => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const key = e.key.toLowerCase();
    const open = !$('overlay').classList.contains('hidden');
    if (key === 'escape') { e.preventDefault(); return open ? closeMenu() : menu(); }
    if (open) {
      if (key === 'enter') {
        e.preventDefault();
        const b = $('panel').querySelector('[data-primary]');
        if (b) b.click();
      } else if (state.status !== 'play') {
        if (key === 'z' && state.status !== 'won') { hideOverlay(); undo(); }
        if (key === 'r' && state.status !== 'won') rewind();
        if (key === 'c') loadLevel(index);
      }
      return;
    }
    const name = KEYS[key];
    if (!name) return;
    e.preventDefault();
    if (e.repeat && !'UDLRW'.includes(name)) return;
    act(name);
  });
  document.querySelectorAll('[data-act]').forEach(b => b.addEventListener('click', () => { b.blur(); act(b.dataset.act); }));
  $('menuBtn').onclick = e => { e.target.blur(); menu(); };
  $('soundBtn').onclick = e => { soundOn = !soundOn; e.target.textContent = `Sound: ${soundOn ? 'on' : 'off'}`; e.target.blur(); };
  window.addEventListener('resize', resize);

  // Start at the first level without any stars.
  const firstOpen = LEVELS.findIndex((_, i) => !stars[i]);
  loadLevel(firstOpen < 0 ? 0 : firstOpen);
  intro();
  requestAnimationFrame(draw);
})();
