/* الحفار — محرك اللعبة (الملعب، الحركة، الوحوش، الشنط) */
(function () {
  'use strict';

  var COLS = 20, ROWS = 14, CELL = 24, PX = 3;
  var W = COLS * CELL, H = ROWS * CELL;
  var SPEED = { player: 4.6, monster: 3.15, bag: 10 };
  var PTS = { emerald: 25, bag: 100, crush: 150 };
  var LIVES = 3;
  var EMERALD_PAIRS = 10, BAG_PAIRS = 3, MONSTER_PAIRS = 2;
  var RESPAWN = 1.4, INVULN = 1.3;
  var ROUND_TIME = 150;

  var COL = {
    ink: '#0b1640', ink2: '#12245c', dirt: '#8a6a38', dirtDark: '#6f5329', dirtLight: '#a3803f',
    stone: '#7d7a72', stoneDark: '#55524b', stoneLight: '#a7a49a',
    brick: '#8f3f2c', brickDark: '#6d2d1e', mortar: '#c9b79b',
    paper: '#fffdf5', yellow: '#ffd23f', emerald: '#2ecc71', emeraldDark: '#1f9c55',
    red: '#ff4d3d', redDark: '#c62c1f', sky: '#7cc4ff', blue: '#2f6bff'
  };

  var DIRS = [[0, -1], [0, 1], [-1, 0], [1, 0]];

  /* ---------------- sprites 8x8 ---------------- */
  var SPR = {
    digger: [
      '..aaaa..',
      '.aaaaaa.',
      'awkaakwa',
      '.aaaaaa.',
      '..aaaa..',
      '.a.aa.a.',
      '.a....a.',
      'aa....aa'
    ],
    monster: [
      '..bbbb..',
      '.bbbbbb.',
      'bbkbbkbb',
      'bbkbbkbb',
      'bbbbbbbb',
      '.bbbbbb.',
      '.b.bb.b.',
      'b......b'
    ],
    emerald: [
      '................',
      '....tttttttt....',
      '...twwttttttt...',
      '..twwwttttttll..',
      '.ttttttttttttll.',
      '.mmmmmmmmmmmmll.',
      '..mmmmmmmmmmll..',
      '...mmmmmmmmll...',
      '....mmmmmmll....',
      '.....mmmmll.....',
      '......mmll......',
      '.......dd.......',
      '................',
      '................',
      '................',
      '................'
    ],
    bag: [
      '................',
      '................',
      '......oooo......',
      '......obbo......',
      '.....oobboo.....',
      '.....obbbbo.....',
      '....oobkbboo....',
      '...oobkkkbboo...',
      '..ooykbkbbbboo..',
      '..obbbkkkbbbbo..',
      '..obbbbkbkbbbo..',
      '..obbbkkkbbbbo..',
      '..oobbbkbbbboo..',
      '...ooobbbbooo...',
      '.....oooooo.....',
      '................'
    ]
  };

  function drawSprite(ctx, rows, px, py, size, map) {
    for (var r = 0; r < rows.length; r++) {
      var line = rows[r];
      for (var c = 0; c < line.length; c++) {
        var ch = line.charAt(c);
        var col = map[ch];
        if (!col) continue;
        ctx.fillStyle = col;
        ctx.fillRect(px + c * size, py + r * size, size, size);
      }
    }
  }

  /* ---------------- state ---------------- */
  var S = {
    phase: 'idle',
    round: 1,
    wins: [0, 0],
    dirt: new Uint8Array(COLS * ROWS),
    stone: new Uint8Array(COLS * ROWS),
    emeralds: [],
    bags: [],
    monsters: [],
    players: [],
    over: null,
    timeLeft: ROUND_TIME,
    roundTime: ROUND_TIME,
    solo: false,
    nextId: 1
  };

  function idx(c, r) { return r * COLS + c; }
  function inB(c, r) { return c >= 0 && c < COLS && r >= 0 && r < ROWS; }
  function isDirt(c, r) { return inB(c, r) && S.dirt[idx(c, r)] === 1; }
  function isStone(c, r) { return inB(c, r) && S.stone[idx(c, r)] === 1; }
  function isSolid(c, r) { return isDirt(c, r) || isStone(c, r); }

  function dig(c, r, by) {
    if (!inB(c, r)) return;
    var i = idx(c, r);
    if (!S.dirt[i]) return;
    S.dirt[i] = 0;
    for (var k = 0; k < S.bags.length; k++) {
      var b = S.bags[k];
      if (b.gone) continue;
      if (b.cx === c && b.cy === r - 1) b.owner = by;
    }
  }

  function bagAt(c, r) {
    for (var i = 0; i < S.bags.length; i++) {
      var b = S.bags[i];
      if (!b.gone && b.cx === c && b.cy === r) return b;
    }
    return null;
  }

  function bagBlocked(b, c, r) {
    if (r >= ROWS) return true;
    if (isSolid(c, r)) return true;
    var o = bagAt(c, r);
    return !!o && o !== b;
  }

  function bagStable(b) { return bagBlocked(b, b.cx, b.cy + 1); }

  function mkPlayer(id, c, r) {
    return {
      id: id, x: c + .5, y: r + .5, cx: c, cy: r, tx: c + .5, ty: r + .5,
      moving: false, dx: 0, dy: 0, score: 0, lives: LIVES, alive: true,
      respawn: 0, invuln: 0, startC: c, startR: r
    };
  }

  function mkMonster(c, r) {
    return {
      id: S.nextId++, cx: c, cy: r, x: c + .5, y: r + .5, tx: c + .5, ty: r + .5,
      moving: false, alive: true
    };
  }

  /* ---------------- level ---------------- */
  function newLevel(round) {
    S.phase = 'playing';
    S.round = round;
    S.over = null;
    S.timeLeft = S.roundTime;
    S.nextId = 1;
    S.dirt = new Uint8Array(COLS * ROWS);
    for (var i = 0; i < S.dirt.length; i++) S.dirt[i] = 1;
    S.emeralds = [];
    S.bags = [];
    S.monsters = [];

    var pockets = [
      [1, 1], [2, 1], [1, 2],
      [COLS - 2, ROWS - 2], [COLS - 3, ROWS - 2], [COLS - 2, ROWS - 3]
    ];
    for (var p = 0; p < pockets.length; p++) S.dirt[idx(pockets[p][0], pockets[p][1])] = 0;

    S.stone = new Uint8Array(COLS * ROWS);

    var starts = [{ c: 1, r: 1 }, { c: COLS - 2, r: ROWS - 2 }];
    var used = {};
    used[idx(1, 1)] = 1;
    used[idx(COLS - 2, ROWS - 2)] = 1;

    function nearStart(c, r) {
      for (var s = 0; s < starts.length; s++) {
        if (Math.abs(starts[s].c - c) + Math.abs(starts[s].r - r) < 4) return true;
      }
      return false;
    }
    function free(c, r) { return !used[idx(c, r)] && !nearStart(c, r); }

    for (var sc = 0; sc < COLS; sc++) {
      for (var sr = 0; sr < ROWS; sr++) {
        var mc3 = COLS - 1 - sc, mr3 = ROWS - 1 - sr;
        if (sc > mc3 || (sc === mc3 && sr > mr3)) continue;
        if (nearStart(sc, sr) || nearStart(mc3, mr3)) continue;
        if (S.dirt[idx(sc, sr)] === 0 || S.dirt[idx(mc3, mr3)] === 0) continue;
        if (S.stone[idx(sc, sr)] || S.stone[idx(mc3, mr3)]) continue;
        if (Math.random() < 0.11) {
          S.stone[idx(sc, sr)] = 1;
          used[idx(sc, sr)] = 1;
          S.stone[idx(mc3, mr3)] = 1;
          used[idx(mc3, mr3)] = 1;
        }
      }
    }

    function addPair(push) {
      for (var t = 0; t < 400; t++) {
        var c = 1 + Math.floor(Math.random() * (COLS - 2));
        var r = 1 + Math.floor(Math.random() * (ROWS - 2));
        var mc = COLS - 1 - c, mr = ROWS - 1 - r;
        if (c === mc && r === mr) continue;
        if (!free(c, r) || !free(mc, mr)) continue;
        used[idx(c, r)] = 1;
        used[idx(mc, mr)] = 1;
        push(c, r);
        push(mc, mr);
        return true;
      }
      return false;
    }

    for (var e = 0; e < EMERALD_PAIRS; e++) {
      addPair(function (c, r) { S.emeralds.push({ cx: c, cy: r }); });
    }
    for (var g = 0; g < BAG_PAIRS; g++) {
      addPair(function (c, r) {
        S.bags.push({ id: S.nextId++, cx: c, cy: r, x: c + .5, y: r + .5, falling: false, landY: 0, owner: -1, gone: false });
      });
    }
    for (var m = 0; m < MONSTER_PAIRS; m++) {
      addPair(function (c, r) {
        S.monsters.push(mkMonster(c, r));
        S.dirt[idx(c, r)] = 0;
      });
    }

    S.players = [mkPlayer(0, 1, 1), mkPlayer(1, COLS - 2, ROWS - 2)];
    S.players[0].score = 0;
    S.players[1].score = 0;
    if (S.solo) {
      S.players[1].solo = true;
      S.players[1].alive = false;
    }
  }

  /* ---------------- movement ---------------- */
  function arrive(p) {
    p.cx = Math.floor(p.x);
    p.cy = Math.floor(p.y);
    for (var i = S.emeralds.length - 1; i >= 0; i--) {
      var e = S.emeralds[i];
      if (e.cx === p.cx && e.cy === p.cy) {
        S.emeralds.splice(i, 1);
        p.score += PTS.emerald;
      }
    }
    var b = bagAt(p.cx, p.cy);
    if (b && bagStable(b)) {
      b.gone = true;
      p.score += PTS.bag;
    }
  }

  function tryStep(p) {
    var dx = p.dx | 0, dy = p.dy | 0;
    if (dx < -1 || dx > 1 || dy < -1 || dy > 1 || Math.abs(dx) + Math.abs(dy) > 1) { p.dx = 0; p.dy = 0; return; }
    var c = p.cx + dx, r = p.cy + dy;
    if (!inB(c, r)) return;
    if (isStone(c, r)) return;
    var bagThere = bagAt(c, r);
    if (bagThere && !bagStable(bagThere)) return;
    dig(c, r, p.id);
    p.tx = c + .5;
    p.ty = r + .5;
    p.moving = true;
  }

  function playerTick(p, dt) {
    if (p.solo) return;
    if (p.invuln > 0) p.invuln -= dt;
    if (!p.alive) {
      p.respawn -= dt;
      if (p.respawn <= 0) revive(p);
      return;
    }
    if (p.moving) {
      var ddx = p.tx - p.x, ddy = p.ty - p.y;
      var d = Math.sqrt(ddx * ddx + ddy * ddy);
      var step = SPEED.player * dt;
      if (d <= step || d === 0) {
        p.x = p.tx; p.y = p.ty;
        p.moving = false;
        arrive(p);
      } else {
        p.x += ddx / d * step;
        p.y += ddy / d * step;
      }
    }
    if (!p.moving && (p.dx || p.dy)) tryStep(p);
  }

  function clearSpawn(c, r) {
    for (var i = 0; i < S.monsters.length; i++) {
      var m = S.monsters[i];
      if (!m.alive) continue;
      if (Math.abs(m.cx - c) + Math.abs(m.cy - r) <= 5) {
        m.alive = false;
        m.moving = false;
      }
    }
  }

  function revive(p) {
    clearSpawn(p.startC, p.startR);
    p.alive = true;
    p.cx = p.startC;
    p.cy = p.startR;
    p.x = p.startC + .5;
    p.y = p.startR + .5;
    p.moving = false;
    p.dx = 0;
    p.dy = 0;
    p.invuln = INVULN;
    if (isDirt(p.cx, p.cy)) dig(p.cx, p.cy, p.id);
  }

  function killPlayer(p) {
    if (p.solo || !p.alive || p.invuln > 0) return;
    p.alive = false;
    p.lives -= 1;
    p.moving = false;
    p.dx = 0;
    p.dy = 0;
    p.respawn = RESPAWN;
    if (p.lives <= 0) endRound(1 - p.id, 'lives');
  }

  /* ---------------- monsters ---------------- */
  function monsterTargets() {
    var set = {};
    for (var i = 0; i < S.players.length; i++) {
      var p = S.players[i];
      if (p.alive) set[idx(p.cx, p.cy)] = 1;
    }
    return set;
  }

  function bfsNext(sx, sy, targets) {
    var start = idx(sx, sy);
    var prev = new Int32Array(COLS * ROWS);
    for (var z = 0; z < prev.length; z++) prev[z] = -1;
    var seen = new Uint8Array(COLS * ROWS);
    var q = [start];
    prev[start] = start;
    seen[start] = 1;
    var found = -1;
    for (var h = 0; h < q.length; h++) {
      var cur = q[h];
      if (targets[cur]) { found = cur; break; }
      var c = cur % COLS, r = (cur - c) / COLS;
      for (var k = 0; k < 4; k++) {
        var nc = c + DIRS[k][0], nr = r + DIRS[k][1];
        if (!inB(nc, nr)) continue;
        var ni = idx(nc, nr);
        if (seen[ni]) continue;
        if (S.dirt[ni] || S.stone[ni]) continue;
        seen[ni] = 1;
        prev[ni] = cur;
        q.push(ni);
      }
    }
    if (found < 0 || found === start) return null;
    var node = found;
    while (prev[node] !== start && prev[node] !== node) node = prev[node];
    if (node === start) return null;
    var cc = node % COLS;
    return { c: cc, r: (node - cc) / COLS };
  }

  function monsterTick(m, dt) {
    if (!m.alive) return;
    if (m.moving) {
      var ddx = m.tx - m.x, ddy = m.ty - m.y;
      var d = Math.sqrt(ddx * ddx + ddy * ddy);
      var step = SPEED.monster * dt;
      if (d <= step || d === 0) {
        m.x = m.tx; m.y = m.ty;
        m.cx = Math.floor(m.x);
        m.cy = Math.floor(m.y);
        m.moving = false;
      } else {
        m.x += ddx / d * step;
        m.y += ddy / d * step;
      }
    }
    if (!m.moving) {
      var nxt = bfsNext(m.cx, m.cy, monsterTargets());
      if (nxt) {
        m.tx = nxt.c + .5;
        m.ty = nxt.r + .5;
        m.moving = true;
      }
    }
  }

  /* ---------------- bags ---------------- */
  function bagTick(b, dt) {
    if (b.gone) return;
    if (!b.falling) {
      if (bagStable(b)) { b.wobble = 0; return; }
      if (b.wobble == null) b.wobble = 0.6;
      b.wobble -= dt;
      if (b.wobble > 0) return;
      b.falling = true;
      var r = b.cy + 1;
      while (r + 1 < ROWS && !bagBlocked(b, b.cx, r + 1)) r++;
      b.landRow = r;
      b.landY = r + .5;
    }
    b.y = Math.min(b.y + SPEED.bag * dt, b.landY);

    for (var i = 0; i < S.players.length; i++) {
      var p = S.players[i];
      if (!p.alive) continue;
      if (Math.floor(p.x) === b.cx && Math.abs(p.y - b.y) < .8) killPlayer(p);
    }
    for (var j = 0; j < S.monsters.length; j++) {
      var m = S.monsters[j];
      if (!m.alive) continue;
      if (Math.floor(m.x) === b.cx && Math.abs(m.y - b.y) < .8) {
        m.alive = false;
        m.moving = false;
        if (b.owner >= 0 && S.players[b.owner]) S.players[b.owner].score += PTS.crush;
      }
    }

    if (b.y >= b.landY - 1e-6) {
      b.y = b.landY;
      b.cy = b.landRow;
      b.falling = false;
    }
  }

  /* ---------------- collisions / round ---------------- */
  function collisions() {
    for (var i = 0; i < S.monsters.length; i++) {
      var m = S.monsters[i];
      if (!m.alive) continue;
      for (var j = 0; j < S.players.length; j++) {
        var p = S.players[j];
        if (!p.alive || p.solo) continue;
        if (Math.abs(m.x - p.x) < .62 && Math.abs(m.y - p.y) < .62) killPlayer(p);
      }
    }
  }

  function endRound(winner, reason) {
    if (S.phase !== 'playing') return;
    S.phase = 'over';
    S.over = { winner: winner, reason: reason };
    if (winner === 0 || winner === 1) S.wins[winner] += 1;
  }

  function scoreWinner() {
    if (S.solo) return 0;
    var a = S.players[0].score, b = S.players[1].score;
    if (a > b) return 0;
    if (b > a) return 1;
    return -1;
  }

  function update(dt) {
    if (S.phase !== 'playing') return;
    S.timeLeft -= dt;
    if (S.timeLeft <= 0) {
      S.timeLeft = 0;
      endRound(scoreWinner(), 'time');
      return;
    }
    for (var i = 0; i < S.players.length; i++) playerTick(S.players[i], dt);
    for (var j = 0; j < S.monsters.length; j++) monsterTick(S.monsters[j], dt);
    for (var k = 0; k < S.bags.length; k++) bagTick(S.bags[k], dt);
    collisions();
    if (S.emeralds.length === 0) endRound(scoreWinner(), 'emeralds');
  }

  function setInput(pid, dx, dy) {
    var p = S.players[pid];
    if (!p) return;
    dx = dx | 0; dy = dy | 0;
    if (dx < -1 || dx > 1 || dy < -1 || dy > 1 || Math.abs(dx) + Math.abs(dy) > 1) { dx = 0; dy = 0; }
    p.dx = dx;
    p.dy = dy;
  }

  /* ---------------- snapshot / view ---------------- */
  function snapshot() {
    var g = '';
    for (var i = 0; i < S.dirt.length; i++) g += S.dirt[i] ? '1' : '0';
    return {
      t: 's', ph: S.phase, r: S.round, g: g,
      st: (function () { var o = ''; for (var i = 0; i < S.stone.length; i++) o += S.stone[i] ? '1' : '0'; return o; })(),
      e: S.emeralds.map(function (e) { return [e.cx, e.cy]; }),
      b: S.bags.filter(function (b) { return !b.gone; }).map(function (b) {
        return [b.id, +b.x.toFixed(2), +b.y.toFixed(2), b.falling ? 1 : 0, b.cx, b.cy];
      }),
      m: S.monsters.map(function (m) {
        return [m.id, +m.x.toFixed(2), +m.y.toFixed(2), m.alive ? 1 : 0, m.cx, m.cy];
      }),
      p: S.players.map(function (p) {
        return [+p.x.toFixed(2), +p.y.toFixed(2), p.score, p.lives, p.alive ? 1 : 0, p.invuln > 0 ? 1 : 0, p.solo ? 1 : 0];
      }),
      w: [S.wins[0], S.wins[1]],
      tl: Math.ceil(S.timeLeft),
      o: S.over
    };
  }

  function createView() {
    return {
      phase: 'idle', round: 1, over: null, wins: [0, 0], timeLeft: ROUND_TIME,
      dirt: new Uint8Array(COLS * ROWS),
      stone: new Uint8Array(COLS * ROWS),
      emeralds: [], bags: [], monsters: [], players: [],
      bagPos: {}, monPos: {}, plyPos: [{ x: 0, y: 0 }, { x: 0, y: 0 }],
      ready: false
    };
  }

  function applySnapshot(v, s) {
    v.phase = s.ph;
    v.round = s.r;
    v.over = s.o;
    v.wins = s.w;
    v.timeLeft = s.tl;
    for (var i = 0; i < v.dirt.length; i++) v.dirt[i] = s.g.charCodeAt(i) === 49 ? 1 : 0;
    if (s.st) for (var si = 0; si < v.stone.length; si++) v.stone[si] = s.st.charCodeAt(si) === 49 ? 1 : 0;

    v.emeralds = (s.e || []).map(function (a) { return { cx: a[0], cy: a[1] }; });

    var seenB = {};
    v.bags = (s.b || []).map(function (a) {
      var id = a[0];
      seenB[id] = 1;
      if (!v.bagPos[id]) v.bagPos[id] = { x: a[1], y: a[2] };
      return { id: id, x: a[1], y: a[2], falling: a[3] === 1 };
    });
    for (var kb in v.bagPos) if (!seenB[kb]) delete v.bagPos[kb];

    var seenM = {};
    v.monsters = (s.m || []).map(function (a) {
      var id = a[0];
      seenM[id] = 1;
      if (!v.monPos[id]) v.monPos[id] = { x: a[1], y: a[2] };
      return { id: id, x: a[1], y: a[2], alive: a[3] === 1 };
    });
    for (var km in v.monPos) if (!seenM[km]) delete v.monPos[km];

    v.players = (s.p || []).map(function (a, n) {
      if (!v.plyPos[n]) v.plyPos[n] = { x: a[0], y: a[1] };
      return { x: a[0], y: a[1], score: a[2], lives: a[3], alive: a[4] === 1, invuln: a[5] === 1, solo: a[6] === 1 };
    });
    v.ready = true;
  }

  function liveView(v) {
    v.phase = S.phase;
    v.round = S.round;
    v.over = S.over;
    v.wins = [S.wins[0], S.wins[1]];
    v.timeLeft = S.timeLeft;
    v.dirt = S.dirt;
    v.stone = S.stone;
    v.emeralds = S.emeralds;
    v.bags = S.bags.filter(function (b) { return !b.gone; }).map(function (b) {
      return { id: b.id, x: b.x, y: b.y, falling: b.falling };
    });
    v.monsters = S.monsters.map(function (m) {
      return { id: m.id, x: m.x, y: m.y, alive: m.alive };
    });
    v.players = S.players.map(function (p) {
      return { x: p.x, y: p.y, score: p.score, lives: p.lives, alive: p.alive, invuln: p.invuln > 0, solo: !!p.solo };
    });
    for (var i = 0; i < v.bags.length; i++) v.bagPos[v.bags[i].id] = { x: v.bags[i].x, y: v.bags[i].y };
    for (var j = 0; j < v.monsters.length; j++) v.monPos[v.monsters[j].id] = { x: v.monsters[j].x, y: v.monsters[j].y };
    for (var k = 0; k < v.players.length; k++) v.plyPos[k] = { x: v.players[k].x, y: v.players[k].y };
    v.ready = true;
    return v;
  }

  /* ---------------- render ---------------- */
  function lerp(cur, target, k) { return cur + (target - cur) * k; }

  function renderView(v, ctx, dt) {
    var k = 1 - Math.exp(-dt * 20);
    var i;

    ctx.fillStyle = COL.ink;
    ctx.fillRect(0, 0, W, H);

    for (var r = 0; r < ROWS; r++) {
      for (var c = 0; c < COLS; c++) {
        var x = c * CELL, y = r * CELL;
        var h = (c * 73856093 ^ r * 19349663) >>> 0;

        if (v.stone[idx(c, r)]) {
          ctx.fillStyle = COL.stoneDark;
          ctx.fillRect(x, y, CELL, CELL);
          ctx.fillStyle = COL.stone;
          ctx.fillRect(x + 2, y + 2, CELL - 4, CELL - 4);
          ctx.fillStyle = COL.stoneLight;
          ctx.fillRect(x + 4, y + 4, CELL - 12, 4);
          ctx.fillRect(x + 4, y + 10, 4, CELL - 16);
          ctx.fillStyle = COL.stoneDark;
          ctx.fillRect(x + CELL - 8, y + CELL - 8, 4, 4);
        } else if (v.dirt[idx(c, r)]) {
          var brickRow = (r % 7) === 3;
          if (brickRow) {
            ctx.fillStyle = COL.mortar;
            ctx.fillRect(x, y, CELL, CELL);
            ctx.fillStyle = COL.brick;
            ctx.fillRect(x + 1, y + 1, CELL - 2, 10);
            ctx.fillRect(x + 1, y + 13, CELL - 2, 10);
            ctx.fillStyle = COL.brickDark;
            ctx.fillRect(x + 1, y + 11, CELL - 2, 2);
            ctx.fillRect(x + 1, y + 23, CELL - 2, 1);
          } else {
            ctx.fillStyle = COL.dirt;
            ctx.fillRect(x, y, CELL, CELL);
            var patch = (h % 5);
            if (patch === 0) {
              ctx.fillStyle = COL.dirtDark;
              ctx.fillRect(x, y, CELL, CELL);
            }
            for (var d = 0; d < 5; d++) {
              var hx = ((h >> (d * 3)) % 7) * 3;
              var hy = ((h >> (d * 3 + 5)) % 7) * 3;
              ctx.fillStyle = (d % 2 === 0) ? COL.dirtDark : COL.dirtLight;
              ctx.fillRect(x + hx, y + hy, 3, 3);
            }
          }
        } else {
          ctx.fillStyle = '#120a04';
          ctx.fillRect(x, y, CELL, CELL);
          ctx.fillStyle = 'rgba(0,0,0,.35)';
          ctx.fillRect(x, y, CELL, 3);
        }
      }
    }

    for (i = 0; i < v.emeralds.length; i++) {
      var e = v.emeralds[i];
      drawSprite(ctx, SPR.emerald, e.cx * CELL, e.cy * CELL, PX / 2,
        { t: '#eafff2', w: '#ffffff', l: '#8ff0b8', m: '#2ecc71', d: '#1f9c55' });
    }

    for (i = 0; i < v.bags.length; i++) {
      var b = v.bags[i];
      var bp = v.bagPos[b.id];
      if (!bp) { bp = { x: b.x, y: b.y }; v.bagPos[b.id] = bp; }
      if (Math.abs(bp.x - b.x) > 3 || Math.abs(bp.y - b.y) > 3) { bp.x = b.x; bp.y = b.y; }
      else { bp.x = lerp(bp.x, b.x, k); bp.y = lerp(bp.y, b.y, k); }
      drawSprite(ctx, SPR.bag, Math.round((bp.x - .5) * CELL), Math.round((bp.y - .5) * CELL), PX / 2,
        { o: '#6b4a1e', b: '#e6b95e', y: '#f8e3a6', k: '#5b3c10' });
    }

    for (i = 0; i < v.monsters.length; i++) {
      var m = v.monsters[i];
      if (!m.alive) continue;
      var mp = v.monPos[m.id];
      if (!mp) { mp = { x: m.x, y: m.y }; v.monPos[m.id] = mp; }
      if (Math.abs(mp.x - m.x) > 3 || Math.abs(mp.y - m.y) > 3) { mp.x = m.x; mp.y = m.y; }
      else { mp.x = lerp(mp.x, m.x, k); mp.y = lerp(mp.y, m.y, k); }
      drawSprite(ctx, SPR.monster, Math.round((mp.x - .5) * CELL), Math.round((mp.y - .5) * CELL), PX,
        { b: COL.red, k: COL.paper });
    }

    for (i = 0; i < v.players.length; i++) {
      var p = v.players[i];
      if (p.solo) continue;
      var pp = v.plyPos[i];
      if (!pp) { pp = { x: p.x, y: p.y }; v.plyPos[i] = pp; }
      if (Math.abs(pp.x - p.x) > 3 || Math.abs(pp.y - p.y) > 3) { pp.x = p.x; pp.y = p.y; }
      else { pp.x = lerp(pp.x, p.x, k); pp.y = lerp(pp.y, p.y, k); }
      if (!p.alive) continue;
      if (p.invuln && Math.floor(performance.now() / 120) % 2 === 0) continue;
      var px = Math.round((pp.x - .5) * CELL), py = Math.round((pp.y - .5) * CELL);
      drawSprite(ctx, SPR.digger, px, py, PX, {
        a: i === 0 ? COL.yellow : COL.sky,
        w: '#ffffff',
        k: COL.ink
      });
    }
  }

  function setSolo(v) { S.solo = !!v; }

  function setRoundTime(sec) {
    S.roundTime = Math.max(30, Math.min(600, Math.round(sec) || ROUND_TIME));
    S.timeLeft = S.roundTime;
  }

  function restore(snap) {
    if (!snap || !snap.g) return false;
    S.dirt = new Uint8Array(COLS * ROWS);
    for (var i = 0; i < S.dirt.length; i++) S.dirt[i] = snap.g.charAt(i) === '1' ? 1 : 0;
    S.stone = new Uint8Array(COLS * ROWS);
    if (snap.st) for (var sj = 0; sj < S.stone.length; sj++) S.stone[sj] = snap.st.charAt(sj) === '1' ? 1 : 0;
    S.emeralds = (snap.e || []).map(function (a) { return { cx: a[0], cy: a[1] }; });
    S.bags = (snap.b || []).map(function (a) {
      return { id: a[0], cx: a[4], cy: a[5], x: a[1], y: a[2], falling: a[3] === 1, landY: a[2], owner: -1, gone: false };
    });
    S.monsters = (snap.m || []).map(function (a) {
      return { id: a[0], cx: a[4], cy: a[5], x: a[1], y: a[2], tx: a[1], ty: a[2], moving: false, alive: a[3] === 1 };
    });
    S.players = (snap.p || []).map(function (a, n) {
      var p = mkPlayer(n, Math.floor(a[0]), Math.floor(a[1]));
      p.x = a[0]; p.y = a[1]; p.cx = Math.floor(a[0]); p.cy = Math.floor(a[1]);
      p.tx = a[0]; p.ty = a[1]; p.moving = false;
      p.score = a[2]; p.lives = a[3]; p.alive = a[4] === 1; p.invuln = 0;
      if (a[6] === 1) p.solo = true;
      return p;
    });
    if (!S.players.length) return false;
    S.phase = snap.ph || 'playing';
    S.round = snap.r || 1;
    S.over = snap.o || null;
    S.wins = snap.w ? [snap.w[0], snap.w[1]] : [0, 0];
    S.timeLeft = (typeof snap.tl === 'number' && snap.tl >= 0) ? snap.tl : ROUND_TIME;
    S.nextId = 1000;
    return true;
  }

  window.DIGGER = {
    setSolo: setSolo,
    setRoundTime: setRoundTime,
    restore: restore,
    COLS: COLS, ROWS: ROWS, CELL: CELL, W: W, H: H, PTS: PTS, LIVES: LIVES, ROUND_TIME: ROUND_TIME,
    S: S,
    newLevel: newLevel,
    update: update,
    setInput: setInput,
    snapshot: snapshot,
    createView: createView,
    applySnapshot: applySnapshot,
    liveView: liveView,
    renderView: renderView,
    endRound: endRound
  };
})();


