/* Save codes and storage. A town packs into a short text code the player can keep. */
(function (root) {
  "use strict";

  var A = root.Apricotta;
  var T = A.T;
  var N = A.N;
  var CELLS = N * N;
  var PREFIX = "APRI1";
  var KEY_TOWN = "apricotta.town";
  var KEY_META = "apricotta.meta";

  function checksum(bytes) {
    var h = 2166136261;
    for (var i = 0; i < bytes.length; i++) {
      h ^= bytes[i];
      h = Math.imul(h, 16777619);
    }
    return (h >>> 0).toString(36);
  }

  function toText(bytes) {
    var raw = "";
    for (var i = 0; i < bytes.length; i++) raw += String.fromCharCode(bytes[i]);
    return root.btoa(raw).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  }

  function fromText(text) {
    var raw = root.atob(text.replace(/-/g, "+").replace(/_/g, "/"));
    var bytes = new Uint8Array(raw.length);
    for (var i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
    return bytes;
  }

  /* Header JSON, then per building: skip, type+level, occupants, progress. */
  function encode(s) {
    var unlocked = 0;
    for (var t = 1; t < T.HARBOUR; t++) if (s.unlocked[t]) unlocked |= 1 << t;
    var head = JSON.stringify([
      s.seed, s.island, Math.round(s.money * 100) / 100, s.tax, s.hour, s.goal, unlocked,
      s.aidHours, s.aids, s.festHours, s.streak, s.bestStreak, s.peak, s.won ? 1 : 0, s.rng
    ]);
    var out = [head.length & 255, head.length >> 8];
    for (var h = 0; h < head.length; h++) out.push(head.charCodeAt(h));
    var last = -1;
    for (var i = 0; i < CELLS; i++) {
      var type = s.type[i];
      if (!type || s.ref[i] !== i || type === T.HARBOUR) continue;
      var skip = i - last - 1;
      while (skip >= 255) {
        out.push(255);
        skip -= 255;
      }
      last = i;
      out.push(skip, type | (s.lv[i] << 5));
      if (A.sim.isZone(type)) out.push(s.occ[i], s.pr[i]);
    }
    return PREFIX + "." + toText(out) + "." + checksum(out);
  }

  /* Builds a whole new town or throws. The running town is never touched. */
  function decode(text) {
    var parts = String(text).replace(/\s+/g, "").split(".");
    if (parts.length !== 3 || parts[0] !== PREFIX) throw new Error("That is not an Apricotta code.");
    var bytes;
    try {
      bytes = fromText(parts[1]);
    } catch (error) {
      throw new Error("The code has characters that do not belong.");
    }
    if (checksum(bytes) !== parts[2]) throw new Error("Part of the code is missing or changed.");
    var size = bytes[0] | (bytes[1] << 8);
    var head;
    try {
      head = JSON.parse(String.fromCharCode.apply(null, bytes.subarray(2, 2 + size)));
    } catch (error) {
      throw new Error("The code could not be read.");
    }
    if (!Array.isArray(head) || head.length < 15 || !head.every(Number.isFinite)) throw new Error("The code could not be read.");

    var s = A.sim.create(head[0], head[1]);
    for (var c = 0; c < CELLS; c++) {
      if (s.type[c] === T.HARBOUR) continue;
      s.type[c] = 0;
      s.ref[c] = -1;
    }
    var clamp = A.sim.clamp;
    s.money = clamp(head[2], A.DEBT_FLOOR, 9999999);
    s.tax = clamp(Math.round(head[3]), 4, 18);
    s.hour = clamp(Math.floor(head[4]), 0, 1e8);
    s.goal = clamp(Math.floor(head[5]), 0, 1000);
    for (var t = 1; t < T.HARBOUR; t++) if ((head[6] >> t) & 1) s.unlocked[t] = true;
    s.aidHours = clamp(Math.floor(head[7]), 0, 72);
    s.aids = clamp(Math.floor(head[8]), 0, 1e6);
    s.festHours = clamp(Math.floor(head[9]), 0, 48);
    s.streak = clamp(Math.floor(head[10]), 0, 1e6);
    s.bestStreak = clamp(Math.floor(head[11]), 0, 1e6);
    s.peak = clamp(Math.floor(head[12]), 0, 1e6);
    s.won = !!head[13];
    s.rng = head[14] | 0;

    var at = 2 + size;
    var cell = -1;
    while (at < bytes.length) {
      var skip = 0;
      while (bytes[at] === 255) {
        skip += 255;
        at++;
      }
      skip += bytes[at++];
      cell += skip + 1;
      var type = bytes[at] & 31;
      var level = bytes[at] >> 5;
      at++;
      var info = A.TYPES[type];
      if (!info || type === T.HARBOUR || cell >= CELLS || !fits(s, type, cell, info.size)) throw new Error("The code describes a town that cannot exist.");
      A.sim.putBuilding(s, type, cell);
      if (A.sim.isZone(type)) {
        s.lv[cell] = Math.min(5, level);
        s.occ[cell] = Math.min(A.CAP[type][s.lv[cell]], bytes[at] || 0);
        s.pr[cell] = Math.min(99, bytes[at + 1] || 0);
        at += 2;
      }
    }
    A.sim.recompute(s);
    return s;
  }

  function fits(s, type, cell, size) {
    var x = cell % N;
    var y = Math.floor(cell / N);
    if (x < 1 || y < 1 || x + size > N - 1 || y + size > N - 1) return false;
    return A.sim.footprint(cell, size).every(function (j) {
      return !s.type[j] && (s.land[j] || type === T.ROAD);
    });
  }

  function read(key) {
    try {
      return root.localStorage.getItem(key);
    } catch (error) {
      return null;
    }
  }

  function write(key, value) {
    try {
      root.localStorage.setItem(key, value);
      return true;
    } catch (error) {
      return false;
    }
  }

  function loadTown() {
    var text = read(KEY_TOWN);
    if (!text) return null;
    try {
      return decode(text);
    } catch (error) {
      return null;
    }
  }

  function loadMeta() {
    var meta = { best: 0, streak: 0, wins: 0, muted: false, music: true };
    try {
      var stored = JSON.parse(read(KEY_META) || "{}");
      Object.keys(meta).forEach(function (key) {
        if (typeof stored[key] === typeof meta[key]) meta[key] = stored[key];
      });
    } catch (error) {
      return meta;
    }
    return meta;
  }

  A.save = {
    encode: encode,
    decode: decode,
    loadTown: loadTown,
    storeTown: function (s) { return write(KEY_TOWN, encode(s)); },
    loadMeta: loadMeta,
    storeMeta: function (meta) { return write(KEY_META, JSON.stringify(meta)); },
    isPersistent: function () { return root.playdeskStoragePersistent !== false; }
  };
})(typeof window !== "undefined" ? window : globalThis);
