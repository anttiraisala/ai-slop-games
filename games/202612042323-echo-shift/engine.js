// Pure game rules for Echo Shift. No DOM access, so it can also run in Node.
(function (root) {
  'use strict';
  const DIRS = { U: [0, -1], D: [0, 1], L: [-1, 0], R: [1, 0], W: [0, 0] };

  // Expands drone waypoints into a looping list of cells (ping-pong patrol).
  function expandPatrol(points) {
    const cells = [points[0].slice()];
    for (let i = 1; i < points.length; i++) {
      let [x, y] = cells[cells.length - 1];
      const [tx, ty] = points[i];
      while (x !== tx || y !== ty) {
        x += Math.sign(tx - x);
        y += Math.sign(ty - y);
        cells.push([x, y]);
      }
    }
    return cells.concat(cells.slice(1, -1).reverse());
  }

  function parseLevel(def) {
    const level = {
      def, w: def.map[0].length, h: def.map.length,
      walls: [], plates: [], doors: [], start: null, exit: null, crystal: null,
      drones: (def.drones || []).map(expandPatrol),
    };
    def.map.forEach((row, y) => {
      level.walls.push([]);
      [...row].forEach((c, x) => {
        level.walls[y].push(c === '#');
        if (c === '@') level.start = [x, y];
        if (c === 'E') level.exit = [x, y];
        if (c === '*') level.crystal = [x, y];
        if (c >= 'a' && c <= 'd') level.plates.push({ x, y, id: c });
        if (c >= 'A' && c <= 'D') level.doors.push({ x, y, id: c.toLowerCase() });
      });
    });
    return level;
  }

  const droneAt = (patrol, t) => patrol[t % patrol.length];

  // The last actor is always the live player; the ones before are echoes.
  function initialState(level, recordings) {
    const actors = [];
    for (let i = 0; i <= recordings.length; i++) {
      actors.push({ x: level.start[0], y: level.start[1], alive: true });
    }
    return { t: 0, actors, crystal: false, status: 'play' };
  }

  // A door group is open while every plate of its letter is occupied.
  function openGroups(level, actors) {
    const open = {};
    for (const p of level.plates) {
      const held = actors.some(a => a.alive && a.x === p.x && a.y === p.y);
      open[p.id] = (p.id in open ? open[p.id] : true) && held;
    }
    return open;
  }

  function step(level, recordings, state, liveMove) {
    const open = openGroups(level, state.actors);
    const t = state.t + 1;
    let crystal = state.crystal;
    const actors = state.actors.map((a, i) => {
      if (!a.alive) return { x: a.x, y: a.y, alive: false };
      const live = i === state.actors.length - 1;
      const move = live ? liveMove : (recordings[i][state.t] || 'W');
      let x = a.x + DIRS[move][0];
      let y = a.y + DIRS[move][1];
      const outside = x < 0 || y < 0 || x >= level.w || y >= level.h;
      const shut = level.doors.some(d => d.x === x && d.y === y && !open[d.id]);
      const staying = x === a.x && y === a.y;
      if (outside || level.walls[y][x] || (shut && !staying)) { x = a.x; y = a.y; }
      let alive = true;
      for (const patrol of level.drones) {
        const before = droneAt(patrol, state.t);
        const after = droneAt(patrol, t);
        const hit = after[0] === x && after[1] === y;
        const swapped = before[0] === x && before[1] === y && after[0] === a.x && after[1] === a.y;
        if (hit || swapped) alive = false;
      }
      if (alive && level.crystal && x === level.crystal[0] && y === level.crystal[1]) crystal = true;
      return { x, y, alive };
    });
    const me = actors[actors.length - 1];
    let status = 'play';
    if (!me.alive) status = 'caught';
    else if (me.x === level.exit[0] && me.y === level.exit[1]) status = 'won';
    else if (t >= level.def.turns) status = 'timeout';
    return { t, actors, crystal, status };
  }

  const api = { DIRS, parseLevel, initialState, openGroups, step, droneAt };
  if (typeof module !== 'undefined') module.exports = api;
  else root.Engine = api;
})(this);
