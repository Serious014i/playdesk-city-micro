/*
 * The town simulation. Pure state in, state out: no DOM, no timers.
 *
 * recompute() derives everything that depends on layout (roads, power, reach,
 * smoke, traffic, mood) and runs after every edit, so the reasons shown to the
 * player are always the same ones tick() acts on.
 */
(function (root) {
  "use strict";

  var A = root.Apricotta;
  var T = A.T;
  var N = A.N;
  var CELLS = N * N;
  var DIRS = [1, -1, N, -N];
  var SERVICES = {};
  SERVICES[T.PARK] = "park";
  SERVICES[T.CLINIC] = "clinic";
  SERVICES[T.SCHOOL] = "school";
  SERVICES[T.WATCH] = "watch";
  SERVICES[T.SQUARE] = "square";
  SERVICES[T.TRAM] = "tram";
  SERVICES[T.THEATRE] = "theatre";
  var SERVICE_KEYS = ["park", "clinic", "school", "watch", "square", "tram", "theatre"];

  function clamp(v, lo, hi) {
    return v < lo ? lo : v > hi ? hi : v;
  }

  function hash(x, y, seed) {
    var h = (Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(seed, 2246822519)) | 0;
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    h ^= h >>> 16;
    return (h >>> 0) / 4294967296;
  }

  function noise(x, y, seed) {
    var xi = Math.floor(x);
    var yi = Math.floor(y);
    var fx = x - xi;
    var fy = y - yi;
    fx = fx * fx * (3 - 2 * fx);
    fy = fy * fy * (3 - 2 * fy);
    var top = hash(xi, yi, seed) * (1 - fx) + hash(xi + 1, yi, seed) * fx;
    var low = hash(xi, yi + 1, seed) * (1 - fx) + hash(xi + 1, yi + 1, seed) * fx;
    return top * (1 - fy) + low * fy;
  }

  function random(s) {
    s.rng = (s.rng + 0x6d2b79f5) | 0;
    var t = Math.imul(s.rng ^ (s.rng >>> 15), 1 | s.rng);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  function blob(x, y, cx, cy, r) {
    var dx = x - cx;
    var dy = y - cy;
    return 1 - Math.sqrt(dx * dx + dy * dy) / r;
  }

  /* Uses only basic arithmetic so a seed gives the same island in every engine. */
  function makeTerrain(seed, island) {
    var land = new Uint8Array(CELLS);
    var x;
    var y;
    var c = (N - 1) / 2;
    for (y = 2; y < N - 2; y++) {
      for (x = 2; x < N - 2; x++) {
        var v;
        if (island === 1) {
          v = Math.min(blob(x, y, c, c, 13.2), -blob(x, y, c + 7.5, c - 4.5, 6.4) + 0.12);
        } else if (island === 2) {
          v = Math.max(blob(x, y, c - 5.2, c + 3.2, 8.6), blob(x, y, c + 6.2, c - 5.2, 7.2));
        } else {
          v = blob(x, y, c, c, 12.6);
        }
        v += (noise(x * 0.32, y * 0.32, seed) - 0.5) * 0.34;
        land[y * N + x] = v > 0.06 ? 1 : 0;
      }
    }
    tidyLand(land);
    var harbour = placeHarbour(land, island);
    for (y = 1; y < N - 1; y++) {
      for (x = 1; x < N - 1; x++) {
        var i = y * N + x;
        if (!land[i]) continue;
        for (var k = 0; k < 4; k++) {
          if (!land[i + DIRS[k]]) land[i] = 2;
        }
      }
    }
    return { land: land, harbour: harbour };
  }

  /* Drops specks and one-tile spurs, which look untidy and waste clicks. */
  function tidyLand(land) {
    for (var pass = 0; pass < 3; pass++) {
      for (var i = N; i < CELLS - N; i++) {
        var around = 0;
        for (var k = 0; k < 4; k++) if (land[i + DIRS[k]]) around++;
        if (land[i] && around < 2) land[i] = 0;
        else if (!land[i] && around >= 3) land[i] = 1;
      }
    }
  }

  function placeHarbour(land, island) {
    var want = island === 2 ? 9 : island === 1 ? 12 : 14;
    for (var spread = 0; spread < 9; spread++) {
      for (var side = -1; side <= 1; side += 2) {
        var x = want + spread * side;
        for (var y = N - 4; y > N / 2; y--) {
          var i = y * N + x;
          if (land[i]) {
            if (land[i - N] && land[i - 2 * N] && !land[i + N] && !land[i + 2 * N]) return i;
            break;
          }
        }
      }
    }
    /* Unusual coast: carve a landing at the preferred column. */
    var row = N - 4;
    while (row > N / 2 && !land[row * N + want]) row--;
    for (var out = row + 1; out < N; out++) land[out * N + want] = 0;
    for (var up = 0; up < 3; up++) land[(row - up) * N + want] = 1;
    return row * N + want;
  }

  function create(seed, island) {
    seed = seed >>> 0;
    island = clamp(island | 0, 0, A.ISLANDS.length - 1);
    var terrain = makeTerrain(seed, island);
    var s = {
      seed: seed,
      island: island,
      land: terrain.land,
      harbour: terrain.harbour,
      type: new Uint8Array(CELLS),
      ref: new Int16Array(CELLS).fill(-1),
      lv: new Uint8Array(CELLS),
      occ: new Uint8Array(CELLS),
      pr: new Uint8Array(CELLS),
      money: A.START_MONEY,
      tax: 10,
      hour: 8,
      goal: 0,
      unlocked: {},
      aidHours: 0,
      aids: 0,
      festHours: 0,
      streak: 0,
      bestStreak: 0,
      peak: 0,
      won: false,
      rng: seed ^ 0x5bd1e995,
      undo: [],
      d: null
    };
    A.START_UNLOCKS.forEach(function (t) { s.unlocked[t] = true; });
    var hx = s.harbour % N;
    var hy = Math.floor(s.harbour / N);
    for (var i = 0; i < CELLS; i++) {
      var x = i % N;
      var y = Math.floor(i / N);
      if (s.land[i] !== 1) continue;
      var near = Math.max(Math.abs(x - hx), Math.abs(y - hy));
      if (near > 3 && noise(x * 0.45, y * 0.45, seed + 77) > 0.61 && hash(x, y, seed + 5) > 0.2) {
        s.type[i] = T.GROVE;
        s.ref[i] = i;
      }
    }
    s.type[s.harbour] = T.HARBOUR;
    s.ref[s.harbour] = s.harbour;
    recompute(s);
    return s;
  }

  function isRoad(t) {
    return t === T.ROAD || t === T.HARBOUR;
  }

  function isZone(t) {
    return t === T.HOME || t === T.SHOP || t === T.WORK;
  }

  function footprint(i, size) {
    return size === 2 ? [i, i + 1, i + N, i + N + 1] : [i];
  }

  /* Road cells that touch a building, connected ones only when asked. */
  function touchingRoads(s, i, conn) {
    var size = A.TYPES[s.type[i]].size;
    var cells = footprint(i, size);
    var out = [];
    for (var c = 0; c < cells.length; c++) {
      for (var k = 0; k < 4; k++) {
        var j = cells[c] + DIRS[k];
        if (j < 0 || j >= CELLS || !isRoad(s.type[j])) continue;
        if (conn && !conn[j]) continue;
        if (out.indexOf(j) < 0) out.push(j);
      }
    }
    return out;
  }

  function floodRoads(s, sources) {
    var dist = new Int16Array(CELLS).fill(-1);
    var next = new Int16Array(CELLS).fill(-1);
    var queue = [];
    sources.forEach(function (i) {
      if (dist[i] < 0) {
        dist[i] = 0;
        queue.push(i);
      }
    });
    for (var head = 0; head < queue.length; head++) {
      var i = queue[head];
      for (var k = 0; k < 4; k++) {
        var j = i + DIRS[k];
        if (j < 0 || j >= CELLS || dist[j] >= 0 || !isRoad(s.type[j])) continue;
        dist[j] = dist[i] + 1;
        next[j] = i;
        queue.push(j);
      }
    }
    return { dist: dist, next: next, order: queue };
  }

  function powerUse(s, i) {
    var t = s.type[i];
    if (isZone(t)) return A.USE[t][s.lv[i]];
    return A.TYPES[t].use || 0;
  }

  function paint(map, i, size, radius, fn) {
    var cx = (i % N) + (size - 1) / 2;
    var cy = Math.floor(i / N) + (size - 1) / 2;
    var reach = radius + (size - 1) / 2;
    var x0 = Math.max(0, Math.ceil(cx - reach));
    var x1 = Math.min(N - 1, Math.floor(cx + reach));
    var y0 = Math.max(0, Math.ceil(cy - reach));
    var y1 = Math.min(N - 1, Math.floor(cy + reach));
    for (var y = y0; y <= y1; y++) {
      for (var x = x0; x <= x1; x++) {
        var dx = x - cx;
        var dy = y - cy;
        var dist = Math.sqrt(dx * dx + dy * dy);
        if (dist <= reach + 0.35) map[y * N + x] += fn(dist, reach);
      }
    }
  }

  function one() {
    return 1;
  }

  function recompute(s) {
    var d = {};
    var i;
    var k;
    s.d = d;

    d.conn = new Uint8Array(CELLS);
    var harbourFlood = floodRoads(s, [s.harbour]);
    harbourFlood.order.forEach(function (j) { d.conn[j] = 1; });
    d.linkedRoads = harbourFlood.order.length - 1;

    d.buildings = [];
    d.access = new Uint8Array(CELLS);
    d.counts = {};
    d.linked = {};
    d.levels = {};
    [T.HOME, T.SHOP, T.WORK].forEach(function (t) { d.levels[t] = [0, 0, 0, 0, 0, 0]; });
    for (k = 1; k <= T.HARBOUR; k++) {
      d.counts[k] = 0;
      d.linked[k] = 0;
    }
    for (i = 0; i < CELLS; i++) {
      var t = s.type[i];
      if (!t || s.ref[i] !== i) continue;
      d.counts[t]++;
      if (isRoad(t)) continue;
      d.buildings.push(i);
      if (touchingRoads(s, i, d.conn).length) {
        d.access[i] = 1;
        d.linked[t]++;
      }
      if (isZone(t)) {
        for (k = 1; k <= s.lv[i]; k++) d.levels[t][k]++;
      }
    }

    computePower(s, d);
    computeReach(s, d);
    computeTraffic(s, d);
    computeTotals(s, d);
    computeMood(s, d);
    computeDemand(s, d);
    computeBudget(s, d);
    return s;
  }

  function computePower(s, d) {
    var plantRoads = [];
    d.supply = 0;
    d.draw = 0;
    d.powered = new Uint8Array(CELLS);
    d.buildings.forEach(function (i) {
      var info = A.TYPES[s.type[i]];
      if (info.supply && d.access[i]) {
        d.supply += info.supply;
        d.powered[i] = 1;
        touchingRoads(s, i, d.conn).forEach(function (j) { plantRoads.push(j); });
      }
    });
    var flood = floodRoads(s, plantRoads);
    var queue = [];
    d.buildings.forEach(function (i) {
      var use = powerUse(s, i);
      if (!use || !d.access[i]) return;
      d.draw += use;
      var best = 9999;
      touchingRoads(s, i, d.conn).forEach(function (j) {
        if (flood.dist[j] >= 0) best = Math.min(best, flood.dist[j]);
      });
      /* Public services come first; then the closest to a plant. */
      if (best < 9999) queue.push({ i: i, use: use, rank: isZone(s.type[i]) ? best + 1000 : best });
    });
    queue.sort(function (a, b) { return a.rank - b.rank || a.i - b.i; });
    var left = d.supply;
    queue.forEach(function (entry) {
      if (entry.use <= left) {
        left -= entry.use;
        d.powered[entry.i] = 1;
      }
    });
    d.spare = d.supply - d.draw;
  }

  function computeReach(s, d) {
    d.reach = {};
    SERVICE_KEYS.forEach(function (key) { d.reach[key] = new Uint8Array(CELLS); });
    d.smoke = new Float32Array(CELLS);
    d.shopNear = new Uint8Array(CELLS);
    d.great = false;
    d.buildings.forEach(function (i) {
      var t = s.type[i];
      var info = A.TYPES[t];
      if (SERVICES[t] && isActive(s, d, i)) {
        paint(d.reach[SERVICES[t]], i, info.size, info.r, one);
      }
      if (t === T.TREE && isActive(s, d, i)) d.great = true;
      if (t === T.SHOP && s.lv[i] > 0 && d.powered[i]) paint(d.shopNear, i, 1, 5, one);
      if (t === T.WORK && s.lv[i] > 0) {
        var puff = 5 + s.lv[i] * 1.6;
        paint(d.smoke, i, 1, 3, function (dist, reach) { return puff * (1 - dist / (reach + 1)); });
      }
      if (t === T.KILN && d.access[i]) {
        paint(d.smoke, i, 2, 4, function (dist, reach) { return 20 * (1 - dist / (reach + 1.5)); });
      }
    });
    d.buildings.forEach(function (i) {
      var t = s.type[i];
      if (t === T.GROVE) paint(d.smoke, i, 1, 1, function () { return -1.8; });
      if (t === T.PARK) paint(d.smoke, i, 1, 1.5, function () { return -2.5; });
    });
    for (var i = 0; i < CELLS; i++) d.smoke[i] = Math.max(0, d.smoke[i]);
  }

  /* Parks and trees need nothing; every other service needs a road and power. */
  function isActive(s, d, i) {
    var info = A.TYPES[s.type[i]];
    if (info.road && !d.access[i]) return false;
    if (info.use && !d.powered[i]) return false;
    return true;
  }

  function computeTraffic(s, d) {
    var jobRoads = [];
    var shopRoads = [];
    d.load = new Float32Array(CELLS);
    d.buildings.forEach(function (i) {
      var t = s.type[i];
      if ((t !== T.SHOP && t !== T.WORK) || !s.lv[i]) return;
      touchingRoads(s, i, d.conn).forEach(function (j) {
        jobRoads.push(j);
        if (t === T.SHOP) shopRoads.push(j);
      });
    });
    d.toJobs = floodRoads(s, jobRoads);
    d.toShops = floodRoads(s, shopRoads);
    d.buildings.forEach(function (i) {
      if (s.type[i] !== T.HOME || !s.occ[i]) return;
      follow(d.toJobs, s.occ[i] * 0.55);
      follow(d.toShops, s.occ[i] * 0.3);
      function follow(flood, amount) {
        var at = -1;
        touchingRoads(s, i, d.conn).forEach(function (j) {
          if (flood.dist[j] >= 0 && (at < 0 || flood.dist[j] < flood.dist[at])) at = j;
        });
        while (at >= 0) {
          d.load[at] += amount;
          at = flood.next[at];
        }
      }
    });
    for (var i = 0; i < CELLS; i++) {
      if (d.load[i] && d.reach.tram[i]) d.load[i] *= 0.45;
    }
  }

  function computeTotals(s, d) {
    d.pop = 0;
    d.popCap = 0;
    d.shopJobs = 0;
    d.workJobs = 0;
    d.staff = 0;
    d.openPlots = {};
    d.openPlots[T.HOME] = d.openPlots[T.SHOP] = d.openPlots[T.WORK] = 0;
    d.served = {};
    SERVICE_KEYS.forEach(function (key) { d.served[key] = 0; });
    d.buildings.forEach(function (i) {
      var t = s.type[i];
      if (!isZone(t)) return;
      if (!s.lv[i]) d.openPlots[t]++;
      var working = d.access[i] && d.powered[i];
      var cap = A.CAP[t][s.lv[i]];
      if (t === T.HOME) {
        d.pop += s.occ[i];
        d.popCap += working ? cap : 0;
        SERVICE_KEYS.forEach(function (key) {
          if (d.reach[key][i]) d.served[key] += s.occ[i];
        });
      } else {
        d.staff += s.occ[i];
        if (working && t === T.SHOP) d.shopJobs += cap;
        if (working && t === T.WORK) d.workJobs += cap;
      }
    });
    d.jobs = d.shopJobs + d.workJobs;
    d.workers = Math.round(d.pop * A.WORKER_SHARE);
    d.jobless = Math.max(0, d.workers - d.jobs);
    d.staffing = d.jobs ? Math.min(1, d.workers / d.jobs) : 1;
  }

  /* The mood of a home is exactly the sum of these lines, clamped to 0..100. */
  function moodFactors(s, i) {
    var d = s.d;
    var out = [{ k: "base", label: "Island life", v: 50 }];
    function add(k, label, v, fix) {
      if (Math.round(v)) out.push({ k: k, label: label, v: Math.round(v), fix: fix });
    }
    if (!d.access[i]) add("road", "No road to the harbour", -40, "Connect a road that leads to the harbour.");
    if (!d.powered[i]) add("power", "No power", -35, d.access[i] ? "Add a power source beside a road." : "Power travels along roads.");
    if (d.pop > 14) {
      if (d.jobless > 0) {
        add("jobs", "Neighbours out of work", -clamp((d.jobless / Math.max(1, d.workers)) * 50, 2, 20), "Mark out more shops or workshops.");
      } else {
        add("jobs", "Jobs for everyone", 5);
      }
    }
    if (d.shopNear[i]) add("shop", "Shop within 5 tiles", 6);
    else if (d.pop > 30) add("shop", "No shop within 5 tiles", -6, "Mark out a shop within 5 tiles.");

    if (d.reach.park[i]) add("park", d.reach.park[i] > 1 ? "Parks nearby" : "Park nearby", d.reach.park[i] > 1 ? 12 : 8);
    else if (s.unlocked[T.PARK] && s.lv[i] >= 2) add("park", "No park within 3 tiles", -4, "Build a park within 3 tiles.");

    wants("clinic", T.CLINIC, "Clinic in reach", "No clinic in reach", 8, "Build a clinic within 6 tiles.");
    wants("school", T.SCHOOL, "School in reach", "No school in reach", 8, "Build a school within 7 tiles.");
    wants("watch", T.WATCH, "Watch house in reach", "No watch house in reach", 6, "Build a watch house within 6 tiles.");
    wants("theatre", T.THEATRE, "Theatre in reach", "No theatre in reach", 8, "Build a theatre within 8 tiles.");
    if (d.reach.square[i]) add("square", "Fountain square nearby", 5);

    add("smoke", "Smoke in the air", -Math.min(26, d.smoke[i]), "Move workshops or kilns away, or plant trees.");
    add("traffic", "Busy street", -trafficPenalty(s, i), "Add a second route or a tram stop.");
    var tax = (10 - s.tax) * (s.tax > 10 ? 2.2 : 1.4);
    add("tax", s.tax > 10 ? "High taxes" : "Low taxes", tax, "Lower the tax rate in the budget.");
    if (s.festHours > 0) add("fest", "Harbour festival", 6);
    if (s.aidHours > 0) add("aid", "Belt-tightening after the rescue", -4, "This passes by itself.");
    if (d.great) add("great", "The Great Apricot Tree", 8);
    return out;

    /* Bigger homes expect more, which is what makes the late game harder. */
    function wants(key, type, yes, no, v, fix) {
      if (d.reach[key][i]) add(key, yes, v);
      else if (s.unlocked[type] && s.lv[i] >= (key === "theatre" ? 4 : 3)) add(key, no, -5, fix);
    }
  }

  function trafficPenalty(s, i) {
    var worst = 0;
    touchingRoads(s, i, null).forEach(function (j) { worst = Math.max(worst, s.d.load[j]); });
    return clamp((worst - A.BUSY_ROAD) / 14, 0, 14);
  }

  function computeMood(s, d) {
    d.homeMood = new Uint8Array(CELLS);
    var sum = 0;
    var weight = 0;
    d.buildings.forEach(function (i) {
      if (s.type[i] !== T.HOME) return;
      var total = 0;
      moodFactors(s, i).forEach(function (f) { total += f.v; });
      d.homeMood[i] = clamp(Math.round(total), 0, 100);
      if (s.lv[i]) {
        var w = Math.max(1, s.occ[i]);
        sum += d.homeMood[i] * w;
        weight += w;
      }
    });
    d.mood = weight ? Math.round(sum / weight) : 60;
  }

  function computeDemand(s, d) {
    var settlers = d.jobs / A.WORKER_SHARE + 15;
    var welcome = clamp((d.mood - 30) / 15, 0, 1);
    var r = (settlers - d.popCap) / Math.max(16, d.popCap * 0.22);
    d.demand = {};
    d.demand[T.HOME] = clamp(r > 0 ? r * welcome : r, -1, 1);
    d.demand[T.SHOP] = clamp((d.pop * 0.27 + 3 - d.shopJobs) / Math.max(8, d.shopJobs * 0.25), -1, 1);
    d.demand[T.WORK] = clamp((d.pop * 0.35 + 5 - d.workJobs) / Math.max(8, d.workJobs * 0.25), -1, 1);
    d.welcome = welcome;
    if (d.pop < 6) {
      d.demand[T.SHOP] = Math.min(d.demand[T.SHOP], 0);
      d.demand[T.WORK] = Math.min(d.demand[T.WORK], 0);
    }
  }

  function computeBudget(s, d) {
    var rate = s.tax / 10;
    var b = { homes: d.pop * 1.0 * rate, shops: 0, works: 0, stipend: A.STIPEND, festival: 0, lines: {}, upkeep: 0 };
    d.buildings.forEach(function (i) {
      if (s.type[i] === T.SHOP) b.shops += s.occ[i] * 1.1 * rate;
      if (s.type[i] === T.WORK) b.works += s.occ[i] * 0.9 * rate;
    });
    for (var t = 1; t < T.HARBOUR; t++) {
      var cost = d.counts[t] * A.TYPES[t].up;
      if (!cost) continue;
      if (s.aidHours > 0) cost *= 0.5;
      b.lines[t] = cost;
      b.upkeep += cost;
    }
    /* Running a bigger town costs more per head, so growth alone never pays for everything. */
    b.staff = d.pop * Math.min(0.85, d.pop / 1500) * (s.aidHours > 0 ? 0.5 : 1);
    b.upkeep += b.staff;
    b.income = b.homes + b.shops + b.works + b.stipend;
    d.budget = b;
    d.net = b.income - b.upkeep;
  }

  /* ---------- Why is it (not) growing? ---------- */

  function growthChecks(s, i) {
    var d = s.d;
    var t = s.type[i];
    var lv = s.lv[i];
    var next = lv + 1;
    var out = [];
    if (!isZone(t) || next > 5) return out;
    function check(k, ok, label, fix) {
      out.push({ k: k, ok: !!ok, label: label, fix: ok ? "" : fix });
    }
    check("road", d.access[i], "Road to the harbour", "Touch it with a road that leads to the harbour.");
    var extra = A.USE[t][next] - A.USE[t][lv];
    if (!d.powered[i]) {
      check("power", false, "Power", d.supply ? "Not enough power to go round. Add more." : "Build a power source beside a road.");
    } else {
      check("power", d.spare >= extra, "Spare power", "The grid is full. Add another power source.");
    }
    check("demand", d.demand[t] > 0.02, demandLabel(t), demandFix(s, t));
    if (next === 1) return out;

    var cap = A.CAP[t][lv];
    var full = s.occ[i] >= Math.floor(cap * 0.8);
    if (t === T.HOME) {
      check("full", full, "Nearly full now", "Still moving in. Give it a little time.");
      check("mood", d.homeMood[i] >= A.MOOD_NEEDED[next], "Mood " + A.MOOD_NEEDED[next] + " (now " + d.homeMood[i] + ")", "See the mood list below for what to fix.");
      if (next >= 3) near("park", "Park within 3 tiles", "Build a park close by.");
      if (next >= 4) {
        near("clinic", "Clinic within 6 tiles", "Build a clinic close by.");
        near("school", "School within 7 tiles", "Build a school close by.");
      }
      if (next >= 5) {
        near("watch", "Watch house within 6 tiles", "Build a watch house close by.");
        near("theatre", "Theatre within 8 tiles", "Build a theatre close by.");
      }
    } else {
      check("full", full, "Nearly fully staffed", "Not enough workers in town. Add homes.");
      if (next >= 3) near("watch", "Watch house within 6 tiles", "Build a watch house close by.");
      if (t === T.SHOP) {
        if (next >= 4) near("square", "Fountain square within 4 tiles", "Build a fountain square close by.");
        if (next >= 5) near("theatre", "Theatre within 8 tiles", "Build a theatre close by.");
      } else {
        if (next >= 4) near("school", "School within 7 tiles", "Train staff: build a school close by.");
        if (next >= 5) near("tram", "Tram stop within 4 tiles", "Build a tram stop close by.");
      }
    }
    return out;

    function near(key, label, fix) {
      var type = Number(Object.keys(SERVICES).filter(function (k) { return SERVICES[k] === key; })[0]);
      check(key, d.reach[key][i] > 0, label, s.unlocked[type] ? fix : "Unlocks through goals.");
    }
  }

  function demandLabel(t) {
    return t === T.HOME ? "New settlers arriving" : t === T.SHOP ? "Customers for more shops" : "Orders for more workshops";
  }

  function demandFix(s, t) {
    var d = s.d;
    if (t === T.HOME) {
      if (d.welcome < 0.5) return "Word is out that people are unhappy. Lift the mood first.";
      return "There are not enough jobs. Mark out shops or workshops.";
    }
    return "The town has enough for now. Grow the population first.";
  }

  function status(s, i) {
    var t = s.type[i];
    var d = s.d;
    if (!isZone(t)) return isActive(s, d, i) ? "good" : "bad";
    if (!d.access[i] || !d.powered[i]) return "bad";
    if (t === T.HOME && s.lv[i] && d.homeMood[i] < 40) return "bad";
    if (s.lv[i] >= 5) return "top";
    return growthChecks(s, i).every(function (c) { return c.ok; }) ? "good" : "wait";
  }

  /* Town-wide problems, worst first, each with a place to look at. */
  function issues(s) {
    var d = s.d;
    var found = {};
    function note(k, weight, i, text, tip) {
      if (!found[k]) found[k] = { k: k, n: 0, weight: weight, at: i, text: text, tip: tip };
      found[k].n++;
    }
    d.buildings.forEach(function (i) {
      var t = s.type[i];
      var info = A.TYPES[t];
      if (!isZone(t) && !info.road) return;
      if (!d.access[i]) return note("road", 100, i, "not linked to the harbour", "Every building must touch a road that leads back to the harbour.");
      if ((isZone(t) || info.use) && !d.powered[i]) {
        return note("power", 90, i, "without power", d.supply ? "You need " + d.draw + " power and make " + d.supply + ". Add a power source." : "Build a breeze tower beside your road.");
      }
      if (t !== T.HOME || !s.lv[i]) return undefined;
      moodFactors(s, i).forEach(function (f) {
        if (f.v < 0 && f.fix && f.k !== "aid") note("m-" + f.k, -f.v, i, f.label.toLowerCase(), f.fix);
      });
      return undefined;
    });
    return Object.keys(found)
      .map(function (k) { return found[k]; })
      .sort(function (a, b) { return b.weight * Math.sqrt(b.n) - a.weight * Math.sqrt(a.n); });
  }

  /* ---------- Time ---------- */

  function tick(s) {
    var events = [];
    var d = s.d;
    s.hour++;
    if (s.aidHours > 0) s.aidHours--;
    if (s.festHours > 0) s.festHours--;

    var spare = d.spare;
    var room = {};
    [T.HOME, T.SHOP, T.WORK].forEach(function (t) { room[t] = d.demand[t] > 0.02; });
    var count = d.buildings.length;
    var start = count ? Math.floor(random(s) * count) : 0;
    for (var n = 0; n < count; n++) {
      var i = d.buildings[(start + n) % count];
      var t = s.type[i];
      if (!isZone(t)) continue;
      settle(s, i);
      if (s.lv[i] >= 5) continue;
      var ready = room[t] && growthChecks(s, i).every(function (c) { return c.ok; });
      var extra = A.USE[t][s.lv[i] + 1] - A.USE[t][s.lv[i]];
      if (!ready || extra > spare) {
        s.pr[i] = Math.max(0, s.pr[i] - 3);
        continue;
      }
      var pace = (16 + 16 * d.demand[t]) / (1 + s.lv[i] * 0.45);
      var pr = s.pr[i] + pace * (0.6 + random(s) * 0.8);
      if (pr < 100) {
        s.pr[i] = Math.floor(pr);
        continue;
      }
      s.pr[i] = 0;
      s.lv[i]++;
      spare -= extra;
      var gain = A.CAP[t][s.lv[i]] - A.CAP[t][s.lv[i] - 1];
      /* Re-check demand after each growth so one good hour cannot overshoot. */
      if (t === T.HOME) {
        d.popCap += gain;
        room[t] = d.jobs / A.WORKER_SHARE + 15 > d.popCap;
      } else if (t === T.SHOP) {
        d.shopJobs += gain;
        room[t] = d.pop * 0.27 + 3 > d.shopJobs;
      } else {
        d.workJobs += gain;
        room[t] = d.pop * 0.35 + 5 > d.workJobs;
      }
      events.push({ type: "grow", i: i, lv: s.lv[i] });
    }

    s.money = Math.max(A.DEBT_FLOOR, s.money + d.net / 24);
    if (s.hour % 24 === 0) {
      if (d.pop >= 20 && d.mood >= 65) s.streak++;
      else s.streak = 0;
      s.bestStreak = Math.max(s.bestStreak, s.streak);
      events.push({ type: "day", net: Math.round(d.net) });
    }
    s.undo = s.undo.filter(function (u) { return s.hour - u.hour < 12; });
    recompute(s);
    s.peak = Math.max(s.peak, s.d.pop);
    checkGoals(s, events);
    return events;
  }

  /* People move in and out gradually, so trouble always leaves time to react. */
  function settle(s, i) {
    var d = s.d;
    var t = s.type[i];
    var cap = A.CAP[t][s.lv[i]];
    if (!cap) return;
    var target = 0;
    if (d.access[i] && d.powered[i]) {
      target = t === T.HOME ? cap * clamp((d.homeMood[i] - 12) / 28, 0, 1) : cap * d.staffing;
    }
    target = Math.round(target);
    var step = Math.max(1, Math.ceil(cap * 0.14));
    if (s.occ[i] < target) s.occ[i] = Math.min(target, s.occ[i] + step);
    else if (s.occ[i] > target) s.occ[i] = Math.max(target, s.occ[i] - Math.max(1, Math.ceil(cap * 0.07)));
  }

  function currentGoal(s) {
    return s.goal < A.GOALS.length ? A.GOALS[s.goal] : A.endlessGoal(s.goal - A.GOALS.length);
  }

  function checkGoals(s, events) {
    var guard = 0;
    while (guard++ < 20) {
      var goal = currentGoal(s);
      if (goal.value(s) < goal.need) return;
      s.goal++;
      s.money += goal.coins;
      (goal.unlock || []).forEach(function (t) { s.unlocked[t] = true; });
      if (goal.win) s.won = true;
      events.push({ type: "goal", goal: goal });
      recompute(s);
    }
  }

  function unlockGoal(t) {
    for (var g = 0; g < A.GOALS.length; g++) {
      if ((A.GOALS[g].unlock || []).indexOf(t) >= 0) return g;
    }
    return -1;
  }

  /* ---------- Editing ---------- */

  function costAt(s, t, i) {
    if (t === T.ROAD && !s.land[i]) return A.BRIDGE_COST;
    return A.TYPES[t].cost;
  }

  function canPlace(s, t, x, y) {
    var info = A.TYPES[t];
    var i = y * N + x;
    if (!s.unlocked[t]) return no("Not unlocked yet");
    if (x < 1 || y < 1 || x + info.size > N - 1 || y + info.size > N - 1) return no("Too far out at sea");
    if (info.unique && s.d.counts[t]) return no("There can be only one");
    var cells = footprint(i, info.size);
    for (var c = 0; c < cells.length; c++) {
      var j = cells[c];
      if (!s.land[j] && t !== T.ROAD) return no("Needs dry land");
      if (s.type[j] === T.GROVE && t !== T.GROVE) continue;
      if (s.type[j] === t && info.drag) return no("Already here", true);
      if (s.type[j]) return no("Something is in the way");
    }
    var cost = costAt(s, t, i);
    if (s.money < cost) return { ok: false, why: "Costs " + cost + ", you have " + Math.floor(s.money), cost: cost, poor: true };
    return { ok: true, why: "", cost: cost };
    function no(why, same) {
      return { ok: false, why: why, cost: 0, same: !!same };
    }
  }

  function snapshot(s, i) {
    return { i: i, type: s.type[i], lv: s.lv[i], occ: s.occ[i], pr: s.pr[i] };
  }

  function clearBuilding(s, i) {
    footprint(i, A.TYPES[s.type[i]].size).forEach(function (j) {
      s.type[j] = 0;
      s.ref[j] = -1;
      s.lv[j] = s.occ[j] = s.pr[j] = 0;
    });
  }

  function putBuilding(s, t, i) {
    footprint(i, A.TYPES[t].size).forEach(function (j) {
      s.type[j] = t;
      s.ref[j] = i;
      s.lv[j] = s.occ[j] = s.pr[j] = 0;
    });
  }

  /* Places one tool on many cells as a single undo step. */
  function build(s, t, cells) {
    var made = [];
    var removed = [];
    var spent = 0;
    var why = "";
    var poor = false;
    cells.forEach(function (i) {
      var test = canPlace(s, t, i % N, Math.floor(i / N));
      if (!test.ok) {
        if (!test.same) why = why || test.why;
        poor = poor || !!test.poor;
        return;
      }
      footprint(i, A.TYPES[t].size).forEach(function (j) {
        if (s.type[j] === T.GROVE) {
          removed.push(snapshot(s, j));
          clearBuilding(s, j);
        }
      });
      putBuilding(s, t, i);
      s.money -= test.cost;
      spent += test.cost;
      made.push(i);
    });
    if (made.length) pushUndo(s, { made: made, removed: removed, delta: -spent });
    recompute(s);
    var events = [];
    checkGoals(s, events);
    return { made: made, spent: spent, why: why, poor: poor, events: events };
  }

  function refundOf(s, i) {
    var t = s.type[i];
    if (t === T.GROVE) return 0;
    return Math.floor(costAt(s, t, i) * 0.5);
  }

  function demolish(s, cells) {
    var removed = [];
    var refund = 0;
    cells.forEach(function (c) {
      var i = s.ref[c];
      if (i < 0 || s.type[i] === T.HARBOUR) return;
      refund += refundOf(s, i);
      removed.push(snapshot(s, i));
      clearBuilding(s, i);
    });
    if (removed.length) {
      s.money += refund;
      pushUndo(s, { made: [], removed: removed, delta: refund });
      recompute(s);
    }
    return { removed: removed, refund: refund };
  }

  function pushUndo(s, entry) {
    entry.hour = s.hour;
    s.undo.push(entry);
    if (s.undo.length > 20) s.undo.shift();
  }

  function undo(s) {
    var entry = s.undo[s.undo.length - 1];
    if (!entry) return { ok: false, why: "Nothing recent to undo" };
    if (entry.delta > 0 && s.money < entry.delta) return { ok: false, why: "You need " + entry.delta + " coins to take that back" };
    s.undo.pop();
    entry.made.forEach(function (i) {
      if (s.ref[i] === i) clearBuilding(s, i);
    });
    entry.removed.forEach(function (r) {
      putBuilding(s, r.type, r.i);
      s.lv[r.i] = r.lv;
      s.occ[r.i] = r.occ;
      s.pr[r.i] = r.pr;
    });
    s.money -= entry.delta;
    recompute(s);
    return { ok: true, entry: entry };
  }

  /* ---------- Money troubles ---------- */

  /* True whenever the town could otherwise be stuck, so there is always a way out. */
  function canAskAid(s) {
    if (s.money < 0 || (s.money < 150 && s.d.net <= 2)) return true;
    /* A first town that spent everything too soon need not wait for days. */
    return s.money < 60 && s.d.pop < 12 && s.aids < 2;
  }

  function takeAid(s, bonus) {
    if (!canAskAid(s)) return false;
    s.money = A.AID_TARGET + (bonus || 0);
    s.aidHours = 72;
    s.aids++;
    recompute(s);
    return true;
  }

  function festivalPrize(s) {
    return Math.round(clamp(150 + s.d.pop * 1.2, 150, 1200) / 10) * 10;
  }

  function takeFestival(s) {
    var prize = festivalPrize(s);
    s.money += prize;
    s.festHours = 48;
    recompute(s);
    return prize;
  }

  function setTax(s, tax) {
    s.tax = clamp(Math.round(tax), 4, 18);
    recompute(s);
  }

  A.sim = {
    create: create,
    recompute: recompute,
    tick: tick,
    build: build,
    canPlace: canPlace,
    costAt: costAt,
    demolish: demolish,
    refundOf: refundOf,
    undo: undo,
    setTax: setTax,
    canAskAid: canAskAid,
    takeAid: takeAid,
    festivalPrize: festivalPrize,
    takeFestival: takeFestival,
    moodFactors: moodFactors,
    growthChecks: growthChecks,
    status: status,
    issues: issues,
    currentGoal: currentGoal,
    unlockGoal: unlockGoal,
    isActive: isActive,
    isRoad: isRoad,
    isZone: isZone,
    footprint: footprint,
    touchingRoads: touchingRoads,
    putBuilding: putBuilding,
    powerUse: powerUse,
    hash: hash,
    noise: noise,
    clamp: clamp,
    SERVICES: SERVICES
  };
})(typeof window !== "undefined" ? window : globalThis);
