/* Draws the island: sea, ground, traffic, buildings, badges and effects. */
(function (root) {
  "use strict";

  var A = root.Apricotta;
  var T = A.T;
  var N = A.N;
  var sim = A.sim;
  var art = A.art;
  var DIRS = [1, -1, N, -N];
  var BAKE_STEPS = [0.75, 1, 1.5, 2, 3, 4, 6];

  var canvas;
  var ctx;
  var W = 0;
  var H = 0;
  var dpr = 1;
  var time = 0;
  var town = null;
  var calm = false;

  var cam = { x: 0, y: 0, z: 1, tx: 0, ty: 0, tz: 1 };
  var shake = 0;
  var cars = [];
  var carTimer = 0;
  var particles = [];
  var floaters = [];
  var pops = new Map();
  var boat = { t: 0 };
  var night = 0;
  var glints = [];
  var ground = null;
  var quality = 1;
  var slowFrames = 0;
  var fastFrames = 0;
  var watched = 0;

  var view = {
    hover: -1,
    ghost: null,
    selected: -1,
    lens: "none",
    showBadges: true,
    speed: 1
  };

  function init(element) {
    canvas = element;
    ctx = canvas.getContext("2d", { alpha: false });
    for (var i = 0; i < 90; i++) {
      glints.push({ x: Math.random(), y: Math.random(), p: Math.random() * 7, w: 5 + Math.random() * 12 });
    }
    var query = root.matchMedia ? root.matchMedia("(prefers-reduced-motion: reduce)") : null;
    calm = !!(query && query.matches);
    if (query && query.addEventListener) query.addEventListener("change", function () { calm = query.matches; });
    resize();
  }

  function resize() {
    var w = root.innerWidth;
    var h = root.innerHeight;
    dpr = Math.min(3, root.devicePixelRatio || 1);
    /* Keep the pixel count reasonable on very dense large screens. */
    while (w * dpr * h * dpr > 9.5e6 && dpr > 1) dpr -= 0.25;
    dpr = Math.max(Math.min(dpr, w > 2000 ? 0.5 : 1), dpr * quality);
    W = w;
    H = h;
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    clampCam();
  }

  /* On a machine that cannot keep up, trade sharpness for smooth motion. */
  function watchSpeed(dt) {
    if (dt <= 0) return;
    if (dt > 1 / 36) slowFrames++;
    else fastFrames++;
    watched += dt;
    if (watched < 1.8) return;
    if (slowFrames > fastFrames * 2 && quality > 0.5) {
      quality = Math.max(0.5, quality - 0.17);
      resize();
    }
    slowFrames = fastFrames = watched = 0;
  }

  function setTown(s) {
    town = s;
    cars = [];
    particles = [];
    floaters = [];
    pops.clear();
    view.selected = -1;
    view.hover = -1;
    view.ghost = null;
  }

  /* ---------- Camera ---------- */

  function zoomRange() {
    var fit = Math.min(W / 1500, H / 800);
    return { lo: Math.max(0.32, Math.min(0.75, fit)), hi: Math.max(2.6, fit * 3) };
  }

  function clampCam() {
    var range = zoomRange();
    cam.tz = sim.clamp(cam.tz, range.lo, range.hi);
    cam.tx = sim.clamp(cam.tx, -N * 26, N * 26);
    cam.ty = sim.clamp(cam.ty, N * 2, N * 30);
  }

  function snapCam() {
    cam.x = cam.tx;
    cam.y = cam.ty;
    cam.z = cam.tz;
  }

  function panBy(dx, dy, instant) {
    cam.tx -= dx / cam.z;
    cam.ty -= dy / cam.z;
    clampCam();
    if (instant) {
      cam.x = cam.tx;
      cam.y = cam.ty;
    }
  }

  /* Zooms while keeping the world point under (sx, sy) fixed. */
  function zoomAt(sx, sy, factor, instant) {
    var range = zoomRange();
    var z = sim.clamp(cam.tz * factor, range.lo, range.hi);
    var wx = cam.tx + (sx - W / 2) / cam.tz;
    var wy = cam.ty + (sy - H / 2) / cam.tz;
    cam.tz = z;
    cam.tx = wx - (sx - W / 2) / z;
    cam.ty = wy - (sy - H / 2) / z;
    clampCam();
    if (instant) snapCam();
  }

  function focus(i, zoom, dx, dy) {
    var x = i % N;
    var y = Math.floor(i / N);
    if (zoom) cam.tz = Math.max(cam.tz, zoom);
    cam.tx = (x - y) * 32 - (dx || 0) / cam.tz;
    cam.ty = (x + y + 1) * 16 - (dy || 0) / cam.tz;
    clampCam();
  }

  function home(zoom) {
    var i = town.harbour;
    cam.tz = zoom || sim.clamp(Math.min(W / 640, H / 380), 0.8, 2.4);
    clampCam();
    focus(i - 4 * N);
  }

  function toWorld(sx, sy) {
    return { x: (sx - W / 2) / cam.z + cam.x, y: (sy - H / 2) / cam.z + cam.y };
  }

  function toScreen(i, size) {
    var x = i % N;
    var y = Math.floor(i / N);
    var s = (size || 1) / 2;
    return {
      x: ((x - y) * 32 - cam.x) * cam.z + W / 2,
      y: ((x + y + 2 * s) * 16 - cam.y) * cam.z + H / 2
    };
  }

  /* Exact ground tile under a screen point, or -1 outside the map. */
  function pickTile(sx, sy) {
    var p = toWorld(sx, sy);
    var x = Math.floor((p.x / 32 + p.y / 16) / 2);
    var y = Math.floor((p.y / 16 - p.x / 32) / 2);
    if (x < 0 || y < 0 || x >= N || y >= N) return -1;
    return y * N + x;
  }

  /* The building the eye sees at a point: tall ones cover the tiles behind them. */
  function pickBuilding(sx, sy) {
    var p = toWorld(sx, sy);
    var base = pickTile(sx, sy);
    var best = -1;
    var depth = -1;
    town.d.buildings.forEach(function (i) {
      var t = town.type[i];
      if (t === T.GROVE) return;
      var size = A.TYPES[t].size;
      var x = i % N;
      var y = Math.floor(i / N);
      var cx = (x - y) * 32;
      var cy = (x + y + size) * 16;
      var half = 27 * size;
      var dx = Math.abs(p.x - cx);
      if (dx > half) return;
      var tall = art.height(t, town.lv[i]);
      if (t === T.BREEZE && dx > 9) tall = 8;
      var low = cy + (half - dx) * 0.5;
      var high = cy - (half - dx) * 0.5 - tall * (dx > half * 0.6 ? 0.72 : 0.94);
      if (p.y > low || p.y < high) return;
      var d = x + y + size;
      if (d > depth) {
        depth = d;
        best = i;
      }
    });
    if (best >= 0) return best;
    return base;
  }

  /* ---------- Helpers ---------- */

  function nightAt(hour) {
    if (hour < 5) return 1;
    if (hour < 7) return 1 - (hour - 5) / 2;
    if (hour < 18) return 0;
    if (hour < 20.5) return (hour - 18) / 2.5;
    return 1;
  }

  function mix(a, b, t) {
    return "rgb(" + [0, 1, 2].map(function (k) { return Math.round(a[k] + (b[k] - a[k]) * t); }).join(",") + ")";
  }

  function stamp(sprite, x, y) {
    ctx.drawImage(sprite.img, x + sprite.x, y + sprite.y, sprite.w, sprite.h);
  }

  /* Day picture first, night picture faded over it: no seams, right occlusion. */
  function stampBoth(getter, x, y, alpha) {
    var a = alpha === undefined ? 1 : alpha;
    if (night < 1) {
      ctx.globalAlpha = a;
      stamp(getter(false), x, y);
    }
    if (night > 0) {
      ctx.globalAlpha = a * night;
      stamp(getter(true), x, y);
    }
    ctx.globalAlpha = 1;
  }

  function diamond(x, y, size, inset) {
    var k = inset || 0;
    var cx = (x - y) * 32;
    var cy = (x + y) * 16;
    var hw = 32 * size;
    var hh = 16 * size;
    ctx.beginPath();
    ctx.moveTo(cx, cy + k);
    ctx.lineTo(cx + hw - k * 2, cy + hh);
    ctx.lineTo(cx, cy + 2 * hh - k);
    ctx.lineTo(cx - hw + k * 2, cy + hh);
    ctx.closePath();
  }

  function roadMask(i) {
    var mask = 0;
    for (var k = 0; k < 4; k++) if (sim.isRoad(town.type[i + DIRS[k]])) mask |= 1 << k;
    return mask;
  }

  function variant(i) {
    return Math.floor(sim.hash(i % N, Math.floor(i / N), town.seed) * 4) % 4;
  }

  function onScreen(x, y, size) {
    var sx = ((x - y) * 32 - cam.x) * cam.z + W / 2;
    var sy = ((x + y) * 16 - cam.y) * cam.z + H / 2;
    var m = 80 * size * cam.z;
    return sx > -m && sx < W + m && sy > -m && sy < H + 130 * size * cam.z;
  }

  /* ---------- Lenses ---------- */

  var LENS_BAD = [228, 74, 74];
  var LENS_MID = [255, 206, 92];
  var LENS_GOOD = [72, 190, 122];

  function ramp(v) {
    var a = v < 0.5 ? LENS_BAD : LENS_MID;
    var b = v < 0.5 ? LENS_MID : LENS_GOOD;
    return mix(a, b, v < 0.5 ? v * 2 : (v - 0.5) * 2);
  }

  function lensColor(i) {
    var d = town.d;
    var t = town.type[i];
    var at = town.ref[i];
    if (view.lens === "growth") {
      if (!sim.isZone(t)) return null;
      var st = sim.status(town, at);
      return st === "bad" ? mix(LENS_BAD, LENS_BAD, 0) : st === "wait" ? mix(LENS_MID, LENS_MID, 0) : st === "top" ? "rgb(90,150,235)" : mix(LENS_GOOD, LENS_GOOD, 0);
    }
    if (view.lens === "mood") {
      return t === T.HOME ? ramp(sim.clamp((d.homeMood[at] - 25) / 55, 0, 1)) : null;
    }
    if (view.lens === "power") {
      if (sim.isRoad(t)) return d.conn[i] ? "rgb(120,190,240)" : mix(LENS_BAD, LENS_BAD, 0);
      if (at < 0 || t === T.GROVE || t === T.PARK) return null;
      if (A.TYPES[t].supply) return "rgb(70,120,240)";
      return d.powered[at] ? mix(LENS_GOOD, LENS_GOOD, 0) : mix(LENS_BAD, LENS_BAD, 0);
    }
    if (view.lens === "smoke") {
      return d.smoke[i] >= 1 ? ramp(sim.clamp(1 - d.smoke[i] / 18, 0, 1)) : null;
    }
    if (view.lens === "traffic") {
      return sim.isRoad(t) ? ramp(sim.clamp(1.12 - d.load[i] / (A.BUSY_ROAD * 2), 0, 1)) : null;
    }
    return null;
  }

  /* ---------- Traffic ---------- */

  function spawnCar() {
    var homes = town.d.buildings.filter(function (i) { return town.type[i] === T.HOME && town.occ[i] > 0; });
    if (!homes.length) return;
    var from = homes[Math.floor(Math.random() * homes.length)];
    var flood = Math.random() < 0.65 ? town.d.toJobs : town.d.toShops;
    var starts = sim.touchingRoads(town, from, town.d.conn).filter(function (j) { return flood.dist[j] >= 0; });
    if (!starts.length) return;
    var at = starts[Math.floor(Math.random() * starts.length)];
    var path = [];
    while (at >= 0 && path.length < 90) {
      path.push(at);
      at = flood.next[at];
    }
    if (path.length < 3) {
      /* Short commute: take the scenic route to the harbour instead. */
      path = routeToHarbour(starts[0]);
      if (path.length < 3) return;
    }
    if (Math.random() < 0.5) path.reverse();
    cars.push({ path: path, at: 0, v: Math.floor(Math.random() * 30), speed: 1.1 + Math.random() * 0.5, age: 0 });
  }

  function routeToHarbour(start) {
    var path = [start];
    var seen = {};
    seen[start] = true;
    var i = start;
    for (var n = 0; n < 60 && i !== town.harbour; n++) {
      var best = -1;
      for (var k = 0; k < 4; k++) {
        var j = i + DIRS[k];
        if (!sim.isRoad(town.type[j]) || seen[j]) continue;
        if (best < 0 || far(j) < far(best)) best = j;
      }
      if (best < 0) break;
      seen[best] = true;
      path.push(best);
      i = best;
    }
    return path;
    function far(j) {
      return Math.abs((j % N) - (town.harbour % N)) + Math.abs(Math.floor(j / N) - Math.floor(town.harbour / N));
    }
  }

  function moveCars(dt) {
    var want = Math.min(70, Math.round(town.d.pop / 7), Math.round(town.d.linkedRoads * 0.4));
    if (night > 0.8) want = Math.round(want * 0.5);
    carTimer -= dt;
    if (cars.length < want && carTimer <= 0) {
      spawnCar();
      carTimer = 0.25;
    }
    for (var n = cars.length - 1; n >= 0; n--) {
      var car = cars[n];
      var here = car.path[Math.floor(car.at)];
      if (here === undefined || !sim.isRoad(town.type[here]) || car.at >= car.path.length - 1) {
        cars.splice(n, 1);
        continue;
      }
      var slow = town.d.load[here] > A.BUSY_ROAD ? 0.5 : 1;
      car.age += dt;
      car.at += dt * car.speed * slow * (view.speed > 1 ? 1 + (view.speed - 1) * 0.35 : 1);
    }
  }

  function placeCars() {
    var buckets = {};
    cars.forEach(function (car) {
      var k = Math.floor(car.at);
      var f = car.at - k;
      var a = car.path[k];
      var b = car.path[Math.min(k + 1, car.path.length - 1)];
      var c = car.path[Math.min(k + 2, car.path.length - 1)];
      if (a === undefined || b === undefined) return;
      var step = b - a;
      var after = c - b || step;
      var x = (a % N) + ((b % N) - (a % N)) * f;
      var y = Math.floor(a / N) + (Math.floor(b / N) - Math.floor(a / N)) * f;
      var lane = laneOf(step);
      var laneNext = laneOf(after);
      var e = f * f;
      x += lane[0] + (laneNext[0] - lane[0]) * e;
      y += lane[1] + (laneNext[1] - lane[1]) * e;
      var cell = f < 0.5 ? a : b;
      var turning = f > 0.8 && after !== step ? after : step;
      var fade = Math.min(1, car.age * 3, (car.path.length - 1 - car.at) * 3);
      (buckets[cell] = buckets[cell] || []).push({ x: x, y: y, dir: dirOf(turning), v: car.v, a: Math.max(0, fade) });
    });
    return buckets;
  }

  /* Keep right: offset to the driver's right-hand side. */
  function laneOf(step) {
    if (step === 1) return [0, 0.14];
    if (step === -1) return [0, -0.14];
    if (step === N) return [-0.14, 0];
    return [0.14, 0];
  }

  function dirOf(step) {
    return step === 1 ? 0 : step === -1 ? 1 : step === N ? 2 : 3;
  }

  /* ---------- Effects ---------- */

  function burst(i, kind) {
    var size = town.type[i] ? A.TYPES[town.type[i]].size : 1;
    var x = i % N;
    var y = Math.floor(i / N);
    var cx = (x - y) * 32;
    var cy = (x + y + size) * 16;
    var count = calm ? 4 : kind === "party" ? 26 : kind === "grow" ? 12 : 8;
    var colors = kind === "dust" ? ["#d9c6a0", "#efe0bf"] : kind === "rubble" ? ["#a98a74", "#d3bfa4", "#8b7a80"] : ["#ffd25e", "#ff7f6b", "#7fd6cf", "#fff6e8", "#f28a48"];
    for (var k = 0; k < count && particles.length < 400; k++) {
      var a = (k / count) * Math.PI * 2 + Math.random();
      var speed = 14 + Math.random() * (kind === "party" ? 60 : 24);
      particles.push({
        x: cx + Math.cos(a) * 10 * size,
        y: cy + Math.sin(a) * 5 * size - (kind === "dust" ? 0 : 12),
        vx: Math.cos(a) * speed,
        vy: Math.sin(a) * speed * 0.5 - (kind === "dust" ? 8 : 34 + Math.random() * 30),
        g: kind === "dust" ? 0 : 90,
        life: 0.6 + Math.random() * 0.6,
        age: 0,
        r: kind === "dust" ? 4 + Math.random() * 4 : 1.6 + Math.random() * 1.6,
        color: colors[k % colors.length],
        soft: kind === "dust"
      });
    }
    pops.set(i, { t: 0, kind: kind });
  }

  function float(i, text, color) {
    var size = town.type[i] ? A.TYPES[town.type[i]].size : 1;
    var x = i % N;
    var y = Math.floor(i / N);
    if (floaters.length > 30) floaters.shift();
    floaters.push({ x: (x - y) * 32, y: (x + y + size) * 16 - 12 - art.height(town.type[i], town.lv[i]) * 0.6, text: text, color: color || "#fff6e8", age: 0 });
  }

  function addShake(amount) {
    if (!calm) shake = Math.min(5, shake + amount);
  }

  function popScale(i, dt) {
    var pop = pops.get(i);
    if (!pop) return 1;
    pop.t += dt / 0.55;
    if (pop.t >= 1) {
      pops.delete(i);
      return 1;
    }
    if (calm) return 1;
    var t = pop.t;
    return 1 + Math.sin(t * Math.PI * 2.4) * 0.22 * (1 - t) * (1 - t) - (1 - t) * (1 - t) * (1 - t) * 0.45;
  }

  /* ---------- Frame ---------- */

  function draw(dt, clock) {
    if (!town) return;
    watchSpeed(dt);
    time += dt;
    night = nightAt(clock % 24);
    var ease = calm ? 1 : 1 - Math.pow(0.0008, dt);
    cam.x += (cam.tx - cam.x) * ease;
    cam.y += (cam.ty - cam.y) * ease;
    cam.z += (cam.tz - cam.z) * ease;
    if (Math.abs(cam.z - cam.tz) < 0.001 && Math.abs(cam.x - cam.tx) + Math.abs(cam.y - cam.ty) < 0.15) snapCam();
    shake = Math.max(0, shake - dt * 14);

    var target = cam.z * dpr;
    var step = BAKE_STEPS[BAKE_STEPS.length - 1];
    for (var s = 0; s < BAKE_STEPS.length; s++) {
      if (BAKE_STEPS[s] >= target * 0.92) {
        step = BAKE_STEPS[s];
        break;
      }
    }
    art.setScale(step);

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    drawSea();
    var ox = shake ? (Math.random() - 0.5) * shake : 0;
    var oy = shake ? (Math.random() - 0.5) * shake : 0;
    ctx.setTransform(dpr * cam.z, 0, 0, dpr * cam.z, (W / 2 - cam.x * cam.z + ox) * dpr, (H / 2 - cam.y * cam.z + oy) * dpr);
    if (view.speed > 0) moveCars(dt);
    drawShallows();
    drawGround();
    drawLens();
    drawTarget();
    drawObjects(dt);
    drawGhost();
    drawBadges();
    if (view.selected >= 0 && town.type[view.selected]) pointer(view.selected);
    else if (view.showBadges && town.goal === 0 && !town.d.linkedRoads) pointer(town.harbour);
    drawParticles(dt);
    drawBirds();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    drawSky(clock % 24);
  }

  function drawSea() {
    var g = ctx.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, mix([74, 184, 194], [22, 44, 92], night));
    g.addColorStop(1, mix([44, 146, 172], [14, 30, 70], night));
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);
    ctx.lineWidth = 1.6;
    ctx.lineCap = "round";
    glints.forEach(function (n) {
      var glow = Math.sin(time * 0.9 + n.p);
      if (glow < 0.1) return;
      var x = wrap(n.x * (W + 160) - cam.x * cam.z * 0.98, W + 160) - 80;
      var y = wrap(n.y * (H + 100) - cam.y * cam.z * 0.98, H + 100) - 50;
      ctx.strokeStyle = "rgba(255,255,255," + (glow * (0.26 - night * 0.13)).toFixed(3) + ")";
      ctx.beginPath();
      ctx.moveTo(x - n.w, y);
      ctx.quadraticCurveTo(x - n.w / 2, y - 3, x, y);
      ctx.quadraticCurveTo(x + n.w / 2, y + 3, x + n.w, y);
      ctx.stroke();
    });
  }

  function wrap(v, size) {
    return ((v % size) + size) % size;
  }

  function drawShallows() {
    ctx.fillStyle = "rgba(150,232,226," + (0.2 - night * 0.13) + ")";
    var swell = calm ? 0 : Math.sin(time * 0.8) * 1.5;
    [16, 8].forEach(function (grow) {
      ctx.beginPath();
      for (var i = 0; i < N * N; i++) {
        if (town.land[i] !== 2) continue;
        var x = i % N;
        var y = Math.floor(i / N);
        var cx = (x - y) * 32;
        var cy = (x + y + 1) * 16 + 11;
        var hw = 32 + (grow + swell) * 1.7;
        var hh = 16 + (grow + swell) * 0.85;
        ctx.moveTo(cx, cy - hh);
        ctx.lineTo(cx + hw, cy);
        ctx.lineTo(cx, cy + hh);
        ctx.lineTo(cx - hw, cy);
        ctx.closePath();
      }
      ctx.fill("nonzero");
    });
  }

  /* Tiles rarely change, so once the camera rests they are kept as one picture. */
  function drawGround() {
    var shade = Math.round(night * 20) / 20;
    var key = [cam.x, cam.y, cam.z, shade, canvas.width, canvas.height].join();
    if (!ground) ground = { canvas: document.createElement("canvas"), key: "", seen: "", d: null };
    var rested = ground.seen === key;
    ground.seen = key;
    if (!rested || shake) {
      groundTiles(ctx, night);
    } else {
      if (ground.key !== key || ground.d !== town.d) {
        var layer = ground.canvas;
        if (layer.width !== canvas.width || layer.height !== canvas.height) {
          layer.width = canvas.width;
          layer.height = canvas.height;
        }
        var g = layer.getContext("2d");
        g.setTransform(1, 0, 0, 1, 0, 0);
        g.clearRect(0, 0, layer.width, layer.height);
        g.setTransform(ctx.getTransform());
        groundTiles(g, shade);
        ground.key = key;
        ground.d = town.d;
      }
      ctx.save();
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.drawImage(ground.canvas, 0, 0);
      ctx.restore();
    }
    for (var i = 0; i < N * N; i++) {
      if (!town.land[i]) continue;
      var mask = (town.land[i + 1] ? 0 : 1) | (town.land[i + N] ? 0 : 2);
      var x = i % N;
      var y = Math.floor(i / N);
      if (mask && onScreen(x, y, 1)) foam((x - y) * 32, (x + y) * 16, mask);
    }
    var pier = town.harbour + N;
    drawBoat(((pier % N) - Math.floor(pier / N)) * 32, ((pier % N) + Math.floor(pier / N)) * 16);
  }

  function groundTiles(target, shade) {
    var screen = ctx;
    var tone = night;
    ctx = target;
    night = shade;
    for (var sum = 0; sum < 2 * N - 1; sum++) {
      for (var x = Math.max(0, sum - N + 1); x <= Math.min(N - 1, sum); x++) {
        var y = sum - x;
        groundTile(y * N + x, x, y);
      }
    }
    ctx = screen;
    night = tone;
  }

  function groundTile(i, x, y) {
    var land = town.land[i];
    var t = town.type[i];
    if (!land && t !== T.ROAD && i !== town.harbour + N) return;
    if (!onScreen(x, y, 1)) return;
    var gx = (x - y) * 32;
    var gy = (x + y) * 16;
    if (!land && t === T.ROAD) {
      stampBoth(function (n) { return art.bridge(roadMask(i), n); }, gx, gy);
      return;
    }
    if (land) {
      var mask = (town.land[i + 1] ? 0 : 1) | (town.land[i + N] ? 0 : 2);
      var kind = land === 2 ? "sand" : "grass";
      var v = Math.floor(sim.hash(x, y, 5) * 3);
      stampBoth(function (n) { return art.ground(kind, mask, v, n); }, gx, gy);
      if (sim.isRoad(t)) stampBoth(function (n) { return art.road(roadMask(i), n); }, gx, gy);
    }
    if (i === town.harbour + N) stampBoth(art.pier, gx, gy);
  }

  function foam(gx, gy, mask) {
    var lift = calm ? 0 : Math.sin(time * 1.6 + gx * 0.05) * 0.8;
    ctx.strokeStyle = "rgba(255,255,255," + (0.7 - night * 0.45) + ")";
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    if (mask & 2) {
      ctx.moveTo(gx - 32, gy + 16 + 13 + lift);
      ctx.lineTo(gx, gy + 32 + 13 + lift);
    }
    if (mask & 1) {
      ctx.moveTo(gx, gy + 32 + 13 + lift);
      ctx.lineTo(gx + 32, gy + 16 + 13 + lift);
    }
    ctx.stroke();
  }

  function drawBoat(gx, gy) {
    boat.t = (time * 0.035) % 1;
    var t = boat.t;
    /* Arrives, waits at the pier, then sails off the same way. */
    var away = t < 0.25 ? 1 - t / 0.25 : t < 0.7 ? 0 : (t - 0.7) / 0.3;
    away = away * away * (3 - 2 * away);
    var bob = calm ? 0 : Math.sin(time * 1.8) * 1;
    var bx = gx + 6 - away * 420;
    var by = gy + 34 + away * 210 + bob;
    ctx.fillStyle = "rgba(20,40,70,0.18)";
    ctx.beginPath();
    ctx.ellipse(bx, by + 19, 26, 9, 0.4, 0, Math.PI * 2);
    ctx.fill();
    var a = Math.min(1, (1 - away) * 5);
    stampBoth(art.boat, bx, by, a);
  }

  function drawLens() {
    if (view.lens === "none") return;
    ctx.globalAlpha = 0.72;
    for (var i = 0; i < N * N; i++) {
      if (!town.land[i] && !town.type[i]) continue;
      var color = lensColor(i);
      if (!color) continue;
      var x = i % N;
      var y = Math.floor(i / N);
      if (!onScreen(x, y, 1)) continue;
      ctx.fillStyle = color;
      diamond(x, y, 1, 1);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  function drawTarget() {
    var ghost = view.ghost;
    if (view.selected >= 0 && town.type[view.selected]) {
      var sel = view.selected;
      var info = A.TYPES[town.type[sel]];
      if (info.r) reachRing(sel, info, "rgba(255,246,232,0.9)");
      ctx.strokeStyle = "#fff6e8";
      ctx.lineWidth = 2.4;
      diamond(sel % N, Math.floor(sel / N), info.size, -1);
      ctx.stroke();
    }
    if (!ghost) {
      if (view.hover >= 0 && view.selected !== view.hover) {
        var h = town.ref[view.hover] >= 0 ? town.ref[view.hover] : view.hover;
        var size = town.type[h] ? A.TYPES[town.type[h]].size : 1;
        ctx.strokeStyle = "rgba(255,246,232,0.65)";
        ctx.lineWidth = 1.8;
        diamond(h % N, Math.floor(h / N), size, 1);
        ctx.stroke();
      }
      return;
    }
    var type = A.TYPES[ghost.t];
    if (type && type.r && ghost.cells.length === 1) reachRing(ghost.cells[0].i, type, "rgba(255,246,232,0.95)");
    ghost.cells.forEach(function (cell) {
      var good = cell.ok;
      ctx.fillStyle = ghost.wreck ? (good ? "rgba(228,74,74,0.5)" : "rgba(255,255,255,0.14)") : good ? "rgba(255,240,190,0.62)" : cell.same ? "rgba(255,255,255,0.16)" : "rgba(228,74,74,0.55)";
      diamond(cell.i % N, Math.floor(cell.i / N), cell.size, 1);
      ctx.fill();
      if (cell.same) return;
      ctx.strokeStyle = ghost.wreck || !good ? "#d63c3c" : "#ffffff";
      ctx.lineWidth = 2;
      ctx.stroke();
    });
  }

  function reachRing(i, info, color) {
    var c = (info.size - 1) / 2;
    var cx = (i % N) + c + 0.5;
    var cy = Math.floor(i / N) + c + 0.5;
    var r = info.r + c + 0.5;
    var sx = (cx - cy) * 32;
    var sy = (cx + cy) * 16;
    ctx.save();
    ctx.beginPath();
    ctx.ellipse(sx, sy, r * 45.25, r * 22.63, 0, 0, Math.PI * 2);
    ctx.fillStyle = "rgba(255,246,214,0.16)";
    ctx.fill();
    ctx.setLineDash([9, 7]);
    ctx.lineDashOffset = calm ? 0 : -time * 14;
    ctx.lineWidth = 2;
    ctx.strokeStyle = color;
    ctx.stroke();
    ctx.restore();
  }

  function drawObjects(dt) {
    var buckets = placeCars();
    var lensOn = view.lens !== "none";
    var clear = view.ghost && view.ghost.cells.length ? view.ghost.cells[view.ghost.cells.length - 1].i : -1;
    var clearX = clear % N;
    var clearY = Math.floor(clear / N);
    for (var sum = 0; sum < 2 * N - 1; sum++) {
      for (var x = Math.max(0, sum - N + 1); x <= Math.min(N - 1, sum); x++) {
        var y = sum - x;
        var i = y * N + x;
        var list = buckets[i];
        if (list) list.forEach(drawCar);
        /* A 2x2 building is drawn on its middle row, keyed by its right-hand cell. */
        var at = town.ref[i];
        if (at < 0) continue;
        var t = town.type[at];
        if (t === T.ROAD) continue;
        var size = A.TYPES[t].size;
        if (size === 2 && i !== at + 1) continue;
        if (size === 1 && at !== i) continue;
        var bx = at % N;
        var by = Math.floor(at / N);
        if (!onScreen(bx, by, size)) continue;
        var alpha = lensOn ? 0.42 : 1;
        if (clear >= 0 && at !== clear) {
          var gap = bx + by + size - (clearX + clearY + 1);
          var side = Math.abs(bx - by - (clearX - clearY));
          if (gap > 0 && gap < 7 && side <= size + 0.5 && art.height(t, town.lv[at]) > gap * 14) alpha = Math.min(alpha, 0.38);
        }
        drawBuilding(at, t, bx, by, size, alpha, dt);
      }
    }
  }

  function drawCar(car) {
    var x = (car.x - car.y) * 32;
    var y = (car.x + car.y + 1) * 16;
    stampBoth(function (n) { return art.car(car.dir, car.v % 6 === 3 ? 3 : car.v % 6, n); }, x, y, car.a);
  }

  function drawBuilding(i, t, bx, by, size, alpha, dt) {
    var gx = (bx - by) * 32;
    var gy = (bx + by) * 16;
    var lv = town.lv[i];
    var v = sim.isZone(t) || t === T.GROVE || t === T.PARK ? variant(i) : 0;
    if (t === T.HOME && !lv) v = 0;
    var scale = popScale(i, dt);
    ctx.save();
    if (scale !== 1) {
      var base = gy + size * 24;
      ctx.translate(gx, base);
      ctx.scale(2 - scale, scale);
      ctx.translate(-gx, -base);
    }
    stampBoth(function (n) { return art.building(t, lv, v, n); }, gx, gy, alpha);
    ctx.translate(gx, gy);
    animate(i, t, lv, alpha);
    ctx.restore();
    if (sim.isZone(t) && lv < 5 && town.pr[i] > 4 && view.showBadges && alpha === 1) growBar(gx, gy, town.pr[i]);
  }

  function growBar(gx, gy, pr) {
    ctx.fillStyle = "rgba(50,32,60,0.55)";
    round(gx - 11, gy + 25, 22, 4, 2);
    ctx.fill();
    ctx.fillStyle = "#9be27a";
    round(gx - 10, gy + 26, Math.max(2, 20 * (pr / 100)), 2, 1);
    ctx.fill();
  }

  function round(x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  function animate(i, t, lv, alpha) {
    var active = sim.isActive(town, town.d, i);
    ctx.globalAlpha = alpha;
    var phase = i * 0.7;
    if (t === T.BREEZE) {
      art.blades(ctx, phase + (active && !calm ? time * 1.7 : 0.4), night);
    } else if (t === T.WORK && lv && town.occ[i] > 0) {
      var spots = [null, [[0, 27]], [[-0.6, 38]], [[-0.6, 52], [4.5, 46]], [[-1.3, 66], [5, 58]], [[-16, 82], [-9.6, 72]]][lv];
      var ground = [0, 9.6, 8, 7, 7, 15][lv];
      spots.forEach(function (p, k) { smoke(p[0], ground - p[1], phase + k * 1.7, 1); });
    } else if (t === T.KILN && active) {
      smoke(32.6, 31.7 - 60, phase, 2);
      smoke(-26.9, 32.6 - 38, phase + 2, 1.1);
      smoke(-3.2, 43.8 - 38, phase + 4, 1.1);
    } else if (t === T.SQUARE && active && !calm) {
      ctx.fillStyle = "rgba(225,252,255,0.9)";
      for (var k = 0; k < 12; k++) {
        var f = (time * 0.9 + k / 12) % 1;
        var a = k * 2.1;
        ctx.beginPath();
        ctx.arc(Math.cos(a) * f * 11, 3 - 11 * f * (1 - f) * 3.4 + f * 9 + Math.sin(a) * f * 5, 1, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.globalAlpha = 1;
  }

  function smoke(x, y, phase, size) {
    if (calm) return;
    for (var k = 0; k < 4; k++) {
      var f = (time * 0.24 + phase + k / 4) % 1;
      ctx.fillStyle = "rgba(" + (night > 0.5 ? "120,120,160" : "236,228,232") + "," + (0.5 * (1 - f) * Math.min(1, f * 6)).toFixed(3) + ")";
      ctx.beginPath();
      ctx.arc(x + f * 13 * size + Math.sin(f * 6 + phase) * 2, y - f * 26 * size, (2 + f * 6) * size, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  function drawGhost() {
    var ghost = view.ghost;
    if (!ghost || ghost.wreck) return;
    ghost.cells.forEach(function (cell) {
      if (!cell.ok || ghost.t === T.ROAD) return;
      var x = cell.i % N;
      var y = Math.floor(cell.i / N);
      ctx.globalAlpha = 0.78;
      stamp(art.building(ghost.t, 0, 0, night > 0.5), (x - y) * 32, (x + y) * 16);
      ctx.globalAlpha = 1;
    });
  }

  /* Signs over buildings that need help. Drawn at a steady size on screen. */
  function drawBadges() {
    if (!view.showBadges) return;
    var scale = sim.clamp(1 / cam.z, 0.5, 1.5);
    town.d.buildings.forEach(function (i) {
      var t = town.type[i];
      var info = A.TYPES[t];
      var zone = sim.isZone(t);
      var kind = null;
      if (!zone && !info.road) return;
      if (!town.d.access[i]) kind = "road";
      else if ((zone || info.use) && !town.d.powered[i]) kind = "power";
      else if (t === T.HOME && town.lv[i] && town.d.homeMood[i] < 40) kind = "sad";
      if (!kind) return;
      var x = i % N;
      var y = Math.floor(i / N);
      if (!onScreen(x, y, info.size)) return;
      var bob = calm ? 0 : Math.sin(time * 3 + i) * 1.6;
      ctx.save();
      ctx.translate((x - y) * 32, (x + y + info.size) * 16 - art.height(t, town.lv[i]) - 6 + bob);
      ctx.scale(scale, scale);
      badge(kind);
      ctx.restore();
    });
  }

  /* A bouncing arrow over the chosen building, visible even in a dense street. */
  function pointer(i) {
    var size = A.TYPES[town.type[i]].size;
    var scale = sim.clamp(1 / cam.z, 0.5, 1.5);
    var bob = calm ? 0 : Math.abs(Math.sin(time * 4)) * 5;
    ctx.save();
    ctx.translate(((i % N) - Math.floor(i / N)) * 32, ((i % N) + Math.floor(i / N) + size) * 16 - art.height(town.type[i], town.lv[i]) - 8);
    ctx.scale(scale, scale);
    ctx.translate(0, -bob);
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(-13, -15);
    ctx.lineTo(-5, -15);
    ctx.lineTo(-5, -28);
    ctx.lineTo(5, -28);
    ctx.lineTo(5, -15);
    ctx.lineTo(13, -15);
    ctx.closePath();
    ctx.lineJoin = "round";
    ctx.lineWidth = 6;
    ctx.strokeStyle = "#3b2440";
    ctx.stroke();
    ctx.lineWidth = 2.5;
    ctx.strokeStyle = "#fff6e8";
    ctx.stroke();
    ctx.fillStyle = "#f07f3a";
    ctx.fill();
    ctx.restore();
  }

  function badge(kind) {
    ctx.fillStyle = kind === "sad" ? "#f2b13d" : "#e0483f";
    ctx.beginPath();
    ctx.moveTo(-4, 6);
    ctx.lineTo(4, 6);
    ctx.lineTo(0, 13);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(0, -1, 10, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = "#ffffff";
    ctx.lineWidth = 1.6;
    ctx.stroke();
    ctx.fillStyle = "#ffffff";
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    if (kind === "power") {
      ctx.beginPath();
      ctx.moveTo(1.5, -8);
      ctx.lineTo(-4, 0.4);
      ctx.lineTo(-0.6, 0.4);
      ctx.lineTo(-1.6, 6);
      ctx.lineTo(4, -2.6);
      ctx.lineTo(0.6, -2.6);
      ctx.closePath();
      ctx.fill();
    } else if (kind === "road") {
      ctx.beginPath();
      ctx.moveTo(-2.4, -7);
      ctx.lineTo(2.4, -7);
      ctx.lineTo(5.4, 5);
      ctx.lineTo(-5.4, 5);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = "#e0483f";
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(0, -5.4);
      ctx.lineTo(0, -3);
      ctx.moveTo(0, -0.6);
      ctx.lineTo(0, 2.6);
      ctx.stroke();
    } else {
      ctx.beginPath();
      ctx.arc(-3, -3, 1.4, 0, Math.PI * 2);
      ctx.arc(3, -3, 1.4, 0, Math.PI * 2);
      ctx.fill();
      ctx.lineWidth = 1.7;
      ctx.beginPath();
      ctx.arc(0, 5, 4, Math.PI * 1.15, Math.PI * 1.85);
      ctx.stroke();
    }
  }

  function drawParticles(dt) {
    for (var n = particles.length - 1; n >= 0; n--) {
      var p = particles[n];
      p.age += dt;
      if (p.age > p.life) {
        particles.splice(n, 1);
        continue;
      }
      p.vy += p.g * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vx *= 1 - dt * 1.6;
      var f = 1 - p.age / p.life;
      ctx.globalAlpha = p.soft ? f * 0.6 : Math.min(1, f * 2);
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.soft ? p.r * (1.6 - f * 0.6) : p.r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
    var scale = sim.clamp(1 / cam.z, 0.5, 1.8);
    ctx.textAlign = "center";
    ctx.font = "800 " + 14 * scale + "px ui-rounded, 'SF Pro Rounded', Nunito, 'Trebuchet MS', system-ui, sans-serif";
    for (n = floaters.length - 1; n >= 0; n--) {
      var f2 = floaters[n];
      f2.age += dt / 1.5;
      if (f2.age >= 1) {
        floaters.splice(n, 1);
        continue;
      }
      var rise = (1 - (1 - f2.age) * (1 - f2.age)) * 26 * scale;
      ctx.globalAlpha = Math.min(1, (1 - f2.age) * 3);
      ctx.lineWidth = 3.6 * scale;
      ctx.lineJoin = "round";
      ctx.strokeStyle = "rgba(52,28,62,0.85)";
      ctx.strokeText(f2.text, f2.x, f2.y - rise);
      ctx.fillStyle = f2.color;
      ctx.fillText(f2.text, f2.x, f2.y - rise);
    }
    ctx.globalAlpha = 1;
  }

  function drawBirds() {
    if (calm || night > 0.6) return;
    ctx.strokeStyle = "rgba(255,255,255,0.92)";
    ctx.lineWidth = 1.7;
    ctx.lineCap = "round";
    for (var k = 0; k < 5; k++) {
      var t = time * 0.05 + k * 0.021;
      var x = Math.cos(t * 2.1) * 620 + k * 22;
      var y = 430 + Math.sin(t * 1.7) * 330 + (k % 2) * 14;
      var flap = Math.sin(time * 6 + k) * 3;
      ctx.beginPath();
      ctx.moveTo(x - 6, y - flap);
      ctx.quadraticCurveTo(x - 2, y - 3, x, y);
      ctx.quadraticCurveTo(x + 2, y - 3, x + 6, y - flap);
      ctx.stroke();
    }
  }

  function drawSky(hour) {
    var warm = 0;
    if (hour > 16.5 && hour < 20.5) warm = 1 - Math.abs(hour - 18.6) / 2.1;
    if (hour > 4.8 && hour < 8) warm = Math.max(warm, 0.8 * (1 - Math.abs(hour - 6.3) / 1.7));
    if (warm > 0) {
      ctx.fillStyle = "rgba(255,132,72," + (warm * 0.17).toFixed(3) + ")";
      ctx.fillRect(0, 0, W, H);
    }
    var g = ctx.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.45, W / 2, H / 2, Math.max(W, H) * 0.75);
    g.addColorStop(0, "rgba(28,16,52,0)");
    g.addColorStop(1, "rgba(28,16,52," + (0.2 + night * 0.16) + ")");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);
  }

  view.init = init;
  view.resize = resize;
  view.setTown = setTown;
  view.draw = draw;
  view.cam = cam;
  view.panBy = panBy;
  view.zoomAt = zoomAt;
  view.focus = focus;
  view.home = home;
  view.snap = snapCam;
  view.pickTile = pickTile;
  view.pickBuilding = pickBuilding;
  view.toScreen = toScreen;
  view.burst = burst;
  view.float = float;
  view.shake = addShake;
  view.size = function () { return { w: W, h: H }; };
  view.isCalm = function () { return calm; };
  A.view = view;
})(window);
