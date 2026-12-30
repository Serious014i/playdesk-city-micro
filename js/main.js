/* Ties it together: the clock, tools, mouse, touch and keyboard, and saving. */
(function (root) {
  "use strict";

  var A = root.Apricotta;
  var T = A.T;
  var N = A.N;
  var sim = A.sim;
  var view = A.view;
  var ui = A.ui;
  var stage = document.getElementById("stage");
  var SPEEDS = [0, 1, 2.5, 5];
  var MOVE_LIMIT = { mouse: 5, touch: 11 };
  var HOLD_MS = 260;

  var saved = A.save.loadTown();
  var playing = false;
  var holds = {};
  var spill = 0;
  var lastFrame = 0;
  var saveIn = 8;
  var dirty = false;
  var lastSpeed = 1;
  var debtShown = false;
  var titleDrift = 0;

  var pointers = new Map();
  var gesture = null;
  var mouse = { x: -1, y: -1, inside: false };
  var keys = {};
  var cursorMode = false;
  var painting = false;

  var game = {
    town: saved || sim.create(7, 0),
    meta: A.save.loadMeta(),
    tool: 0,
    speed: 1,
    setTool: setTool,
    setSpeed: setSpeed,
    select: select,
    clearSelected: clearSelected,
    undo: undo,
    tip: tip,
    changed: changed,
    hold: hold,
    store: store,
    adopt: adopt,
    startNew: startNew,
    rescue: rescue,
    sponsor: sponsor,
    toggleMute: toggleMute,
    toggleMusic: toggleMusic
  };
  A.game = game;

  /* ---------- Time ---------- */

  function paused() {
    return !playing || game.speed === 0 || Object.keys(holds).some(function (k) { return holds[k]; });
  }

  function hold(name, value) {
    holds[name] = value;
    A.audio.hold(!!(holds.ad || holds.hidden));
  }

  function frame(now) {
    root.requestAnimationFrame(frame);
    var dt = Math.min(0.1, (now - lastFrame) / 1000 || 0);
    lastFrame = now;
    if (document.hidden) return;
    if (playing) {
      if (!paused()) {
        spill += dt * SPEEDS[game.speed];
        var guard = 0;
        while (spill >= A.HOUR_SECONDS && guard++ < 4) {
          spill -= A.HOUR_SECONDS;
          step();
        }
      }
      saveIn -= dt;
      if (saveIn <= 0 && dirty) store();
      steer(dt);
      refreshHover();
    } else {
      titleDrift += dt;
      if (!view.isCalm()) {
        view.cam.tx = Math.sin(titleDrift * 0.07) * 150;
        view.cam.ty = N * 16 + Math.cos(titleDrift * 0.06) * 60;
      }
    }
    view.speed = paused() && playing ? 0 : playing ? SPEEDS[game.speed] : 1;
    var clock = playing ? game.town.hour + spill / A.HOUR_SECONDS : 15.5 + titleDrift * 0.16;
    A.audio.setNight(clock % 24 > 19.5 || clock % 24 < 6 ? 1 : 0);
    view.draw(dt, clock);
  }

  function step() {
    var events = sim.tick(game.town);
    dirty = true;
    handle(events);
    updateMeta();
    ui.refresh();
    if (game.town.money >= 0) debtShown = false;
    else if (!debtShown && !ui.modalOpen()) {
      debtShown = true;
      A.audio.play("warn");
      ui.showRescue();
    }
  }

  function handle(events) {
    var won = false;
    events.forEach(function (event, at) {
      if (event.type === "grow") {
        view.burst(event.i, event.lv > 1 ? "grow" : "dust");
        if (event.lv > 1) view.float(event.i, "Level " + event.lv, "#ffe08a");
        A.audio.play("grow");
      } else if (event.type === "day" && playing) {
        A.audio.play("coin");
        view.float(game.town.harbour, (event.net < 0 ? "\u2212" : "+") + Math.abs(event.net) + " coins", event.net < 0 ? "#ffb0a4" : "#ffe08a");
      } else if (event.type === "goal") {
        /* A big jump can pass several endless goals at once: announce only the last. */
        if (!event.goal.endless || at === events.length - 1) ui.goalToast(event.goal);
        A.audio.play("goal");
        won = won || !!event.goal.win;
      }
    });
    if (won) {
      game.meta.wins++;
      A.audio.play("win");
      game.town.d.buildings.forEach(function (i) {
        if (game.town.type[i] === T.TREE || game.town.lv[i] >= 4) view.burst(i, "party");
      });
      store();
      root.setTimeout(function () { ui.showWin(); }, 1200);
    }
  }

  function updateMeta() {
    game.meta.best = Math.max(game.meta.best, game.town.d.pop);
    game.meta.streak = Math.max(game.meta.streak, game.town.bestStreak);
  }

  function store() {
    if (!playing) return false;
    saveIn = 8;
    dirty = false;
    updateMeta();
    var ok = A.save.storeTown(game.town);
    A.save.storeMeta(game.meta);
    return ok;
  }

  function setSpeed(n) {
    game.speed = sim.clamp(n, 0, 3);
    if (game.speed) lastSpeed = game.speed;
    ui.refreshClock();
  }

  /* ---------- Towns ---------- */

  function adopt(town) {
    game.town = town;
    spill = 0;
    debtShown = false;
    playing = true;
    view.setTown(town);
    view.home();
    view.snap();
    ui.setLens("none");
    setTool(0);
    setSpeed(1);
    updateMeta();
    store();
    ui.refresh();
    stage.focus({ preventScroll: true });
  }

  function begin(town) {
    A.audio.start();
    view.showBadges = true;
    adopt(town);
    view.cam.z = view.cam.tz * 0.72;
    ui.leaveTitle();
    A.audio.play("goal");
  }

  function startNew(seed, island) {
    var fromTitle = !playing;
    var enter = function () {
      var town = sim.create(seed, island);
      if (fromTitle) begin(town);
      else adopt(town);
    };
    /* A natural break: one town ends and the next begins. */
    if (game.town.hour > 24 && (playing || saved)) takeBreak("interstitial", "new-town", enter);
    else enter();
  }

  function takeBreak(placement, reason, done) {
    if (!A.ads.embedded()) return done("unavailable");
    A.audio.start();
    hold("ad", true);
    ui.showBreak(true);
    A.ads.request(placement, reason, function (status) {
      ui.showBreak(false);
      hold("ad", false);
      done(status);
    });
    return undefined;
  }

  function rescue(bonus) {
    if (!sim.takeAid(game.town, bonus)) return;
    debtShown = false;
    A.audio.play("goal");
    view.float(game.town.harbour, "The harbour helps out", "#ffe08a");
    changed();
  }

  function sponsor(kind) {
    ui.closeModal();
    takeBreak("rewarded", kind, function (status) {
      if (status !== "completed") {
        ui.toast(status === "skipped" ? "Break skipped, so no reward this time." : "No sponsor is free right now. Try again later.");
        if (kind === "rescue") ui.showRescue();
        return;
      }
      if (kind === "rescue") {
        rescue(A.AID_TARGET);
      } else {
        var prize = sim.takeFestival(game.town);
        ui.toast("The festival brought in " + prize + " coins!", "goal", 4200);
        game.town.d.buildings.slice(0, 12).forEach(function (i) { view.burst(i, "party"); });
        A.audio.play("win");
        changed();
      }
    });
  }

  function changed() {
    dirty = true;
    saveIn = Math.min(saveIn, 1.5);
    ui.refresh();
  }

  function toggleMute() {
    game.meta.muted = !game.meta.muted;
    A.audio.setMuted(game.meta.muted);
    A.save.storeMeta(game.meta);
    ui.refreshSound();
  }

  function toggleMusic() {
    game.meta.music = !game.meta.music;
    A.audio.setMusic(game.meta.music);
    A.save.storeMeta(game.meta);
  }

  /* ---------- Tools ---------- */

  function setTool(t) {
    if (game.tool !== t) A.audio.play("pick");
    game.tool = t;
    view.ghost = null;
    painting = false;
    if (t) select(-1);
    stage.classList.toggle("building", !!t);
    ui.showTray(null);
    ui.refresh();
    tip();
  }

  function select(i, travel) {
    view.selected = i;
    if (i >= 0 && travel) {
      var size = view.size();
      var tall = size.h > size.w;
      view.focus(i, 1.1, tall ? 0 : -Math.min(130, size.w * 0.26), tall ? -size.h * 0.16 : 22);
    }
    ui.showInspector(i);
    if (playing) ui.refresh();
  }

  function clearSelected() {
    var i = view.selected;
    select(-1);
    if (i >= 0) demolish([i]);
  }

  function tileXY(i) {
    return { x: i % N, y: Math.floor(i / N) };
  }

  /* The tiles a drag covers: an L-shaped path for roads, a block for the rest. */
  function span(t, from, to) {
    var a = tileXY(from);
    var b = tileXY(to);
    var out = [];
    var x;
    var y;
    if (t === T.ROAD) {
      var alongX = Math.abs(b.x - a.x) >= Math.abs(b.y - a.y);
      x = a.x;
      y = a.y;
      out.push(from);
      while (alongX ? x !== b.x : y !== b.y) {
        if (alongX) x += Math.sign(b.x - x);
        else y += Math.sign(b.y - y);
        out.push(y * N + x);
      }
      while (x !== b.x || y !== b.y) {
        if (x !== b.x) x += Math.sign(b.x - x);
        else y += Math.sign(b.y - y);
        out.push(y * N + x);
      }
      return out;
    }
    for (y = Math.min(a.y, b.y); y <= Math.max(a.y, b.y); y++) {
      for (x = Math.min(a.x, b.x); x <= Math.max(a.x, b.x); x++) out.push(y * N + x);
    }
    return out;
  }

  /* 2x2 buildings hang around the pointer instead of from their corner. */
  function anchor(t, i, sx, sy) {
    if (t <= 0 || A.TYPES[t].size === 1 || i < 0) return i;
    if (sx === undefined) return i;
    var p = view.toScreen(i, 1);
    var u = (sx - p.x) / 64 + (sy - p.y) / 32;
    var v = (sy - p.y) / 32 - (sx - p.x) / 64;
    var x = i % N;
    var y = Math.floor(i / N);
    if (u < 0 && x > 0) x--;
    if (v < 0 && y > 0) y--;
    return y * N + x;
  }

  function preview(cells) {
    var s = game.town;
    var t = game.tool;
    var ghost = { t: t, wreck: t === ui.WRECK, cells: [], cost: 0, why: "", count: 0 };
    if (ghost.wreck) {
      var seen = {};
      cells.forEach(function (c) {
        var i = s.ref[c];
        if (i >= 0 && seen[i]) return;
        if (i >= 0) seen[i] = true;
        var ok = i >= 0 && s.type[i] !== T.HARBOUR;
        ghost.cells.push({ i: i >= 0 ? i : c, ok: ok, same: !ok, size: i >= 0 ? A.TYPES[s.type[i]].size : 1 });
        if (ok) {
          ghost.count++;
          ghost.cost -= sim.refundOf(s, i);
        }
      });
      if (!ghost.count) ghost.why = cells.length === 1 && s.ref[cells[0]] >= 0 ? "The harbour stays" : "Nothing to clear here";
      return ghost;
    }
    var left = s.money;
    cells.forEach(function (i) {
      var p = tileXY(i);
      var test = sim.canPlace(s, t, p.x, p.y);
      var ok = test.ok;
      var why = test.why;
      if (ok && test.cost > left) {
        ok = false;
        why = "Not enough coins for all of it";
      }
      if (ok) {
        left -= test.cost;
        ghost.cost += test.cost;
        ghost.count++;
      } else if (!test.same || cells.length === 1) {
        ghost.why = ghost.why || why;
      }
      ghost.cells.push({ i: i, ok: ok, same: test.same, size: A.TYPES[t].size });
    });
    return ghost;
  }

  function tip() {
    var t = game.tool;
    var ghost = view.ghost;
    if (!t) {
      var lens = ui.lensInfo();
      return ui.setTip(lens.id === "none" ? "" : lens.name + ": " + lens.note.charAt(0).toLowerCase() + lens.note.slice(1));
    }
    if (ghost && ghost.cells.length) {
      if (ghost.wreck) {
        var hit = ghost.cells.filter(function (c) { return c.ok; })[0];
        if (hit) return ui.setTip("Clear " + (ghost.count > 1 ? ghost.count + " things" : A.TYPES[game.town.type[hit.i]].name.toLowerCase()) + (ghost.cost ? ", get " + -ghost.cost + " back" : ""));
        return ui.setTip(ghost.why);
      }
      if (!ghost.count && ghost.why && !ghost.cells[0].same) return ui.setTip(A.TYPES[t].name + ": " + ghost.why.charAt(0).toLowerCase() + ghost.why.slice(1), true);
      if (ghost.cells.length > 1) return ui.setTip(A.TYPES[t].name + " \u00d7" + ghost.count + ": " + ghost.cost + " coins" + (ghost.why ? ". " + ghost.why : ""));
      var warn = placeWarning(t, ghost.cells[0].i);
      if (warn) return ui.setTip(A.TYPES[t].name + ", " + ghost.cost + ". " + warn);
    }
    if (t === ui.WRECK) return ui.setTip("Clear: tap one thing, or drag a block");
    var info = A.TYPES[t];
    return ui.setTip(info.name + ", " + info.cost + ". " + (info.drag ? "Tap to build, " + (coarse() ? "hold then drag for more" : "drag for more") : info.blurb));
  }

  function coarse() {
    return !!root.matchMedia && root.matchMedia("(pointer: coarse)").matches;
  }

  /* Heads-up before the coins are spent, not after. */
  function placeWarning(t, i) {
    var s = game.town;
    if (t === T.ROAD || t === T.GROVE || t === T.PARK) return "";
    var touching = sim.footprint(i, A.TYPES[t].size).some(function (c) {
      return [1, -1, N, -N].some(function (step) { return s.d.conn[c + step]; });
    });
    if (!touching) return "It will need a road here";
    if (t === T.HOME && s.d.smoke[i] >= 5) return "Smoky spot: homes here will be unhappy";
    return "";
  }

  function commit(cells) {
    var t = game.tool;
    if (!t || !cells.length) return;
    if (t === ui.WRECK) return demolish(cells);
    var result = sim.build(game.town, t, cells);
    if (!result.made.length) {
      A.audio.play("no");
      ui.setTip(A.TYPES[t].name + ": " + (result.why || "already here"), true);
      return;
    }
    result.made.slice(0, 24).forEach(function (i) { view.burst(i, "dust"); });
    view.float(result.made[result.made.length - 1], "\u2212" + result.spent, "#ffd9b0");
    A.audio.play(t === T.ROAD ? "road" : A.TYPES[t].cost >= 200 ? "grand" : "place");
    if (A.TYPES[t].size === 2) view.shake(3);
    handle(result.events);
    changed();
    if (A.TYPES[t].unique) setTool(0);
    tip();
  }

  function demolish(cells) {
    var result = sim.demolish(game.town, cells);
    if (!result.removed.length) {
      A.audio.play("no");
      return;
    }
    result.removed.slice(0, 24).forEach(function (r) { view.burst(r.i, "rubble"); });
    if (result.refund) view.float(result.removed[0].i, "+" + result.refund, "#ffe08a");
    view.shake(2);
    A.audio.play("wreck");
    if (view.selected >= 0 && !game.town.type[view.selected]) select(-1);
    changed();
  }

  function undo() {
    var result = sim.undo(game.town);
    if (!result.ok) {
      A.audio.play("no");
      ui.toast(result.why);
      return;
    }
    A.audio.play("undo");
    if (view.selected >= 0 && !game.town.type[view.selected]) select(-1);
    changed();
  }

  /* ---------- Hover and ghosts ---------- */

  function refreshHover() {
    if (gesture && gesture.mode !== "press") return;
    if (cursorMode || gesture || !mouse.inside) return;
    aim(mouse.x, mouse.y);
  }

  function aim(sx, sy) {
    var t = game.tool;
    var i = t > 0 ? view.pickTile(sx, sy) : view.pickBuilding(sx, sy);
    i = anchor(t, i, sx, sy);
    showCursor(i);
  }

  function showCursor(i) {
    if (view.hover === i && !!view.ghost === !!game.tool && !dirtyGhost()) return;
    view.hover = i;
    view.ghost = game.tool && i >= 0 ? preview([i]) : null;
    if (view.ghost) view.ghost.hour = game.town.hour + game.town.money * 0.001;
    tip();
  }

  function dirtyGhost() {
    return view.ghost && view.ghost.hour !== game.town.hour + game.town.money * 0.001;
  }

  function tap(sx, sy) {
    if (!game.tool) {
      var i = view.pickBuilding(sx, sy);
      var at = i >= 0 ? game.town.ref[i] : -1;
      ui.closePops();
      if (at >= 0 && at !== view.selected) {
        A.audio.play("click");
        select(at);
        keepClear(at);
      } else {
        select(-1);
      }
      return;
    }
    var pick = game.tool > 0 ? view.pickTile(sx, sy) : view.pickBuilding(sx, sy);
    pick = anchor(game.tool, pick, sx, sy);
    if (pick >= 0) commit([pick]);
  }

  /* Slide the map if the panel would cover the building it describes. */
  function keepClear(i) {
    var p = view.toScreen(i, 1);
    var panel = document.getElementById("inspector").getBoundingClientRect();
    if (!panel.width) return;
    var margin = 40;
    if (p.x > panel.left - margin && p.x < panel.right + margin && p.y > panel.top - margin && p.y < panel.bottom + margin) {
      if (panel.width > view.size().w * 0.8) view.panBy(0, panel.top - margin * 1.6 - p.y);
      else view.panBy(panel.left - margin * 1.6 - p.x, 0);
    }
  }

  /* ---------- Mouse and touch ---------- */

  function down(event) {
    if (!playing) return;
    A.audio.start();
    stage.focus({ preventScroll: true });
    try {
      stage.setPointerCapture(event.pointerId);
    } catch (error) {
      /* The pointer can already be gone; the gesture still works without capture. */
    }
    var touch = event.pointerType !== "mouse";
    pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
    cursorMode = false;
    if (pointers.size === 2) return startPinch();
    if (pointers.size > 2) return undefined;
    gesture = { mode: "press", id: event.pointerId, x: event.clientX, y: event.clientY, lx: event.clientX, ly: event.clientY, touch: touch, button: event.button, timer: 0, from: -1 };
    var t = game.tool;
    var draggable = t === ui.WRECK || (t > 0 && !!A.TYPES[t].drag);
    if (touch) {
      mouse.inside = false;
      if (draggable) gesture.timer = root.setTimeout(startPaint, HOLD_MS);
    } else if (event.button !== 0 || keys[" "] || !draggable) {
      gesture.pan = true;
    }
    return undefined;
  }

  function startPaint() {
    if (!gesture || gesture.mode !== "press") return;
    var i = view.pickTile(gesture.x, gesture.y);
    if (i < 0) return;
    gesture.mode = "paint";
    gesture.from = i;
    if (gesture.touch && root.navigator.vibrate) {
      try {
        root.navigator.vibrate(12);
      } catch (error) {
        /* Vibration is a nicety and may be blocked in a frame. */
      }
    }
    if (gesture.touch) A.audio.play("pick");
    stretch(gesture.lx, gesture.ly);
  }

  function stretch(sx, sy) {
    var to = view.pickTile(sx, sy);
    if (to < 0 || to === gesture.to) return;
    gesture.to = to;
    gesture.cells = span(game.tool, gesture.from, to);
    view.ghost = preview(gesture.cells);
    tip();
  }

  function startPinch() {
    if (gesture && gesture.timer) root.clearTimeout(gesture.timer);
    var p = Array.from(pointers.values());
    gesture = { mode: "pinch", x: (p[0].x + p[1].x) / 2, y: (p[0].y + p[1].y) / 2, d: Math.hypot(p[0].x - p[1].x, p[0].y - p[1].y) };
    view.ghost = null;
    tip();
  }

  function move(event) {
    var p = pointers.get(event.pointerId);
    if (event.pointerType === "mouse") {
      mouse.x = event.clientX;
      mouse.y = event.clientY;
      mouse.inside = true;
      if (!p) cursorMode = false;
    }
    if (!p || !gesture) return;
    p.x = event.clientX;
    p.y = event.clientY;
    if (gesture.mode === "pinch") {
      if (pointers.size < 2) return;
      var two = Array.from(pointers.values());
      var x = (two[0].x + two[1].x) / 2;
      var y = (two[0].y + two[1].y) / 2;
      var d = Math.hypot(two[0].x - two[1].x, two[0].y - two[1].y);
      view.panBy(x - gesture.x, y - gesture.y, true);
      if (gesture.d > 0 && d > 0) view.zoomAt(x, y, d / gesture.d, true);
      gesture.x = x;
      gesture.y = y;
      gesture.d = d;
      return;
    }
    if (event.pointerId !== gesture.id) return;
    if (gesture.mode === "press") {
      var far = Math.hypot(event.clientX - gesture.x, event.clientY - gesture.y);
      if (far > (gesture.touch ? MOVE_LIMIT.touch : MOVE_LIMIT.mouse)) {
        root.clearTimeout(gesture.timer);
        if (gesture.touch || gesture.pan) {
          gesture.mode = "pan";
          view.ghost = null;
          stage.classList.add("panning");
        } else {
          gesture.lx = event.clientX;
          gesture.ly = event.clientY;
          startPaint();
        }
      }
    }
    if (gesture.mode === "pan") view.panBy(event.clientX - gesture.lx, event.clientY - gesture.ly, true);
    if (gesture.mode === "paint") stretch(event.clientX, event.clientY);
    gesture.lx = event.clientX;
    gesture.ly = event.clientY;
  }

  function up(event) {
    if (!pointers.has(event.pointerId)) return;
    pointers.delete(event.pointerId);
    if (!gesture) return;
    if (gesture.mode === "pinch") {
      /* The finger that stays down keeps panning; it must never build. */
      if (pointers.size === 1) {
        var id = Array.from(pointers.keys())[0];
        var rest = pointers.get(id);
        gesture = { mode: "pan", id: id, touch: true, lx: rest.x, ly: rest.y, x: rest.x, y: rest.y };
      } else if (!pointers.size) {
        endGesture();
      }
      return;
    }
    if (event.pointerId !== gesture.id) return;
    var done = gesture;
    endGesture();
    if (event.type === "pointercancel") return;
    if (done.mode === "press") {
      if (done.button === 2) {
        if (game.tool) setTool(0);
        else select(-1);
      } else if (done.button === 0 && !(keys[" "] && !done.touch)) {
        tap(event.clientX, event.clientY);
      }
    } else if (done.mode === "paint" && done.cells) {
      commit(done.cells);
    }
  }

  function endGesture() {
    if (gesture && gesture.timer) root.clearTimeout(gesture.timer);
    gesture = null;
    view.ghost = null;
    view.hover = -1;
    stage.classList.remove("panning");
    if (game.tool) tip();
  }

  function cancelPaint() {
    if (gesture && gesture.mode === "paint") {
      gesture.mode = "dead";
      gesture.cells = null;
      view.ghost = null;
      tip();
      return true;
    }
    return false;
  }

  function wheel(event) {
    event.preventDefault();
    if (!playing) return;
    var delta = event.deltaY * (event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? 200 : 1);
    view.zoomAt(event.clientX, event.clientY, Math.exp(-sim.clamp(delta, -240, 240) * (event.ctrlKey ? 0.008 : 0.0016)));
  }

  /* ---------- Keyboard ---------- */

  function keydown(event) {
    var key = event.key.length === 1 ? event.key.toLowerCase() : event.key;
    var active = document.activeElement;
    var typing = active && (active.tagName === "TEXTAREA" || active.tagName === "INPUT");
    if (holds.ad) return;
    if (ui.modalOpen()) {
      if (key === "Escape") {
        ui.closeModal();
        event.preventDefault();
      }
      return;
    }
    if (typing) return;
    if (!playing) {
      if (key === "Enter" && active.tagName !== "BUTTON") document.getElementById("play").click();
      return;
    }
    if ((event.ctrlKey || event.metaKey) && key === "z") {
      undo();
      event.preventDefault();
      return;
    }
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    var onButton = active && active.tagName === "BUTTON";
    if (onButton && (key === "Enter" || key === " ")) return;
    keys[key] = true;
    if (moveCursor(key)) {
      event.preventDefault();
      return;
    }
    if (key === "Enter" || key === " ") {
      event.preventDefault();
      if (event.repeat) return;
      if (key === "Enter" || cursorMode) actAtCursor();
      return;
    }
    if (event.repeat && key !== "+" && key !== "=" && key !== "-") return;
    if (ui.useKey(key)) return;
    var size = view.size();
    switch (key) {
      case "Escape":
        if (cancelPaint()) break;
        if (ui.trayOpen()) ui.closePops();
        else if (game.tool) setTool(0);
        else if (view.selected >= 0) select(-1);
        else ui.showMenu();
        break;
      case "x":
      case "Delete":
        setTool(game.tool === ui.WRECK ? 0 : ui.WRECK);
        break;
      case "z":
      case "u":
        undo();
        break;
      case "p":
        setSpeed(game.speed ? 0 : lastSpeed);
        A.audio.play("click");
        break;
      case "[":
      case ",":
        setSpeed(game.speed - 1);
        break;
      case "]":
      case ".":
        setSpeed(game.speed + 1);
        break;
      case "+":
      case "=":
        view.zoomAt(size.w / 2, size.h / 2, 1.2);
        break;
      case "-":
      case "_":
        view.zoomAt(size.w / 2, size.h / 2, 1 / 1.2);
        break;
      case "l":
        ui.cycleLens();
        break;
      case "g":
        ui.showTown("goals");
        break;
      case "b":
        ui.showTown("budget");
        break;
      case "v":
        ui.showTown("people");
        break;
      case "h":
        view.home();
        break;
      case "m":
        toggleMute();
        ui.toast(game.meta.muted ? "Sound off" : "Sound on");
        break;
      default:
        return;
    }
  }

  function keyup(event) {
    var key = event.key.length === 1 ? event.key.toLowerCase() : event.key;
    delete keys[key];
  }

  function moveCursor(key) {
    var step = { ArrowUp: -N, ArrowDown: N, ArrowLeft: -1, ArrowRight: 1 }[key];
    if (!step) return false;
    if (!cursorMode || view.hover < 0) {
      var size = view.size();
      cursorMode = true;
      mouse.inside = false;
      var start = view.selected >= 0 ? view.selected : view.pickTile(size.w / 2, size.h / 2);
      if (start < 0) start = game.town.harbour;
      showCursor(start);
      return true;
    }
    var x = view.hover % N;
    if ((step === -1 && x < 1) || (step === 1 && x > N - 2)) return true;
    var next = view.hover + step;
    if (next < 0 || next >= N * N) return true;
    showCursor(next);
    var p = view.toScreen(next, 1);
    var box = view.size();
    var mx = box.w * 0.2;
    var my = box.h * 0.32;
    view.panBy(p.x < mx ? mx - p.x : p.x > box.w - mx ? box.w - mx - p.x : 0, p.y < my ? my - p.y : p.y > box.h - my ? box.h - my - p.y : 0);
    /* Holding Enter while moving lays a trail. */
    if (keys.Enter && (game.tool === ui.WRECK || (game.tool > 0 && A.TYPES[game.tool].drag))) actAtCursor();
    return true;
  }

  function actAtCursor() {
    if (!cursorMode || view.hover < 0) {
      moveCursor("ArrowUp");
      return;
    }
    if (game.tool) {
      commit([view.hover]);
      view.ghost = null;
      showCursor(view.hover);
    } else {
      var at = game.town.ref[view.hover];
      select(at >= 0 && at !== view.selected ? at : -1);
    }
  }

  function steer(dt) {
    if (ui.modalOpen()) return;
    var dx = (keys.a ? 1 : 0) - (keys.d ? 1 : 0);
    var dy = (keys.w ? 1 : 0) - (keys.s ? 1 : 0);
    if (dx || dy) view.panBy(dx * dt * 620, dy * dt * 620);
  }

  /* ---------- Start ---------- */

  function visibility() {
    hold("hidden", document.hidden);
    if (document.hidden) {
      keys = {};
      if (dirty) store();
    }
    lastFrame = root.performance.now();
  }

  function boot() {
    A.audio.setMuted(game.meta.muted);
    A.audio.setMusic(game.meta.music);
    view.init(stage);
    ui.init(game);
    var scene = null;
    try {
      scene = saved || A.save.decode(A.DEMO);
    } catch (error) {
      scene = game.town;
    }
    view.showBadges = false;
    view.setTown(scene);
    view.cam.tz = sim.clamp(Math.min(root.innerWidth / 900, root.innerHeight / 520), 0.62, 3);
    view.cam.ty = N * 16;
    view.snap();
    ui.showTitle(!!saved);

    document.getElementById("play").addEventListener("click", function () {
      begin(saved || game.town);
    });
    document.getElementById("fresh").addEventListener("click", function () {
      A.audio.start();
      ui.showIslands();
    });

    stage.addEventListener("pointerdown", down);
    stage.addEventListener("pointermove", move);
    stage.addEventListener("pointerup", up);
    stage.addEventListener("pointercancel", up);
    stage.addEventListener("pointerleave", function () {
      mouse.inside = false;
      if (!gesture && !cursorMode) {
        view.hover = -1;
        view.ghost = null;
      }
    });
    stage.addEventListener("wheel", wheel, { passive: false });
    root.addEventListener("contextmenu", function (event) {
      if (event.target === stage) event.preventDefault();
    });
    root.addEventListener("keydown", keydown);
    root.addEventListener("keyup", keyup);
    root.addEventListener("blur", function () { keys = {}; });
    root.addEventListener("resize", view.resize);
    document.addEventListener("visibilitychange", visibility);
    root.addEventListener("pagehide", function () { if (dirty) store(); });
    /* Browsers refuse, and report, focus taken by a frame nobody has touched. */
    if (!A.ads.embedded()) document.getElementById("play").focus({ preventScroll: true });
    root.requestAnimationFrame(frame);
  }

  boot();
})(window);
