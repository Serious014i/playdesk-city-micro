/*
 * All artwork, drawn in code. Buildings are painted once per zoom step into
 * small canvases, in a day and a night version that the renderer cross-fades.
 *
 * Local space: u runs down-right, v runs down-left, z is up. One tile is 1 x 1.
 */
(function (root) {
  "use strict";

  var A = root.Apricotta;
  var T = A.T;
  var TW = 64;
  var TH = 32;

  function px(u, v) {
    return (u - v) * 32;
  }

  function py(u, v, z) {
    return (u + v) * 16 - (z || 0);
  }

  function parse(hex) {
    var n = parseInt(hex.slice(1), 16);
    return [n >> 16, (n >> 8) & 255, n & 255];
  }

  function Brush(ctx, night, seed) {
    this.c = ctx;
    this.night = night;
    this.seed = seed || 1;
  }

  Brush.prototype.rand = function () {
    this.seed = (this.seed * 16807 + 11) % 2147483647;
    return this.seed / 2147483647;
  };

  /* Shade by f, then push toward moonlit blue for the night version. */
  Brush.prototype.tone = function (hex, f, alpha) {
    var c = parse(hex);
    f = f === undefined ? 1 : f;
    var r = c[0] * f;
    var g = c[1] * f;
    var b = c[2] * f;
    if (this.night) {
      r = r * 0.34 + 16;
      g = g * 0.38 + 22;
      b = b * 0.56 + 46;
    }
    return "rgba(" + Math.min(255, r | 0) + "," + Math.min(255, g | 0) + "," + Math.min(255, b | 0) + "," + (alpha === undefined ? 1 : alpha) + ")";
  };

  Brush.prototype.poly = function (points, fill) {
    var c = this.c;
    c.beginPath();
    for (var i = 0; i < points.length; i++) {
      var p = points[i];
      var x = px(p[0], p[1]);
      var y = py(p[0], p[1], p[2]);
      if (i) c.lineTo(x, y);
      else c.moveTo(x, y);
    }
    c.closePath();
    c.fillStyle = fill;
    c.fill();
    /* A hairline in the same colour hides seams between neighbouring faces. */
    c.strokeStyle = fill;
    c.lineWidth = 0.35;
    c.stroke();
  };

  Brush.prototype.flat = function (u0, v0, u1, v1, z, color, f, alpha) {
    this.poly([[u0, v0, z], [u1, v0, z], [u1, v1, z], [u0, v1, z]], this.tone(color, f, alpha));
  };

  Brush.prototype.box = function (u0, v0, u1, v1, z0, z1, color, top) {
    this.poly([[u0, v1, z0], [u1, v1, z0], [u1, v1, z1], [u0, v1, z1]], this.tone(color, 0.93));
    this.poly([[u1, v0, z0], [u1, v1, z0], [u1, v1, z1], [u1, v0, z1]], this.tone(color, 0.74));
    this.flat(u0, v0, u1, v1, z1, top || color, top ? 1 : 1.06);
  };

  Brush.prototype.faceL = function (u0, u1, v, z0, z1, fill) {
    this.poly([[u0, v, z0], [u1, v, z0], [u1, v, z1], [u0, v, z1]], fill);
  };

  Brush.prototype.faceR = function (u, v0, v1, z0, z1, fill) {
    this.poly([[u, v0, z0], [u, v1, z0], [u, v1, z1], [u, v0, z1]], fill);
  };

  Brush.prototype.shadow = function (u0, v0, u1, v1, len) {
    var a = this.night ? 0.2 : 0.17;
    this.poly([[u0, v0, 0], [u1, v0, 0], [u1 + len, v0 - len * 0.25, 0], [u1 + len, v1 - len * 0.25, 0], [u1, v1, 0], [u0, v1, 0]], "rgba(38,30,66," + a + ")");
  };

  Brush.prototype.glass = function (lit) {
    if (!this.night) return "#8fc6cf";
    return this.rand() < (lit === undefined ? 0.62 : lit) ? (this.rand() < 0.7 ? "#ffd684" : "#ffb765") : "#27345c";
  };

  /* Rows of windows on both visible faces. */
  Brush.prototype.windows = function (u0, v0, u1, v1, z0, floors, rise, n, opts) {
    opts = opts || {};
    var h = opts.h || rise * 0.5;
    var w = opts.w || 0.55;
    for (var f = 0; f < floors; f++) {
      var z = z0 + f * rise + rise * 0.28;
      for (var k = 0; k < n; k++) {
        var a = (k + 0.5 - w / 2) / n;
        var b = (k + 0.5 + w / 2) / n;
        this.faceL(u0 + (u1 - u0) * a, u0 + (u1 - u0) * b, v1, z, z + h, this.glass(opts.lit));
        var right = this.glass(opts.lit);
        this.faceR(u1, v0 + (v1 - v0) * a, v0 + (v1 - v0) * b, z, z + h, this.night ? right : "#74a9b6");
      }
    }
  };

  /* Pitched roof with the ridge along u. */
  Brush.prototype.gable = function (u0, v0, u1, v1, z, h, color, over) {
    var o = over === undefined ? 0.05 : over;
    var m = (v0 + v1) / 2;
    this.poly([[u0 - o, v0 - o, z], [u1 + o, v0 - o, z], [u1 + o, m, z + h], [u0 - o, m, z + h]], this.tone(color, 0.8));
    this.poly([[u1, v0, z], [u1, v1, z], [u1, m, z + h - 1]], this.tone("#f4dfc2", 0.74));
    this.poly([[u0 - o, v1 + o, z - 1], [u1 + o, v1 + o, z - 1], [u1 + o, m, z + h], [u0 - o, m, z + h]], this.tone(color, 1.04));
    this.poly([[u1 + o, v1 + o, z - 1], [u1 + o, m, z + h], [u1 + o, m, z + h - 2.6], [u1 + o - 0.02, v1 + o, z - 3]], this.tone(color, 0.7));
    var c = this.c;
    c.strokeStyle = this.tone(color, 0.9);
    c.lineWidth = 0.7;
    for (var k = 1; k < 4; k++) {
      var t = k / 4;
      var v = v1 + o + (m - v1 - o) * t;
      var zz = z - 1 + (h + 1) * t;
      c.beginPath();
      c.moveTo(px(u0 - o, v), py(u0 - o, v, zz));
      c.lineTo(px(u1 + o, v), py(u1 + o, v, zz));
      c.stroke();
    }
  };

  Brush.prototype.hip = function (u0, v0, u1, v1, z, h, color, over) {
    var o = over === undefined ? 0.05 : over;
    var cu = (u0 + u1) / 2;
    var cv = (v0 + v1) / 2;
    u0 -= o;
    v0 -= o;
    u1 += o;
    v1 += o;
    this.poly([[u0, v0, z], [u1, v0, z], [cu, cv, z + h]], this.tone(color, 0.82));
    this.poly([[u0, v0, z], [u0, v1, z], [cu, cv, z + h]], this.tone(color, 1.08));
    this.poly([[u0, v1, z], [u1, v1, z], [cu, cv, z + h]], this.tone(color, 1.02));
    this.poly([[u1, v0, z], [u1, v1, z], [cu, cv, z + h]], this.tone(color, 0.8));
  };

  Brush.prototype.oval = function (u, v, z, rx, ry, fill) {
    var c = this.c;
    c.beginPath();
    c.ellipse(px(u, v), py(u, v, z), rx, ry, 0, 0, Math.PI * 2);
    c.fillStyle = fill;
    c.fill();
  };

  Brush.prototype.cylinder = function (u, v, r, z0, z1, color, top) {
    var c = this.c;
    var x = px(u, v);
    var y0 = py(u, v, z0);
    var y1 = py(u, v, z1);
    var g = c.createLinearGradient(x - r, 0, x + r, 0);
    g.addColorStop(0, this.tone(color, 0.98));
    g.addColorStop(0.35, this.tone(color, 1.08));
    g.addColorStop(1, this.tone(color, 0.68));
    c.beginPath();
    c.ellipse(x, y0, r, r / 2, 0, 0, Math.PI);
    c.lineTo(x - r, y1);
    c.ellipse(x, y1, r, r / 2, 0, Math.PI, 0, true);
    c.closePath();
    c.fillStyle = g;
    c.fill();
    this.oval(u, v, z1, r, r / 2, this.tone(top || color, 1.1));
  };

  Brush.prototype.dome = function (u, v, z, r, h, color) {
    var c = this.c;
    var x = px(u, v);
    var y = py(u, v, z);
    var g = c.createRadialGradient(x - r * 0.4, y - h * 0.7, r * 0.1, x, y - h * 0.3, r * 1.25);
    g.addColorStop(0, this.tone(color, 1.22));
    g.addColorStop(0.5, this.tone(color, 1));
    g.addColorStop(1, this.tone(color, 0.62));
    c.beginPath();
    c.ellipse(x, y, r, h, 0, Math.PI, 0);
    c.ellipse(x, y, r, r / 2, 0, 0, Math.PI);
    c.closePath();
    c.fillStyle = g;
    c.fill();
  };

  Brush.prototype.glow = function (u, v, z, r, color, alpha) {
    if (!this.night) return;
    var c = this.c;
    var x = px(u, v);
    var y = py(u, v, z);
    var rgb = parse(color).join(",");
    var g = c.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, "rgba(" + rgb + "," + (alpha || 0.5) + ")");
    g.addColorStop(1, "rgba(" + rgb + ",0)");
    c.fillStyle = g;
    c.beginPath();
    c.arc(x, y, r, 0, Math.PI * 2);
    c.fill();
  };

  Brush.prototype.tree = function (u, v, s, color, fruit) {
    var c = this.c;
    var x = px(u, v);
    var y = py(u, v);
    c.fillStyle = "rgba(38,30,66,0.16)";
    c.beginPath();
    c.ellipse(x + 3 * s, y + 0.5, 7 * s, 3.2 * s, 0, 0, Math.PI * 2);
    c.fill();
    c.fillStyle = this.tone("#8a5a3c");
    c.fillRect(x - 1 * s, y - 6 * s, 2 * s, 6.5 * s);
    var blobs = [[0, -10, 6.4], [-3.4, -8.4, 4.6], [3.4, -8, 4.8], [0.4, -14.2, 4.8]];
    var self = this;
    [[1.1, 1, 0.76], [0, 0, 0.98], [-1.2, -1.4, 1.16]].forEach(function (pass, n) {
      c.fillStyle = self.tone(color, pass[2]);
      blobs.forEach(function (b) {
        c.beginPath();
        c.arc(x + (b[0] + pass[0]) * s, y + (b[1] + pass[1]) * s, b[2] * s * (n === 2 ? 0.62 : 1), 0, Math.PI * 2);
        c.fill();
      });
    });
    if (fruit) {
      c.fillStyle = this.night ? "#ffc56b" : "#ff9a3d";
      [[-4, -8], [2, -6], [4.4, -10], [-1, -12], [1.6, -16]].forEach(function (p) {
        c.beginPath();
        c.arc(x + p[0] * s, y + p[1] * s, 1.15 * s, 0, Math.PI * 2);
        c.fill();
      });
    }
  };

  Brush.prototype.bush = function (u, v, s, color) {
    this.oval(u, v, 2 * s, 3.6 * s, 2.8 * s, this.tone(color, 0.8));
    this.oval(u, v, 3 * s, 2.8 * s, 2.2 * s, this.tone(color, 1.08));
  };

  Brush.prototype.lamp = function (u, v) {
    var c = this.c;
    var x = px(u, v);
    var y = py(u, v);
    c.fillStyle = this.tone("#4b3b57");
    c.fillRect(x - 0.5, y - 9, 1, 9);
    c.fillStyle = this.night ? "#ffe6a3" : "#fff3d6";
    c.beginPath();
    c.arc(x, y - 9.6, 1.7, 0, Math.PI * 2);
    c.fill();
    this.glow(u, v, 9.6, 13, "#ffcf7a", 0.5);
    if (this.night) this.oval(u, v, 0, 11, 5.5, "rgba(255,205,120,0.16)");
  };

  /* Striped cloth over a shop front on both faces. */
  Brush.prototype.awning = function (u0, v0, u1, v1, z, reach, color) {
    var n = 6;
    for (var k = 0; k < n; k++) {
      var a = u0 + ((u1 - u0) * k) / n;
      var b = u0 + ((u1 - u0) * (k + 1)) / n;
      var tint = k % 2 ? "#fff6e8" : color;
      this.poly([[a, v1, z], [b, v1, z], [b, v1 + reach, z - 4], [a, v1 + reach, z - 4]], this.tone(tint, 1));
      var c = v0 + ((v1 - v0) * k) / n;
      var d = v0 + ((v1 - v0) * (k + 1)) / n;
      this.poly([[u1, c, z], [u1, d, z], [u1 + reach, d, z - 4], [u1 + reach, c, z - 4]], this.tone(tint, 0.82));
    }
  };

  Brush.prototype.flowers = function (list) {
    var c = this.c;
    var colors = ["#ff7f6b", "#ffd25e", "#ffffff", "#d98be0"];
    for (var i = 0; i < list.length; i++) {
      c.fillStyle = this.tone(colors[i % 4]);
      c.beginPath();
      c.arc(px(list[i][0], list[i][1]), py(list[i][0], list[i][1], 1), 1, 0, Math.PI * 2);
      c.fill();
    }
  };

  /* ---------- Buildings ---------- */

  var WALLS = ["#fdeccf", "#f9d8c2", "#e6efdc", "#f3e2f0"];
  var ROOFS = ["#f28a48", "#dd5f50", "#9a628f", "#e8a23c"];
  var LEAF = ["#5fae62", "#7cbb55", "#4d9f73"];
  var AWNING = ["#1f9a94", "#e4574f", "#3c7fc4", "#e58f2a"];
  var BRICK = ["#c9775a", "#a9806a", "#b8876e"];

  function lawn(b, color) {
    b.flat(0.04, 0.04, 0.96, 0.96, 0, color || "#a5cf74");
  }

  var HOMES = [
    null,
    function (b, v) {
      lawn(b);
      b.flat(0.62, 0.56, 0.72, 0.96, 0, "#ead9b4");
      b.shadow(0.2, 0.2, 0.76, 0.66, 0.2);
      b.box(0.2, 0.2, 0.76, 0.66, 0, 11, WALLS[v]);
      b.faceL(0.6, 0.7, 0.66, 0, 7, b.tone("#8a5a3c"));
      b.faceL(0.28, 0.44, 0.66, 4, 8.5, b.glass(0.9));
      b.faceR(0.76, 0.34, 0.52, 4, 8.5, b.glass(0.8));
      b.gable(0.2, 0.2, 0.76, 0.66, 11, 11, ROOFS[v]);
      b.box(0.3, 0.3, 0.38, 0.37, 16, 25, "#c9775a");
      b.bush(0.2, 0.82, 1, LEAF[v % 3]);
      b.bush(0.36, 0.86, 0.8, LEAF[(v + 1) % 3]);
      b.flowers([[0.5, 0.84], [0.46, 0.9], [0.82, 0.84], [0.88, 0.74]]);
    },
    function (b, v) {
      lawn(b);
      b.flat(0.44, 0.7, 0.54, 0.96, 0, "#ead9b4");
      b.shadow(0.16, 0.18, 0.8, 0.74, 0.3);
      b.box(0.16, 0.18, 0.8, 0.74, 0, 20, WALLS[(v + 1) % 4]);
      b.windows(0.16, 0.18, 0.8, 0.74, 10, 1, 10, 3, { h: 5 });
      b.faceL(0.44, 0.54, 0.74, 0, 8, b.tone("#37616b"));
      b.faceL(0.22, 0.36, 0.74, 3, 8, b.glass(0.8));
      b.faceL(0.62, 0.75, 0.74, 3, 8, b.glass(0.8));
      b.faceR(0.8, 0.3, 0.6, 3, 8, b.glass(0.7));
      b.gable(0.16, 0.18, 0.8, 0.74, 20, 13, ROOFS[v]);
      b.box(0.52, 0.56, 0.66, 0.7, 23, 29, WALLS[(v + 1) % 4]);
      b.faceL(0.55, 0.63, 0.7, 24, 28, b.glass(0.9));
      b.hip(0.52, 0.56, 0.66, 0.7, 29, 4, ROOFS[v], 0.03);
      b.box(0.24, 0.3, 0.32, 0.38, 26, 36, "#c9775a");
      b.tree(0.9, 0.86, 0.62, LEAF[v % 3]);
      b.bush(0.14, 0.88, 0.9, LEAF[(v + 2) % 3]);
    },
    function (b, v) {
      b.flat(0.03, 0.03, 0.97, 0.97, 0, "#d9cfae");
      b.flat(0.06, 0.8, 0.94, 0.95, 0, "#97c669");
      b.shadow(0.12, 0.12, 0.86, 0.78, 0.42);
      for (var k = 0; k < 2; k++) {
        var u0 = 0.12 + k * 0.37;
        var u1 = u0 + 0.37;
        var z = 34 + (k ? 0 : 4);
        var wall = WALLS[(v + k * 2) % 4];
        b.box(u0, 0.12, u1, 0.78, 0, z, wall);
        b.windows(u0, 0.12, u1, 0.78, 10, 2, 11, 2, { h: 6 });
        b.faceL(u0 + 0.05, u0 + 0.15, 0.78, 0, 8, b.tone(k ? "#a4523f" : "#2f6d74"));
        b.faceL(u0 + 0.2, u0 + 0.33, 0.78, 3, 8, b.glass(0.8));
        b.gable(u0, 0.12, u1, 0.78, z, 10, ROOFS[(v + k) % 4], 0.03);
        b.poly([[u0 + 0.03, 0.78, 19], [u1 - 0.03, 0.78, 19], [u1 - 0.03, 0.86, 19], [u0 + 0.03, 0.86, 19]], b.tone("#fff6e8"));
        b.faceL(u0 + 0.03, u1 - 0.03, 0.86, 19, 22, b.tone(LEAF[k], 0.96));
      }
      b.bush(0.2, 0.9, 0.9, LEAF[0]);
      b.bush(0.56, 0.9, 0.9, LEAF[1]);
      b.tree(0.92, 0.92, 0.6, LEAF[2]);
    },
    function (b, v) {
      b.flat(0.03, 0.03, 0.97, 0.97, 0, "#d9cfae");
      b.shadow(0.1, 0.1, 0.9, 0.86, 0.55);
      var wall = WALLS[v];
      b.box(0.1, 0.1, 0.9, 0.86, 0, 40, wall);
      b.windows(0.1, 0.1, 0.9, 0.86, 9, 3, 10, 4, { h: 5.6 });
      b.faceL(0.1, 0.9, 0.86, 0, 8, b.tone("#c98464", 0.96));
      b.faceR(0.9, 0.1, 0.86, 0, 8, b.tone("#c98464", 0.76));
      b.faceL(0.44, 0.56, 0.86, 0, 7.5, b.night ? "#ffd684" : "#3d6b72");
      b.faceL(0.18, 0.36, 0.86, 1.5, 6.5, b.glass(0.8));
      b.faceL(0.64, 0.82, 0.86, 1.5, 6.5, b.glass(0.8));
      b.flat(0.1, 0.1, 0.9, 0.86, 40, "#a9cf78");
      b.box(0.16, 0.14, 0.7, 0.62, 40, 60, WALLS[(v + 1) % 4]);
      b.windows(0.16, 0.14, 0.7, 0.62, 40, 2, 10, 3, { h: 5.6 });
      b.gable(0.16, 0.14, 0.7, 0.62, 60, 12, ROOFS[v], 0.04);
      b.c.save();
      b.c.translate(0, -40);
      b.bush(0.8, 0.3, 0.9, LEAF[0]);
      b.bush(0.8, 0.6, 1, LEAF[1]);
      b.bush(0.3, 0.76, 0.9, LEAF[2]);
      b.bush(0.55, 0.76, 0.9, LEAF[0]);
      b.c.restore();
    },
    function (b, v) {
      b.flat(0.03, 0.03, 0.97, 0.97, 0, "#d9cfae");
      b.shadow(0.1, 0.1, 0.9, 0.88, 0.7);
      var wall = WALLS[v];
      b.box(0.1, 0.1, 0.9, 0.88, 0, 30, wall);
      b.windows(0.1, 0.1, 0.9, 0.88, 9, 2, 10, 4, { h: 5.8 });
      b.faceL(0.1, 0.9, 0.88, 0, 8, b.night ? "#e9a95c" : "#5ea3a5");
      b.faceR(0.9, 0.1, 0.88, 0, 8, b.night ? "#b97e4b" : "#4a8a90");
      b.faceL(0.42, 0.58, 0.88, 0, 7.5, b.tone("#fff6e8"));
      b.flat(0.1, 0.1, 0.9, 0.88, 30, "#9cc870");
      b.box(0.14, 0.14, 0.8, 0.78, 30, 62, WALLS[(v + 1) % 4]);
      b.windows(0.14, 0.14, 0.8, 0.78, 31, 3, 10, 3, { h: 5.8 });
      for (var f = 0; f < 3; f++) {
        b.faceL(0.14, 0.8, 0.79, 30 + f * 10, 32 + f * 10, b.tone(ROOFS[v], 1));
        b.faceR(0.81, 0.14, 0.78, 30 + f * 10, 32 + f * 10, b.tone(ROOFS[v], 0.76));
      }
      b.flat(0.14, 0.14, 0.8, 0.78, 62, "#9cc870");
      b.box(0.2, 0.2, 0.66, 0.64, 62, 82, wall);
      b.windows(0.2, 0.2, 0.66, 0.64, 62, 2, 9.5, 2, { h: 5.6 });
      b.hip(0.2, 0.2, 0.66, 0.64, 82, 17, ROOFS[v], 0.05);
      b.glow(0.43, 0.42, 99, 10, "#ffcf7a", 0.7);
      b.oval(0.43, 0.42, 99, 1.6, 1.6, b.night ? "#fff0bd" : "#ffe08a");
      b.c.save();
      b.c.translate(0, -62);
      b.bush(0.73, 0.4, 0.8, LEAF[1]);
      b.bush(0.4, 0.71, 0.8, LEAF[0]);
      b.c.translate(0, 32);
      b.bush(0.86, 0.5, 0.8, LEAF[2]);
      b.bush(0.3, 0.83, 0.8, LEAF[1]);
      b.bush(0.6, 0.83, 0.8, LEAF[0]);
      b.c.restore();
    }
  ];

  var SHOPS = [
    null,
    function (b, v) {
      b.flat(0.04, 0.04, 0.96, 0.96, 0, "#ecdcb8");
      b.shadow(0.24, 0.24, 0.72, 0.66, 0.16);
      b.box(0.24, 0.24, 0.72, 0.66, 0, 6, "#d79a63", "#f3cf9a");
      ["#ff7a59", "#7cbb55", "#ffd25e", "#c86bb0"].forEach(function (color, k) {
        b.bush(0.34 + k * 0.1, 0.56, 0.62, color);
      });
      b.c.save();
      b.c.translate(0, -5);
      b.c.restore();
      [[0.24, 0.66], [0.72, 0.66], [0.72, 0.24]].forEach(function (p) {
        b.box(p[0] - 0.015, p[1] - 0.015, p[0] + 0.015, p[1] + 0.015, 0, 17, "#8a5a3c");
      });
      var n = 6;
      for (var k = 0; k < n; k++) {
        var a = 0.18 + (0.6 * k) / n;
        var c = a + 0.6 / n;
        var tint = k % 2 ? "#fff6e8" : AWNING[v];
        b.poly([[a, 0.45, 24], [c, 0.45, 24], [c, 0.74, 15], [a, 0.74, 15]], b.tone(tint, 1.03));
      }
      b.poly([[0.78, 0.16, 15], [0.78, 0.74, 15], [0.78, 0.45, 24]], b.tone(AWNING[v], 0.72));
      b.box(0.76, 0.76, 0.88, 0.88, 0, 5, "#b9814f");
      b.bush(0.82, 0.8, 0.5, "#ff9a3d");
      b.lamp(0.14, 0.88);
    },
    function (b, v) {
      b.flat(0.04, 0.04, 0.96, 0.96, 0, "#ecdcb8");
      b.shadow(0.14, 0.16, 0.8, 0.76, 0.3);
      b.box(0.14, 0.16, 0.8, 0.76, 0, 23, WALLS[(v + 3) % 4], "#e4c79b");
      b.faceL(0.18, 0.56, 0.76, 1.5, 9, b.night ? "#ffdc90" : "#9fd6d6");
      b.faceL(0.62, 0.74, 0.76, 0, 9, b.tone(AWNING[v], 0.8));
      b.faceR(0.8, 0.22, 0.7, 1.5, 9, b.night ? "#f2bd6c" : "#7fb9bf");
      b.awning(0.14, 0.16, 0.8, 0.76, 13, 0.12, AWNING[v]);
      b.windows(0.14, 0.16, 0.8, 0.76, 13, 1, 10, 3, { h: 5, lit: 0.4 });
      b.box(0.12, 0.14, 0.82, 0.78, 23, 25.5, AWNING[v]);
      b.flat(0.17, 0.19, 0.77, 0.73, 25.5, "#d9c3a0");
      b.box(0.24, 0.26, 0.42, 0.42, 25.5, 30, "#cdb48f");
      b.bush(0.12, 0.9, 0.7, LEAF[0]);
      b.lamp(0.9, 0.9);
    },
    function (b, v) {
      b.flat(0.04, 0.04, 0.96, 0.96, 0, "#ecdcb8");
      b.shadow(0.1, 0.1, 0.86, 0.82, 0.42);
      b.box(0.1, 0.1, 0.86, 0.82, 0, 34, "#f7e6cb", "#e4c79b");
      for (var k = 0; k < 3; k++) {
        b.faceL(0.14 + k * 0.24, 0.32 + k * 0.24, 0.82, 1.5, 10, b.night ? "#ffdc90" : "#9fd6d6");
        b.faceR(0.86, 0.14 + k * 0.23, 0.31 + k * 0.23, 1.5, 10, b.night ? "#f2bd6c" : "#7fb9bf");
      }
      b.awning(0.1, 0.1, 0.86, 0.82, 14, 0.1, AWNING[v]);
      b.windows(0.1, 0.1, 0.86, 0.82, 15, 2, 9, 4, { h: 5.2, lit: 0.45 });
      b.box(0.08, 0.08, 0.88, 0.84, 34, 37, AWNING[v]);
      b.flat(0.13, 0.13, 0.83, 0.79, 37, "#d9c3a0");
      b.dome(0.46, 0.44, 37, 12, 12, "#8fd0cb");
      b.oval(0.46, 0.44, 50, 1.4, 1.4, b.night ? "#fff0bd" : "#ffd25e");
      b.glow(0.46, 0.44, 44, 18, "#ffcf7a", 0.4);
      b.lamp(0.93, 0.93);
    },
    function (b, v) {
      b.flat(0.04, 0.04, 0.96, 0.96, 0, "#ecdcb8");
      b.shadow(0.08, 0.08, 0.9, 0.86, 0.55);
      b.box(0.08, 0.08, 0.9, 0.86, 0, 30, "#efe3cf", "#e4c79b");
      for (var k = 0; k < 4; k++) {
        b.faceL(0.11 + k * 0.2, 0.26 + k * 0.2, 0.86, 1, 24, b.night ? "#ffd684" : "#a4dad8");
        b.faceR(0.9, 0.11 + k * 0.19, 0.25 + k * 0.19, 1, 24, b.night ? "#eeb567" : "#7fb9bf");
      }
      b.faceL(0.08, 0.9, 0.862, 11, 13.5, b.tone(AWNING[v]));
      b.faceR(0.902, 0.08, 0.86, 11, 13.5, b.tone(AWNING[v], 0.76));
      b.gable(0.08, 0.08, 0.9, 0.86, 30, 14, AWNING[v], 0.04);
      b.box(0.36, 0.34, 0.58, 0.56, 38, 62, "#f7e6cb");
      b.windows(0.36, 0.34, 0.58, 0.56, 48, 1, 12, 1, { h: 8, w: 0.6, lit: 1 });
      b.hip(0.36, 0.34, 0.58, 0.56, 62, 12, "#f28a48", 0.04);
      b.lamp(0.94, 0.94);
    },
    function (b, v) {
      b.flat(0.04, 0.04, 0.96, 0.96, 0, "#ecdcb8");
      b.shadow(0.1, 0.1, 0.88, 0.86, 0.7);
      b.box(0.1, 0.1, 0.88, 0.86, 0, 16, "#f7e6cb", "#e4c79b");
      for (var k = 0; k < 4; k++) {
        b.faceL(0.13 + k * 0.19, 0.27 + k * 0.19, 0.86, 1, 11, b.night ? "#ffd684" : "#a4dad8");
        b.faceR(0.88, 0.13 + k * 0.185, 0.27 + k * 0.185, 1, 11, b.night ? "#eeb567" : "#7fb9bf");
      }
      b.awning(0.1, 0.1, 0.88, 0.86, 15, 0.08, AWNING[v]);
      b.box(0.18, 0.18, 0.78, 0.76, 16, 78, "#7fc3c0", "#d3e8dd");
      for (var f = 0; f < 7; f++) {
        var z = 19 + f * 8.4;
        for (k = 0; k < 4; k++) {
          b.faceL(0.21 + k * 0.142, 0.325 + k * 0.142, 0.76, z, z + 5.6, b.night ? b.glass(0.55) : k % 2 ? "#c4ece6" : "#aee0dd");
          b.faceR(0.78, 0.21 + k * 0.137, 0.32 + k * 0.137, z, z + 5.6, b.night ? b.glass(0.45) : "#83bdc2");
        }
      }
      b.box(0.15, 0.15, 0.81, 0.79, 78, 82, AWNING[v]);
      b.flat(0.2, 0.2, 0.76, 0.74, 82, "#d9c3a0");
      b.dome(0.48, 0.47, 82, 12, 13, "#f28a48");
      b.box(0.47, 0.46, 0.49, 0.48, 94, 106, "#6b5876");
      b.oval(0.48, 0.47, 107, 2, 2, b.night ? "#fff0bd" : "#ffd25e");
      b.glow(0.48, 0.47, 107, 14, "#ffcf7a", 0.7);
    }
  ];

  function chimney(b, u, v, z0, z1, color) {
    b.cylinder(u, v, 3, z0, z1, color, "#5a4654");
    b.oval(u, v, z1, 2, 1, b.tone("#3b2c3c"));
  }

  function yard(b) {
    b.flat(0.04, 0.04, 0.96, 0.96, 0, "#cbb893");
  }

  function sawtooth(b, u0, v0, u1, v1, z, n, h, color) {
    var w = (v1 - v0) / n;
    for (var k = 0; k < n; k++) {
      var a = v0 + k * w;
      b.poly([[u0, a, z], [u1, a, z], [u1, a, z + h], [u0, a, z + h]], b.tone(color, 0.8));
      b.poly([[u0, a, z + h], [u1, a, z + h], [u1, a + w, z], [u0, a + w, z]], b.tone(color, 1.03));
      b.poly([[u1, a, z], [u1, a, z + h], [u1, a + w, z]], b.tone(color, 0.7));
      b.poly([[u0 + 0.05, a + w * 0.3, z + h * 0.7], [u1 - 0.05, a + w * 0.3, z + h * 0.7], [u1 - 0.05, a + w * 0.7, z + h * 0.3], [u0 + 0.05, a + w * 0.7, z + h * 0.3]], b.night ? "#e8b469" : "#b9dfe0");
    }
  }

  function crates(b, u, v) {
    b.box(u, v, u + 0.1, v + 0.1, 0, 6, "#c98f57");
    b.box(u + 0.11, v + 0.02, u + 0.2, v + 0.11, 0, 5, "#b87d48");
  }

  var WORKS = [
    null,
    function (b, v) {
      yard(b);
      b.shadow(0.16, 0.16, 0.66, 0.62, 0.2);
      b.box(0.16, 0.16, 0.66, 0.62, 0, 12, BRICK[v % 3]);
      b.faceL(0.24, 0.5, 0.62, 0, 9, b.tone("#6b4a3a"));
      b.faceR(0.66, 0.28, 0.48, 4, 9, b.glass(0.7));
      b.gable(0.16, 0.16, 0.66, 0.62, 12, 8, "#6f8f8a");
      chimney(b, 0.3, 0.3, 14, 27, "#a55f49");
      for (var k = 0; k < 3; k++) b.box(0.74, 0.3 + k * 0.1, 0.92, 0.38 + k * 0.1, 0, 4, "#b9814f", "#e2b07a");
      crates(b, 0.2, 0.76);
    },
    function (b, v) {
      yard(b);
      b.shadow(0.12, 0.14, 0.8, 0.7, 0.28);
      b.box(0.12, 0.14, 0.8, 0.7, 0, 17, BRICK[v % 3]);
      b.faceL(0.2, 0.42, 0.7, 0, 10, b.tone("#3d6b72"));
      b.windows(0.44, 0.14, 0.8, 0.7, 4, 1, 12, 2, { h: 6 });
      sawtooth(b, 0.12, 0.14, 0.8, 0.7, 17, 2, 9, "#7d9c94");
      chimney(b, 0.24, 0.26, 20, 38, "#a55f49");
      crates(b, 0.62, 0.8);
      b.lamp(0.1, 0.9);
    },
    function (b, v) {
      yard(b);
      b.shadow(0.08, 0.1, 0.86, 0.78, 0.38);
      b.box(0.08, 0.1, 0.86, 0.78, 0, 22, BRICK[v % 3]);
      b.faceL(0.08, 0.86, 0.78, 0, 3, b.tone("#8a5a4a"));
      b.faceL(0.14, 0.32, 0.78, 0, 12, b.tone("#e8a23c"));
      b.windows(0.36, 0.1, 0.86, 0.78, 4, 1, 18, 3, { h: 9 });
      sawtooth(b, 0.08, 0.1, 0.86, 0.78, 22, 3, 10, "#6f98a0");
      chimney(b, 0.2, 0.22, 26, 52, "#b86a50");
      chimney(b, 0.36, 0.22, 26, 46, "#b86a50");
      crates(b, 0.4, 0.84);
      b.lamp(0.93, 0.93);
    },
    function (b, v) {
      yard(b);
      b.shadow(0.06, 0.06, 0.92, 0.84, 0.5);
      b.box(0.06, 0.06, 0.58, 0.84, 0, 34, BRICK[v % 3], "#b9a891");
      b.windows(0.06, 0.06, 0.58, 0.84, 6, 2, 14, 3, { h: 8 });
      b.box(0.04, 0.04, 0.6, 0.86, 34, 37, "#8a5a4a", "#b9a891");
      b.box(0.58, 0.3, 0.92, 0.84, 0, 20, "#d9c3a0", "#b9a891");
      b.faceL(0.64, 0.86, 0.84, 0, 12, b.tone("#e8a23c"));
      b.faceR(0.92, 0.38, 0.76, 8, 14, b.glass(0.7));
      b.cylinder(0.74, 0.17, 8, 0, 40, "#dfe3dc", "#f28a48");
      chimney(b, 0.2, 0.24, 37, 66, "#b86a50");
      b.cylinder(0.2, 0.24, 3.3, 56, 60, "#fff6e8", "#fff6e8");
      chimney(b, 0.4, 0.24, 37, 58, "#b86a50");
      b.box(0.68, 0.5, 0.82, 0.66, 20, 26, "#8fa9a5");
      b.lamp(0.95, 0.95);
    },
    function (b, v) {
      yard(b);
      b.shadow(0.05, 0.05, 0.94, 0.88, 0.65);
      b.box(0.05, 0.05, 0.94, 0.88, 0, 26, BRICK[v % 3], "#b9a891");
      b.windows(0.05, 0.05, 0.94, 0.88, 5, 1, 18, 5, { h: 11, lit: 0.8 });
      b.faceL(0.05, 0.94, 0.881, 20, 23, b.tone("#e8a23c"));
      b.faceR(0.941, 0.05, 0.88, 20, 23, b.tone("#e8a23c", 0.76));
      b.box(0.1, 0.1, 0.6, 0.56, 26, 52, "#e6d3b3", "#b9a891");
      b.windows(0.1, 0.1, 0.6, 0.56, 28, 2, 11, 3, { h: 6.5 });
      sawtooth(b, 0.1, 0.1, 0.6, 0.56, 52, 2, 10, "#6f98a0");
      b.cylinder(0.78, 0.3, 8, 26, 58, "#dfe3dc", "#f28a48");
      b.cylinder(0.78, 0.3, 8.2, 44, 48, "#1f9a94", "#1f9a94");
      chimney(b, 0.22, 0.72, 26, 82, "#b86a50");
      b.cylinder(0.22, 0.72, 3.3, 70, 75, "#fff6e8", "#fff6e8");
      chimney(b, 0.42, 0.72, 26, 72, "#b86a50");
      b.cylinder(0.42, 0.72, 3.3, 60, 65, "#fff6e8", "#fff6e8");
      b.box(0.62, 0.66, 0.84, 0.8, 26, 32, "#8fa9a5");
    }
  ];

  var LOT = {};
  LOT[T.HOME] = "#8fd06b";
  LOT[T.SHOP] = "#5cc0cf";
  LOT[T.WORK] = "#f0b84c";

  function plot(b, t) {
    b.flat(0.04, 0.04, 0.96, 0.96, 0, "#d8c493");
    b.flat(0.1, 0.1, 0.9, 0.9, 0, LOT[t], 1, 0.55);
    var c = b.c;
    c.strokeStyle = b.tone(LOT[t], 0.72);
    c.lineWidth = 1.4;
    c.setLineDash([4, 3]);
    c.beginPath();
    c.moveTo(px(0.1, 0.1), py(0.1, 0.1));
    c.lineTo(px(0.9, 0.1), py(0.9, 0.1));
    c.lineTo(px(0.9, 0.9), py(0.9, 0.9));
    c.lineTo(px(0.1, 0.9), py(0.1, 0.9));
    c.closePath();
    c.stroke();
    c.setLineDash([]);
    [[0.1, 0.1], [0.9, 0.1], [0.1, 0.9], [0.9, 0.9]].forEach(function (p) {
      b.box(p[0] - 0.02, p[1] - 0.02, p[0] + 0.02, p[1] + 0.02, 0, 5, "#8a5a3c");
    });
    b.box(0.48, 0.5, 0.52, 0.53, 0, 12, "#8a5a3c");
    b.box(0.36, 0.5, 0.64, 0.54, 7, 15, "#fff6e8");
    b.faceL(0.4, 0.6, 0.545, 9, 13, b.tone(LOT[t], 0.85));
  }

  var MISC = {};
  MISC[T.GROVE] = function (b, v) {
    b.flat(0, 0, 1, 1, 0, "#93c566");
    var spots = [
      [[0.3, 0.26, 1.05], [0.72, 0.34, 0.85], [0.36, 0.72, 0.9], [0.76, 0.76, 1.1]],
      [[0.5, 0.24, 0.9], [0.24, 0.52, 1.1], [0.72, 0.56, 1], [0.48, 0.82, 0.8]],
      [[0.28, 0.3, 0.8], [0.66, 0.3, 1.15], [0.34, 0.74, 1.05], [0.78, 0.74, 0.75]],
      [[0.4, 0.4, 1.2], [0.76, 0.5, 0.8], [0.28, 0.76, 0.8], [0.66, 0.82, 0.9]]
    ][v];
    spots.forEach(function (p, k) { b.tree(p[0], p[1], p[2], LEAF[(k + v) % 3], k === v); });
  };
  MISC[T.PARK] = function (b, v) {
    b.flat(0.03, 0.03, 0.97, 0.97, 0, "#8ccb63");
    b.poly([[0.03, 0.42, 0], [0.42, 0.03, 0], [0.54, 0.03, 0], [0.03, 0.54, 0]], b.tone("#efdcae"));
    b.poly([[0.46, 0.97, 0], [0.97, 0.46, 0], [0.97, 0.58, 0], [0.58, 0.97, 0]], b.tone("#efdcae"));
    b.oval(0.5, 0.5, 0, 12, 6, b.tone("#e8dcc0"));
    b.oval(0.5, 0.5, 0, 10.4, 5.1, b.tone("#5fc0cb"));
    b.oval(0.46, 0.5, 0, 4, 1.4, b.tone("#a6e3e2"));
    b.tree(0.22, 0.2, 0.95, LEAF[v % 3], true);
    b.tree(0.82, 0.24, 0.8, LEAF[(v + 1) % 3]);
    b.tree(0.24, 0.8, 0.8, LEAF[(v + 2) % 3]);
    b.box(0.68, 0.74, 0.84, 0.79, 2, 3.5, "#b9814f");
    b.flowers([[0.66, 0.2], [0.72, 0.18], [0.2, 0.62], [0.16, 0.66], [0.86, 0.66], [0.6, 0.86], [0.9, 0.8]]);
    b.lamp(0.88, 0.88);
  };
  MISC[T.BREEZE] = function (b) {
    lawn(b, "#a5cf74");
    b.oval(0.5, 0.52, 0, 10, 5, b.tone("#d9cfae"));
    b.shadow(0.44, 0.46, 0.56, 0.56, 0.6);
    var c = b.c;
    var x = px(0.5, 0.5);
    var y = py(0.5, 0.5);
    var g = c.createLinearGradient(x - 5, 0, x + 5, 0);
    g.addColorStop(0, b.tone("#ffffff", 1));
    g.addColorStop(1, b.tone("#cfd6d2", 0.86));
    c.fillStyle = g;
    c.beginPath();
    c.moveTo(x - 4.4, y + 1);
    c.lineTo(x - 1.7, y - 52);
    c.lineTo(x + 1.7, y - 52);
    c.lineTo(x + 4.4, y + 1);
    c.closePath();
    c.fill();
    c.fillStyle = b.tone("#f28a48");
    c.fillRect(x - 3.2, y - 14, 6.4, 3);
    c.fillRect(x - 2.6, y - 30, 5.2, 2.4);
    b.box(0.2, 0.68, 0.38, 0.84, 0, 8, "#efe3cf", "#1f9a94");
    b.bush(0.82, 0.8, 0.9, LEAF[0]);
  };
  MISC[T.KILN] = function (b) {
    b.flat(0.04, 0.04, 1.96, 1.96, 0, "#bda684");
    b.shadow(0.2, 0.2, 1.8, 1.7, 0.6);
    b.box(0.16, 0.2, 1.1, 0.9, 0, 26, "#b8876e", "#a8917a");
    b.windows(0.16, 0.2, 1.1, 0.9, 6, 1, 18, 3, { h: 9, lit: 1 });
    sawtooth(b, 0.16, 0.2, 1.1, 0.9, 26, 2, 12, "#7d9c94");
    b.cylinder(1.5, 0.48, 13, 0, 56, "#c9775a", "#7a4a40");
    b.cylinder(1.5, 0.48, 13.3, 44, 49, "#fff6e8", "#fff6e8");
    b.cylinder(1.5, 0.48, 12.6, 49, 60, "#c9775a", "#4b3440");
    b.dome(0.6, 1.44, 8, 20, 25, "#c0694d");
    b.cylinder(0.6, 1.44, 4, 30, 38, "#a55f49", "#4b3440");
    b.dome(1.32, 1.42, 8, 20, 25, "#cf7a5a");
    b.cylinder(1.32, 1.42, 4, 30, 38, "#a55f49", "#4b3440");
    [[0.6, 1.44], [1.32, 1.42]].forEach(function (p) {
      var c = b.c;
      var x = px(p[0], p[1]);
      var y = py(p[0], p[1]);
      c.fillStyle = b.night ? "#ffb14a" : "#f08b3a";
      c.beginPath();
      c.arc(x, y - 2, 4.6, Math.PI, 0);
      c.lineTo(x + 4.6, y + 1.6);
      c.lineTo(x - 4.6, y + 1.6);
      c.fill();
      b.glow(p[0], p[1], 2, 20, "#ff9a3d", 0.6);
    });
    crates(b, 1.7, 1.2);
    crates(b, 0.96, 1.78);
  };
  MISC[T.SUN] = function (b) {
    b.flat(0.04, 0.04, 1.96, 1.96, 0, "#a9d277");
    for (var r = 0; r < 3; r++) {
      for (var k = 0; k < 2; k++) {
        var u = 0.16 + k * 0.86;
        var v = 0.24 + r * 0.56;
        b.poly([[u, v + 0.36, 0], [u + 0.74, v + 0.36, 0], [u + 0.86, v + 0.1, 0], [u + 0.1, v + 0.1, 0]], "rgba(38,30,66,0.17)");
        b.poly([[u, v, 14], [u + 0.74, v, 14], [u + 0.74, v + 0.36, 4], [u, v + 0.36, 4]], b.tone("#fff6e8"));
        for (var a = 0; a < 4; a++) {
          var u0 = u + 0.02 + a * 0.18;
          b.poly([[u0, v + 0.02, 13.6], [u0 + 0.16, v + 0.02, 13.6], [u0 + 0.16, v + 0.17, 9.3], [u0, v + 0.17, 9.3]], b.tone(a % 2 ? "#3d73ad" : "#4b86c2"));
          b.poly([[u0, v + 0.19, 8.8], [u0 + 0.16, v + 0.19, 8.8], [u0 + 0.16, v + 0.34, 4.6], [u0, v + 0.34, 4.6]], b.tone(a % 2 ? "#4b86c2" : "#3d73ad"));
        }
      }
    }
    b.flowers([[0.1, 0.7], [1, 0.8], [1.9, 0.66], [0.98, 1.4], [0.1, 1.36], [1.9, 1.86], [0.4, 1.9]]);
    b.bush(1.86, 1.2, 0.9, LEAF[0]);
  };
  MISC[T.CLINIC] = function (b) {
    b.flat(0.03, 0.03, 0.97, 0.97, 0, "#dfe6d3");
    b.shadow(0.12, 0.14, 0.84, 0.76, 0.34);
    b.box(0.12, 0.14, 0.84, 0.76, 0, 24, "#ffffff", "#e6efe9");
    b.windows(0.12, 0.14, 0.84, 0.76, 11, 1, 11, 4, { h: 5.5, lit: 0.85 });
    b.faceL(0.12, 0.84, 0.762, 9, 11, b.tone("#ef7d8b"));
    b.faceR(0.842, 0.14, 0.76, 9, 11, b.tone("#ef7d8b", 0.8));
    b.faceL(0.38, 0.58, 0.76, 0, 8, b.night ? "#d5f3ea" : "#8fc6cf");
    b.box(0.12, 0.14, 0.44, 0.44, 24, 34, "#ffffff", "#e6efe9");
    b.box(0.5, 0.48, 0.8, 0.72, 24, 26, "#ef7d8b");
    var c = b.c;
    var x = px(0.65, 0.6);
    var y = py(0.65, 0.6, 38);
    b.glow(0.65, 0.6, 36, 18, "#ff9aa6", 0.5);
    c.fillStyle = b.night ? "#ffb3bd" : "#ef5f73";
    c.beginPath();
    c.moveTo(x, y + 8);
    c.bezierCurveTo(x - 12, y, x - 7, y - 8, x, y - 2.5);
    c.bezierCurveTo(x + 7, y - 8, x + 12, y, x, y + 8);
    c.fill();
    b.bush(0.16, 0.88, 0.9, LEAF[0]);
    b.bush(0.32, 0.9, 0.8, LEAF[1]);
    b.lamp(0.9, 0.9);
  };
  MISC[T.SCHOOL] = function (b) {
    b.flat(0.04, 0.04, 1.96, 1.96, 0, "#a5cf74");
    b.flat(0.2, 1.3, 1.2, 1.86, 0, "#e9b27a");
    b.oval(0.7, 1.58, 0, 12, 6, b.tone("#f3d0a4"));
    b.shadow(0.2, 0.2, 1.8, 0.96, 0.4);
    b.shadow(1.3, 0.9, 1.8, 1.7, 0.34);
    b.box(1.26, 0.6, 1.8, 1.7, 0, 22, "#ffd98a");
    b.windows(1.26, 0.9, 1.8, 1.7, 4, 1, 16, 3, { h: 8 });
    b.box(0.2, 0.2, 1.8, 0.9, 0, 26, "#ffd98a");
    b.windows(0.2, 0.2, 1.26, 0.9, 4, 2, 11, 6, { h: 6 });
    b.gable(0.2, 0.2, 1.8, 0.9, 26, 15, "#dd5f50");
    b.hip(1.26, 0.92, 1.8, 1.7, 22, 13, "#dd5f50");
    b.box(0.6, 0.66, 0.92, 1, 0, 46, "#fff0cf");
    b.faceL(0.7, 0.82, 1, 0, 10, b.tone("#8a5a3c"));
    b.oval(0.76, 1, 34, 4, 4, b.tone("#ffffff"));
    b.c.strokeStyle = b.tone("#4b3b57");
    b.c.lineWidth = 0.9;
    b.c.beginPath();
    b.c.moveTo(px(0.76, 1), py(0.76, 1, 37));
    b.c.lineTo(px(0.76, 1), py(0.76, 1, 34));
    b.c.lineTo(px(0.76, 1) + 2, py(0.76, 1, 34));
    b.c.stroke();
    b.hip(0.6, 0.66, 0.92, 1, 46, 14, "#dd5f50", 0.05);
    b.tree(1.86, 1.86, 0.8, LEAF[0], true);
    b.tree(0.14, 1.16, 0.7, LEAF[1]);
    b.bush(1.3, 1.86, 1, LEAF[2]);
    b.lamp(1.2, 1.9);
  };
  MISC[T.WATCH] = function (b) {
    b.flat(0.03, 0.03, 0.97, 0.97, 0, "#d9cfae");
    b.shadow(0.12, 0.2, 0.86, 0.78, 0.36);
    b.box(0.12, 0.2, 0.86, 0.78, 0, 17, "#e4574f", "#c9b79a");
    b.faceL(0.18, 0.4, 0.78, 0, 11, b.tone("#fff6e8"));
    b.faceL(0.46, 0.68, 0.78, 0, 11, b.tone("#fff6e8"));
    b.faceR(0.86, 0.3, 0.68, 5, 11, b.glass(0.9));
    b.box(0.1, 0.18, 0.88, 0.8, 17, 19, "#fff6e8", "#c9b79a");
    b.box(0.2, 0.26, 0.48, 0.54, 19, 48, "#ef6a5e");
    b.windows(0.2, 0.26, 0.48, 0.54, 22, 2, 11, 1, { h: 5, w: 0.4 });
    b.box(0.14, 0.2, 0.54, 0.6, 48, 50, "#fff6e8");
    b.box(0.2, 0.26, 0.48, 0.54, 50, 57, "#ffe9b8");
    b.faceL(0.22, 0.46, 0.541, 51, 56, b.night ? "#ffe6a3" : "#9fd6d6");
    b.faceR(0.481, 0.28, 0.52, 51, 56, b.night ? "#f2bd6c" : "#7fb9bf");
    b.hip(0.2, 0.26, 0.48, 0.54, 57, 11, "#37616b", 0.06);
    b.glow(0.34, 0.4, 53, 20, "#ffcf7a", 0.6);
    b.lamp(0.92, 0.92);
  };
  MISC[T.SQUARE] = function (b) {
    b.flat(0.03, 0.03, 0.97, 0.97, 0, "#efdfc0");
    for (var k = 0; k < 4; k++) {
      b.flat(0.08 + k * 0.22, 0.08, 0.17 + k * 0.22, 0.92, 0, "#e3cda4");
    }
    b.oval(0.5, 0.5, 0, 17, 8.5, b.tone("#cdb68f"));
    b.cylinder(0.5, 0.5, 15, 0, 4, "#f4ead4", "#f4ead4");
    b.oval(0.5, 0.5, 3.6, 12.6, 6.2, b.tone("#5fc0cb"));
    b.cylinder(0.5, 0.5, 2.6, 3, 12, "#f4ead4", "#f4ead4");
    b.cylinder(0.5, 0.5, 6, 11, 13, "#f4ead4", "#8fdde0");
    b.lamp(0.12, 0.12);
    b.lamp(0.88, 0.12);
    b.lamp(0.12, 0.88);
    b.lamp(0.88, 0.88);
    b.flowers([[0.5, 0.08], [0.46, 0.08], [0.08, 0.5], [0.08, 0.46], [0.92, 0.5], [0.5, 0.92], [0.54, 0.92]]);
  };
  MISC[T.TRAM] = function (b) {
    b.flat(0.03, 0.03, 0.97, 0.97, 0, "#d9cfae");
    b.flat(0.03, 0.62, 0.97, 0.66, 0, "#6b5876");
    b.flat(0.03, 0.82, 0.97, 0.86, 0, "#6b5876");
    b.box(0.1, 0.2, 0.9, 0.5, 0, 3, "#efe3cf");
    b.box(0.16, 0.24, 0.2, 0.28, 3, 20, "#37616b");
    b.box(0.8, 0.24, 0.84, 0.28, 3, 20, "#37616b");
    b.faceL(0.2, 0.8, 0.26, 5, 16, b.night ? "rgba(255,220,144,0.75)" : "rgba(160,214,214,0.8)");
    b.box(0.08, 0.18, 0.92, 0.52, 20, 23, "#1f9a94");
    b.shadow(0.2, 0.62, 0.8, 0.88, 0.14);
    b.box(0.16, 0.6, 0.8, 0.88, 2, 16, "#f28a48", "#fff6e8");
    for (var k = 0; k < 4; k++) b.faceL(0.2 + k * 0.15, 0.32 + k * 0.15, 0.88, 7, 13, b.night ? "#ffe6a3" : "#bfe6e4");
    b.faceR(0.8, 0.64, 0.84, 7, 13, b.night ? "#ffe6a3" : "#9ccfd0");
    b.faceL(0.16, 0.8, 0.881, 4, 5.4, b.tone("#fff6e8"));
  };
  MISC[T.THEATRE] = function (b) {
    b.flat(0.04, 0.04, 1.96, 1.96, 0, "#efdfc0");
    b.flat(0.6, 1.6, 1.4, 1.96, 0, "#e4574f");
    b.shadow(0.2, 0.2, 1.8, 1.6, 0.6);
    b.box(0.2, 0.2, 1.8, 1.5, 0, 34, "#f6e2c4", "#d9c3a0");
    b.windows(0.2, 0.2, 1.8, 1.5, 8, 1, 24, 5, { h: 13, w: 0.36, lit: 0.9 });
    b.box(0.16, 0.16, 1.84, 1.54, 34, 38, "#fff6e8", "#d9c3a0");
    b.box(0.5, 1.5, 1.5, 1.74, 0, 4, "#fff6e8");
    for (var k = 0; k < 5; k++) b.cylinder(0.58 + k * 0.21, 1.66, 2.6, 4, 30, "#fff6e8");
    b.box(0.46, 1.46, 1.54, 1.78, 30, 35, "#fff6e8");
    b.poly([[0.46, 1.78, 35], [1.54, 1.78, 35], [1, 1.78, 48]], b.tone("#f28a48", 1));
    b.poly([[1.54, 1.46, 35], [1.54, 1.78, 35], [1, 1.78, 48], [1, 1.46, 48]], b.tone("#f28a48", 0.76));
    b.cylinder(0.96, 0.8, 30, 38, 46, "#fff6e8", "#e4cfa8");
    b.dome(0.96, 0.8, 46, 27, 30, "#1f9a94");
    b.cylinder(0.96, 0.8, 4, 74, 80, "#fff6e8");
    b.dome(0.96, 0.8, 80, 4, 6, "#ffd25e");
    b.glow(0.96, 0.8, 82, 20, "#ffcf7a", 0.6);
    b.lamp(0.3, 1.86);
    b.lamp(1.7, 1.86);
    b.bush(0.2, 1.7, 1.2, LEAF[0]);
    b.bush(1.86, 1.66, 1.2, LEAF[0]);
  };
  MISC[T.TREE] = function (b) {
    b.flat(0.04, 0.04, 1.96, 1.96, 0, "#9bd070");
    b.oval(1, 1, 0, 44, 22, b.tone("#efdfc0"));
    b.oval(1, 1, 0, 34, 17, b.tone("#86c65f"));
    b.oval(1.1, 0.98, 0, 30, 14, "rgba(38,30,66,0.16)");
    var c = b.c;
    var x = px(1, 1);
    var y = py(1, 1);
    c.fillStyle = b.tone("#8a5a3c");
    c.beginPath();
    c.moveTo(x - 13, y + 3);
    c.quadraticCurveTo(x - 4, y - 12, x - 7, y - 42);
    c.lineTo(x + 7, y - 42);
    c.quadraticCurveTo(x + 4, y - 12, x + 14, y + 3);
    c.quadraticCurveTo(x, y - 3, x - 13, y + 3);
    c.fill();
    c.fillStyle = b.tone("#6f442e");
    c.beginPath();
    c.moveTo(x + 3, y);
    c.quadraticCurveTo(x + 2, y - 14, x + 4, y - 42);
    c.lineTo(x + 7, y - 42);
    c.quadraticCurveTo(x + 4, y - 12, x + 14, y + 3);
    c.fill();
    var puffs = [[0, -62, 27], [-24, -54, 19], [24, -53, 20], [-12, -80, 19], [14, -80, 20], [0, -92, 15], [-34, -44, 11], [35, -43, 11], [2, -44, 18]];
    [[2, 4, 0.74], [0, 0, 0.98], [-3, -5, 1.14]].forEach(function (pass, n) {
      c.fillStyle = b.tone("#6cb558", pass[2]);
      puffs.forEach(function (p) {
        c.beginPath();
        c.arc(x + p[0] + pass[0], y + p[1] + pass[1], p[2] * (n === 2 ? 0.66 : 1), 0, Math.PI * 2);
        c.fill();
      });
    });
    for (var k = 0; k < 46; k++) {
      var a = k * 2.399;
      var r = Math.sqrt(k / 46);
      var fx = x + Math.cos(a) * r * 40;
      var fy = y - 65 + Math.sin(a) * r * 34;
      if (b.night) {
        var g = c.createRadialGradient(fx, fy, 0, fx, fy, 7);
        g.addColorStop(0, "rgba(255,196,96,0.75)");
        g.addColorStop(1, "rgba(255,170,70,0)");
        c.fillStyle = g;
        c.beginPath();
        c.arc(fx, fy, 7, 0, Math.PI * 2);
        c.fill();
      }
      c.fillStyle = b.night ? "#ffe0a0" : k % 3 ? "#ff9a3d" : "#ffb765";
      c.beginPath();
      c.arc(fx, fy, 2.3, 0, Math.PI * 2);
      c.fill();
    }
    b.lamp(0.2, 1.8);
    b.lamp(1.8, 1.8);
    b.lamp(1.8, 0.2);
    b.flowers([[0.5, 1.6], [0.6, 1.66], [1.5, 1.6], [1.62, 1.5], [1.7, 0.8], [0.8, 1.76]]);
  };
  MISC[T.HARBOUR] = function (b) {
    b.box(0.62, 0.1, 0.9, 0.36, 0, 15, "#e4574f");
    b.faceL(0.7, 0.82, 0.36, 0, 9, b.tone("#fff6e8"));
    b.hip(0.62, 0.1, 0.9, 0.36, 15, 10, "#37616b", 0.05);
    b.lamp(0.12, 0.1);
  };

  /* ---------- Ground ---------- */

  function ground(b, kind, mask) {
    /* mask: 1 = open water on the right side, 2 = open water on the left side */
    var sand = kind === "sand";
    var depth = 13;
    if (mask & 2) {
      b.faceL(0, 1, 1, -depth, 0, b.tone("#c98d62", 0.98));
      b.faceL(0, 1, 1, -5, 0, b.tone("#e5bd84", 0.98));
      b.faceL(0, 1, 1, -depth, -depth + 3, b.tone("#a86f52", 0.98));
    }
    if (mask & 1) {
      b.faceR(1, 0, 1, -depth, 0, b.tone("#c98d62", 0.76));
      b.faceR(1, 0, 1, -5, 0, b.tone("#e5bd84", 0.8));
      b.faceR(1, 0, 1, -depth, -depth + 3, b.tone("#a86f52", 0.76));
    }
    b.flat(0, 0, 1, 1, 0, sand ? "#f2dba6" : "#a3d076");
    var c = b.c;
    for (var k = 0; k < (sand ? 5 : 7); k++) {
      var u = 0.1 + b.rand() * 0.8;
      var v = 0.1 + b.rand() * 0.8;
      if (sand) {
        b.oval(u, v, 0, 1, 0.6, b.tone(k % 2 ? "#dcbf85" : "#fff0cb"));
      } else if (k < 5) {
        c.strokeStyle = b.tone(k % 2 ? "#8abf62" : "#b9df8d");
        c.lineWidth = 0.9;
        c.beginPath();
        c.moveTo(px(u, v) - 1.4, py(u, v) - 2);
        c.lineTo(px(u, v), py(u, v));
        c.lineTo(px(u, v) + 1.4, py(u, v) - 2.4);
        c.stroke();
      } else {
        b.oval(u, v, 0, 7, 3, b.tone("#b1d984", 1, 0.5));
      }
    }
  }

  /* mask bits: 1 = u+, 2 = u-, 4 = v+, 8 = v- */
  function road(b, mask) {
    b.flat(0, 0, 1, 1, 0, "#e9dcc0");
    var tar = "#7f7689";
    var a = 0.2;
    var z = 0.8;
    b.flat(a, a, z, z, 0, tar);
    if (mask & 1) b.flat(z, a, 1, z, 0, tar);
    if (mask & 2) b.flat(0, a, a, z, 0, tar);
    if (mask & 4) b.flat(a, z, z, 1, 0, tar);
    if (mask & 8) b.flat(a, 0, z, a, 0, tar);
    var dash = "#f4e6bd";
    var straight = mask === 3 || mask === 1 || mask === 2;
    var cross = mask === 12 || mask === 4 || mask === 8;
    if (straight || cross) {
      for (var k = 0; k < 2; k++) {
        var s = 0.12 + k * 0.5;
        if (straight) b.flat(s, 0.475, s + 0.26, 0.525, 0, dash);
        else b.flat(0.475, s, 0.525, s + 0.26, 0, dash);
      }
    } else {
      if (mask & 1) stripes(0.83, true);
      if (mask & 2) stripes(0.07, true);
      if (mask & 4) stripes(0.83, false);
      if (mask & 8) stripes(0.07, false);
    }
    function stripes(at, alongU) {
      for (var n = 0; n < 4; n++) {
        var q = 0.25 + n * 0.14;
        if (alongU) b.flat(at, q, at + 0.1, q + 0.07, 0, dash);
        else b.flat(q, at, q + 0.07, at + 0.1, 0, dash);
      }
    }
  }

  function bridge(b, mask) {
    var alongU = (mask & 3) !== 0 && (mask & 12) === 0;
    [[0.12, 0.88], [0.88, 0.88], [0.88, 0.12]].forEach(function (p) {
      b.box(p[0] - 0.05, p[1] - 0.05, p[0] + 0.05, p[1] + 0.05, -16, 0, "#8a5a3c");
    });
    b.box(0, 0, 1, 1, -4, 0, "#c98f57", "#dcab74");
    for (var k = 0; k < 7; k++) {
      var s = k / 7;
      if (alongU) b.flat(s, 0, s + 0.02, 1, 0, "#a8713f");
      else b.flat(0, s, 1, s + 0.02, 0, "#a8713f");
    }
    if (!(mask & 4)) b.box(0, 0.94, 1, 0.98, 0, 6, "#fff6e8");
    if (!(mask & 1)) b.box(0.94, 0, 0.98, 1, 0, 6, "#fff6e8");
    if (!(mask & 8)) b.box(0, 0.02, 1, 0.05, 0, 5, "#fff6e8");
    if (!(mask & 2)) b.box(0.02, 0, 0.05, 1, 0, 5, "#fff6e8");
  }

  function pier(b) {
    for (var k = 0; k < 2; k++) {
      [[0.24, 0.9 + k], [0.76, 0.9 + k]].forEach(function (p) {
        b.box(p[0] - 0.05, p[1] - 0.05, p[0] + 0.05, p[1] + 0.05, -14, 3, "#8a5a3c");
      });
    }
    b.box(0.2, 0, 0.8, 2, -4, -1, "#c98f57", "#dcab74");
    for (k = 0; k < 12; k++) b.flat(0.2, k / 6, 0.8, k / 6 + 0.02, -1, "#a8713f");
    b.lamp(0.26, 1.9);
    b.box(0.6, 1.5, 0.74, 1.66, -1, 5, "#b9814f");
    b.box(0.6, 1.2, 0.72, 1.34, -1, 4, "#e4574f");
  }

  function boat(b) {
    b.poly([[0.1, 0.3, -1], [0.7, 0.3, -1], [0.95, 0.52, 2], [0.7, 0.74, -1], [0.1, 0.74, -1]], b.tone("#fff6e8"));
    b.poly([[0.1, 0.74, -8], [0.66, 0.74, -8], [0.95, 0.52, 2], [0.7, 0.74, 0], [0.1, 0.74, 0]], b.tone("#e4574f"));
    b.poly([[0.66, 0.74, -8], [0.86, 0.52, -7], [0.95, 0.52, 2], [0.7, 0.74, 0]], b.tone("#b8433e"));
    b.box(0.2, 0.38, 0.56, 0.66, 0, 9, "#fff6e8");
    b.windows(0.2, 0.38, 0.56, 0.66, 0, 1, 9, 3, { h: 4.5, lit: 1 });
    b.box(0.16, 0.34, 0.6, 0.7, 9, 11, "#1f9a94");
    b.cylinder(0.32, 0.52, 2.6, 11, 19, "#f28a48", "#3b2c3c");
    b.glow(0.95, 0.52, 4, 12, "#ffcf7a", 0.6);
  }

  var CAR = ["#e4574f", "#f2b13d", "#3c7fc4", "#fff6e8", "#1f9a94", "#c86bb0"];

  /* dir: 0 = u+, 1 = u-, 2 = v+, 3 = v- */
  function car(b, dir, v) {
    var color = CAR[v % CAR.length];
    var van = v % 5 === 3;
    b.c.translate(0, -16);
    var alongU = dir < 2;
    var L = van ? 0.13 : 0.11;
    var W = 0.055;
    var cu = 0.5;
    var a = alongU ? [cu - L, cu - W, cu + L, cu + W] : [cu - W, cu - L, cu + W, cu + L];
    b.poly([[a[0], a[1], 0], [a[2] + 0.04, a[1], 0], [a[2] + 0.04, a[3], 0], [a[0], a[3], 0]], "rgba(38,30,66,0.25)");
    b.box(a[0], a[1], a[2], a[3], 1, 4.4, color);
    var s = van ? 0.9 : 0.55;
    var m = alongU ? [cu - L * s, cu - W * 0.86, cu + L * s * 0.8, cu + W * 0.86] : [cu - W * 0.86, cu - L * s, cu + W * 0.86, cu + L * s * 0.8];
    b.box(m[0], m[1], m[2], m[3], 4.4, van ? 9 : 7.4, van ? color : "#cfe9ea", van ? "#fffaf0" : color);
    if (b.night) {
      var hu = alongU ? cu + (dir === 0 ? L + 0.1 : -L - 0.1) : cu;
      var hv = alongU ? cu : cu + (dir === 2 ? L + 0.1 : -L - 0.1);
      b.oval(hu, hv, 0, 6, 3, "rgba(255,228,150,0.5)");
      b.glow(hu, hv, 2, 8, "#ffe6a3", 0.6);
    }
    b.c.translate(0, 16);
  }

  /* ---------- Baking ---------- */

  var HEIGHTS = {};
  HEIGHTS[T.HOME] = [16, 27, 38, 50, 76, 102];
  HEIGHTS[T.SHOP] = [16, 26, 32, 52, 76, 110];
  HEIGHTS[T.WORK] = [16, 30, 42, 56, 68, 86];
  HEIGHTS[T.GROVE] = [22];
  HEIGHTS[T.PARK] = [22];
  HEIGHTS[T.BREEZE] = [76];
  HEIGHTS[T.KILN] = [64];
  HEIGHTS[T.SUN] = [18];
  HEIGHTS[T.CLINIC] = [48];
  HEIGHTS[T.SCHOOL] = [64];
  HEIGHTS[T.WATCH] = [72];
  HEIGHTS[T.SQUARE] = [22];
  HEIGHTS[T.TRAM] = [26];
  HEIGHTS[T.THEATRE] = [92];
  HEIGHTS[T.TREE] = [112];
  HEIGHTS[T.HARBOUR] = [30];

  function height(t, lv) {
    var h = HEIGHTS[t];
    return h ? h[Math.min(lv || 0, h.length - 1)] : 0;
  }

  var cache = new Map();
  var cacheScale = 0;

  function bake(key, scale, night, x0, y0, x1, y1, seed, paint) {
    var full = key + (night ? "n" : "d");
    var hit = cache.get(full);
    if (hit) return hit;
    var canvas = document.createElement("canvas");
    canvas.width = Math.ceil((x1 - x0) * scale);
    canvas.height = Math.ceil((y1 - y0) * scale);
    var ctx = canvas.getContext("2d");
    ctx.scale(scale, scale);
    ctx.translate(-x0, -y0);
    ctx.lineJoin = "round";
    paint(new Brush(ctx, night, seed));
    hit = { img: canvas, x: x0, y: y0, w: canvas.width / scale, h: canvas.height / scale };
    cache.set(full, hit);
    return hit;
  }

  /* Sprites are baked at a few fixed sizes so zooming never redraws every frame. */
  function setScale(scale) {
    if (scale === cacheScale) return;
    cacheScale = scale;
    cache.clear();
  }

  function building(t, lv, v, night) {
    var size = A.TYPES[t].size;
    var h = height(t, lv);
    return bake("b" + t + "-" + lv + "-" + v, cacheScale, night, -32 * size - 6, -h - 14, 32 * size + 10, 32 * size + 6, 91 + v * 17 + lv * 5, function (b) {
      if (A.sim.isZone(t)) {
        if (!lv) plot(b, t);
        else (t === T.HOME ? HOMES : t === T.SHOP ? SHOPS : WORKS)[lv](b, v);
      } else {
        MISC[t](b, v);
      }
    });
  }

  A.art = {
    TW: TW,
    TH: TH,
    height: height,
    setScale: setScale,
    building: building,
    ground: function (kind, mask, v, night) {
      return bake("g" + kind + mask + v, cacheScale, night, -34, -4, 34, 48, 7 + v * 131, function (b) { ground(b, kind, mask); });
    },
    road: function (mask, night) {
      return bake("r" + mask, cacheScale, night, -34, -4, 34, 36, 1, function (b) { road(b, mask); });
    },
    bridge: function (mask, night) {
      return bake("w" + mask, cacheScale, night, -34, -10, 34, 52, 1, function (b) { bridge(b, mask); });
    },
    pier: function (night) {
      return bake("pier", cacheScale, night, -70, -14, 40, 64, 1, pier);
    },
    boat: function (night) {
      return bake("boat", cacheScale, night, -36, -26, 44, 44, 3, boat);
    },
    car: function (dir, v, night) {
      return bake("c" + dir + "-" + v, cacheScale, night, -16, -16, 16, 14, 1, function (b) { car(b, dir, v); });
    },
    /* One-off picture for toolbar buttons and panels, independent of the zoom cache. */
    icon: function (canvas, t, lv, cssSize) {
      var ratio = Math.min(3, root.devicePixelRatio || 1);
      canvas.width = canvas.height = Math.round(cssSize * ratio);
      var ctx = canvas.getContext("2d");
      var size = A.TYPES[t].size;
      var h = Math.max(20, height(t, lv)) + 8;
      var span = Math.max(66 * size, 32 * size + h);
      var s = canvas.width / span;
      ctx.setTransform(s, 0, 0, s, canvas.width / 2, (canvas.height - (32 * size + h) * s) / 2 + h * s);
      ctx.lineJoin = "round";
      var b = new Brush(ctx, false, 91);
      if (t === T.ROAD) road(b, 3);
      else if (A.sim.isZone(t)) (t === T.HOME ? HOMES : t === T.SHOP ? SHOPS : WORKS)[lv](b, 0);
      else MISC[t](b, 0);
      if (t === T.BREEZE) blades(ctx, 0.4);
    },
    blades: blades
  };

  function blades(ctx, angle, night) {
    var x = 0;
    var y = 16 - 53;
    ctx.fillStyle = night > 0.5 ? "#a5b0c9" : "#ffffff";
    ctx.strokeStyle = night > 0.5 ? "#6b7796" : "#c9d2cf";
    ctx.lineWidth = 0.6;
    for (var k = 0; k < 3; k++) {
      var a = angle + (k * Math.PI * 2) / 3;
      var c = Math.cos(a);
      var s = Math.sin(a);
      ctx.beginPath();
      ctx.moveTo(x - s * 1.6, y + c * 1.6);
      ctx.quadraticCurveTo(x + c * 9 - s * 3, y + s * 9 + c * 3, x + c * 23, y + s * 23);
      ctx.lineTo(x + s * 0.8, y - c * 0.8);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }
    ctx.fillStyle = "#f28a48";
    ctx.beginPath();
    ctx.arc(x, y, 2.4, 0, Math.PI * 2);
    ctx.fill();
  }
})(typeof window !== "undefined" ? window : globalThis);
