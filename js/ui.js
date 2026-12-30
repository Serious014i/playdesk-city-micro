/* Everything in the page around the map. Reads the town, reports clicks to main.js. */
(function (root) {
  "use strict";

  var A = root.Apricotta;
  var T = A.T;
  var sim = A.sim;
  var game = null;
  var $ = function (id) { return document.getElementById(id); };

  var WRECK = -1;
  var TOOLBAR = [
    { id: "look", name: "Look", icon: "look", key: "1", tool: 0 },
    { id: "road", name: "Road", key: "2", tool: T.ROAD, pic: [T.ROAD, 0] },
    { id: "home", name: "Homes", key: "3", tool: T.HOME, pic: [T.HOME, 1] },
    { id: "shop", name: "Shops", key: "4", tool: T.SHOP, pic: [T.SHOP, 2] },
    { id: "work", name: "Works", key: "5", tool: T.WORK, pic: [T.WORK, 2] },
    { id: "power", name: "Power", key: "6", tray: [T.BREEZE, T.KILN, T.SUN], pic: [T.BREEZE, 0] },
    { id: "green", name: "Green", key: "7", tray: [T.GROVE, T.PARK, T.SQUARE], pic: [T.PARK, 0] },
    { id: "civic", name: "Civic", key: "8", tray: [T.WATCH, T.CLINIC, T.SCHOOL, T.TRAM, T.THEATRE, T.TREE], pic: [T.CLINIC, 0] },
    { id: "wreck", name: "Clear", icon: "wreck", key: "9", tool: WRECK },
    { id: "undo", name: "Undo", icon: "undo", key: "0" }
  ];

  var LENSES = [
    { id: "none", name: "Plain view", note: "Just the town" },
    { id: "growth", name: "Growth", note: "Green growing, yellow waiting, red stuck, blue finished" },
    { id: "mood", name: "Mood", note: "How happy each home is" },
    { id: "power", name: "Power", note: "Blue roads carry power, red has none" },
    { id: "smoke", name: "Smoke", note: "Where the air is bad for homes" },
    { id: "traffic", name: "Traffic", note: "Which streets are busy" }
  ];

  var openTray = null;
  var modalClose = null;
  var modalTab = null;
  var lastFocus = null;
  var issueNow = null;
  var shownGoal = -1;
  var refs = {};

  function el(tag, className, content) {
    var node = document.createElement(tag);
    if (className) node.className = className;
    [].concat(content === undefined ? [] : content).forEach(function (part) {
      node.append(part);
    });
    return node;
  }

  function icon(name) {
    var span = el("span", "ico");
    setIcon(span, name);
    return span;
  }

  function setIcon(span, name) {
    if (span.dataset.shown === name) return;
    span.dataset.shown = name;
    span.replaceChildren($("i-" + name).content.cloneNode(true));
  }

  function picture(t, lv, size) {
    var canvas = document.createElement("canvas");
    A.art.icon(canvas, t, lv || 0, size || 44);
    return canvas;
  }

  function button(label, className, onClick) {
    var node = el("button", className || "quiet", label);
    node.type = "button";
    node.addEventListener("click", function () {
      A.audio.play("click");
      onClick(node);
    });
    return node;
  }

  function coins(n) {
    return Math.floor(n).toLocaleString("en-US");
  }

  function signed(n) {
    var r = Math.round(n);
    return (r < 0 ? "\u2212" : "+") + Math.abs(r).toLocaleString("en-US");
  }

  function setText(node, text) {
    if (node.textContent !== text) node.textContent = text;
  }

  /* ---------- Setup ---------- */

  function init(g) {
    game = g;
    document.querySelectorAll("[data-icon]").forEach(function (span) { setIcon(span, span.dataset.icon); });
    buildTools();
    buildLenses();

    on("coins", function () { showTown("budget"); });
    on("folk", function () { showTown("people"); });
    on("mood", function () { showTown("people"); });
    on("demand", function () { showTown("people"); });
    on("goal", function () { showTown("goals"); });
    on("menu", function () { showMenu(); });
    on("lens", function () { toggleLenses(); });
    on("tip-close", function () { game.setTool(0); });
    on("issue", function () { followIssue(issueNow); });
    on("title-info", function () { showAbout(); });
    on("title-sound", function () { game.toggleMute(); });
    on("modal-close", closeModal);
    on("break-skip", function () { A.ads.giveUp(); });
    document.querySelectorAll("[data-speed]").forEach(function (node) {
      node.addEventListener("click", function () {
        A.audio.play("click");
        game.setSpeed(Number(node.dataset.speed));
      });
    });
    $("veil").addEventListener("pointerdown", function (event) {
      if (event.target === $("veil") && modalClose !== "locked") closeModal();
    });
    $("veil").addEventListener("keydown", trapFocus);
    /* After a mouse click the map should get the keys back, not the button. */
    $("hud").addEventListener("pointerup", function () {
      root.setTimeout(function () {
        var active = document.activeElement;
        if (active && active.closest && active.closest("#hud") && active.tagName === "BUTTON") $("stage").focus({ preventScroll: true });
      }, 0);
    });
  }

  function on(id, handler) {
    $(id).addEventListener("click", function () {
      A.audio.play("click");
      handler();
    });
  }

  function buildTools() {
    TOOLBAR.forEach(function (def) {
      var node = el("button", "tool");
      node.type = "button";
      node.dataset.tool = def.id;
      node.setAttribute("aria-label", def.name);
      node.append(def.icon ? icon(def.icon) : picture(def.pic[0], def.pic[1], 34), el("span", "name", def.name));
      node.addEventListener("click", function () { useToolbar(def); });
      $("tools").append(node);
      refs[def.id] = node;
    });
  }

  function useToolbar(def) {
    if (def.id === "undo") return game.undo();
    if (def.tray) {
      A.audio.play("click");
      return showTray(openTray === def.id ? null : def.id);
    }
    showTray(null);
    if (def.tool > 0 && !game.town.unlocked[def.tool]) return explainLock(def.tool);
    return game.setTool(game.tool === def.tool ? 0 : def.tool);
  }

  function useKey(key) {
    var def = TOOLBAR.filter(function (d) { return d.key === key; })[0];
    if (!def) return false;
    /* Pressing the same number again steps through the items in a tray. */
    if (def.tray) {
      var open = def.tray.filter(function (t) { return game.town.unlocked[t]; });
      if (!open.length) {
        explainLock(def.tray[0]);
        return true;
      }
      game.setTool(open[(open.indexOf(game.tool) + 1) % open.length]);
      showTray(def.id);
      return true;
    }
    useToolbar(def);
    return true;
  }

  function explainLock(t) {
    var g = sim.unlockGoal(t);
    A.audio.play("no");
    toast(A.TYPES[t].name + " unlocks with the goal: " + A.GOALS[g].name);
  }

  function showTray(id) {
    openTray = id;
    var tray = $("tray");
    tray.hidden = !id;
    markTools();
    if (!id) return;
    var def = TOOLBAR.filter(function (d) { return d.id === id; })[0];
    tray.replaceChildren();
    def.tray.forEach(function (t) {
      var info = A.TYPES[t];
      var open = game.town.unlocked[t];
      var node = el("button", "item" + (open ? "" : " locked") + (game.tool === t ? " on" : "") + (nudgeTool() === t ? " nudge" : ""));
      node.type = "button";
      var price = el("small", open && game.town.money < info.cost ? "poor" : "", open ? coins(info.cost) : "Goal " + (sim.unlockGoal(t) + 1));
      node.append(picture(t, 0, 44), el("b", "", info.name), price);
      if (!open) {
        var lock = icon("lock");
        lock.classList.add("lock");
        node.append(lock);
      }
      node.addEventListener("click", function () {
        if (!open) return explainLock(t);
        game.setTool(t);
        /* On short screens the open tray would hide the map. */
        showTray(root.innerHeight < 700 ? null : id);
        return undefined;
      });
      tray.append(node);
    });
  }

  function nudgeTool() {
    if (game.town.goal > 6 || game.tool) return null;
    return [T.ROAD, T.BREEZE, T.HOME, null, T.WORK, null, T.PARK][game.town.goal];
  }

  function markTools() {
    var nudge = nudgeTool();
    TOOLBAR.forEach(function (def) {
      var node = refs[def.id];
      var active = def.tray ? def.tray.indexOf(game.tool) >= 0 : def.id !== "undo" && game.tool === def.tool;
      node.classList.toggle("on", active);
      node.classList.toggle("open", openTray === def.id && !active);
      var open = def.tray ? def.tray.some(function (t) { return game.town.unlocked[t]; }) : !(def.tool > 0) || game.town.unlocked[def.tool];
      node.classList.toggle("locked", !open);
      node.classList.toggle("nudge", !!nudge && (def.tool === nudge || (!!def.tray && def.tray.indexOf(nudge) >= 0)));
      node.classList.toggle("want", !!wanted(def.tool) && !!open);
      node.title = def.name + " (" + def.key + ")";
    });
  }

  function wanted(t) {
    if (!sim.isZone(t)) return false;
    return game.town.goal > 3 && game.town.d.demand[t] > 0.3 && game.town.d.openPlots[t] === 0;
  }

  function buildLenses() {
    LENSES.forEach(function (lens) {
      var node = el("button", "", [el("b", "", lens.name), el("small", "", lens.note)]);
      node.type = "button";
      node.addEventListener("click", function () {
        A.audio.play("click");
        setLens(lens.id);
        $("lens-menu").hidden = true;
      });
      refs["lens-" + lens.id] = node;
      $("lens-menu").append(node);
    });
  }

  function toggleLenses() {
    $("lens-menu").hidden = !$("lens-menu").hidden;
    if (!$("lens-menu").hidden) game.select(-1);
  }

  function setLens(id) {
    A.view.lens = id;
    LENSES.forEach(function (lens) { refs["lens-" + lens.id].classList.toggle("on", lens.id === id); });
    $("lens").classList.toggle("on", id !== "none");
    game.tip();
  }

  function cycleLens() {
    var ids = LENSES.map(function (l) { return l.id; });
    setLens(ids[(ids.indexOf(A.view.lens) + 1) % ids.length]);
  }

  function lensInfo() {
    return LENSES.filter(function (l) { return l.id === A.view.lens; })[0];
  }

  /* ---------- HUD refresh ---------- */

  function refresh() {
    var s = game.town;
    var d = s.d;
    setText($("coins-value"), coins(s.money));
    $("coins-value").classList.toggle("minus", s.money < 0);
    setText($("coins-net"), signed(d.net));
    $("coins-net").classList.toggle("minus", d.net < 0);
    setText($("folk-value"), coins(d.pop));
    setText($("mood-value"), String(d.mood));
    setIcon($("mood-face"), d.mood >= 62 ? "happy" : d.mood >= 42 ? "fine" : "sad");
    [["home", T.HOME], ["shop", T.SHOP], ["work", T.WORK]].forEach(function (pair) {
      $("want-" + pair[0]).style.height = Math.round(Math.max(0, d.demand[pair[1]]) * 100) + "%";
    });
    refreshClock();
    refreshGoal();
    refreshIssue();
    markTools();
    if (A.view.selected >= 0) showInspector(A.view.selected);
    if (openTray) {
      var money = s.money;
      $("tray").querySelectorAll(".item:not(.locked) small").forEach(function (node) {
        node.classList.toggle("poor", money < Number(node.textContent.replace(/,/g, "")));
      });
    }
  }

  function refreshClock() {
    var hour = game.town.hour;
    setText($("day-value"), "Day " + (Math.floor(hour / 24) + 1));
    setIcon($("day-icon"), hour % 24 >= 6 && hour % 24 < 19 ? "sun" : "moon");
    document.querySelectorAll("[data-speed]").forEach(function (node) {
      var active = Number(node.dataset.speed) === game.speed;
      node.classList.toggle("on", active);
      node.setAttribute("aria-pressed", String(active));
    });
  }

  function refreshGoal() {
    var s = game.town;
    var goal = sim.currentGoal(s);
    var have = Math.max(0, Math.min(goal.need, goal.value(s)));
    setText($("goal-name"), goal.name);
    setText($("goal-hint"), goal.hint);
    setText($("goal-count"), goal.need > 1 ? coins(have) + "/" + coins(goal.need) : "");
    $("goal-fill").style.width = Math.round((have / goal.need) * 100) + "%";
    if (shownGoal >= 0 && s.goal > shownGoal) {
      $("goal").classList.remove("done");
      void $("goal").offsetWidth;
      $("goal").classList.add("done");
    }
    shownGoal = s.goal;
  }

  /* The single most useful thing to say right now: a problem, or an idea. */
  function pickIssue() {
    var s = game.town;
    var d = s.d;
    if (s.money < 0 || sim.canAskAid(s)) {
      return { kind: "warn", text: s.money < 0 ? "The coffers are empty" : "Running short of coins", tip: "Tap to ask the harbour for help.", go: function () { showRescue(); } };
    }
    if (d.net < 0 && s.money / -d.net < 5) {
      return { kind: "warn", text: "Coins run out in " + Math.max(1, Math.ceil(s.money / -d.net)) + " days", tip: "Tap to see what costs so much.", go: function () { showTown("budget"); } };
    }
    var top = sim.issues(s)[0];
    if (top && top.weight >= 90) return issueCard(top);
    var want = [T.HOME, T.SHOP, T.WORK].filter(function (t) { return wanted(t) && s.unlocked[t]; }).sort(function (a, b) { return d.demand[b] - d.demand[a]; })[0];
    if (want) {
      return {
        kind: "idea",
        text: want === T.HOME ? "Settlers need home plots" : want === T.SHOP ? "Room for more shops" : "Room for more workshops",
        tip: want === T.WORK ? "Mark some out by a road, away from homes." : "Mark some out beside a road.",
        go: function () { game.setTool(want); }
      };
    }
    if (d.spare < 2 && d.supply > 0 && s.goal > 2) {
      return { kind: "idea", text: "The power grid is full", tip: "Nothing can grow until you add a power source.", go: function () { showTray("power"); } };
    }
    if (top && top.weight >= 4 && top.n > 1) return issueCard(top);
    return null;
  }

  function issueText(issue) {
    var homes = issue.k.indexOf("m-") === 0;
    var noun = homes ? (issue.n === 1 ? "1 home" : issue.n + " homes") : issue.n === 1 ? "1 building" : issue.n + " buildings";
    return noun + (homes ? ": " : " ") + issue.text;
  }

  function issueCard(issue) {
    return { kind: issue.weight >= 90 ? "warn" : "idea", text: issueText(issue), tip: issue.tip, at: issue.at };
  }

  function refreshIssue() {
    issueNow = pickIssue();
    var chip = $("issue");
    chip.hidden = !issueNow || A.view.selected >= 0;
    if (!issueNow) return;
    setText($("issue-text"), issueNow.text);
    setText($("issue-tip"), issueNow.tip);
    setIcon($("issue-icon"), issueNow.kind);
    chip.classList.toggle("idea", issueNow.kind === "idea");
  }

  function followIssue(issue) {
    if (!issue) return;
    if (issue.go) return issue.go();
    game.setTool(0);
    game.select(issue.at, true);
    return undefined;
  }

  /* ---------- Tool tip line ---------- */

  function setTip(text, bad) {
    $("tip").hidden = !text;
    $("tip").classList.toggle("bad", !!bad);
    if (text) setText($("tip-text"), text);
    $("tip-close").hidden = !game.tool;
  }

  /* ---------- Inspector ---------- */

  function showInspector(i) {
    var panel = $("inspector");
    var s = game.town;
    if (i < 0 || !s.type[i]) {
      panel.hidden = true;
      return;
    }
    var t = s.type[i];
    var info = A.TYPES[t];
    var lv = s.lv[i];
    var zone = sim.isZone(t);
    var scroll = panel.scrollTop;
    /* Rebuild only when something shown has changed, so scrolling stays smooth. */
    var parts = zone ? zoneParts(s, i, t, lv) : otherParts(s, i, t, info);
    var stamp = JSON.stringify([i, t, lv, parts.key]);
    if (panel.dataset.stamp === stamp && !panel.hidden) return;
    panel.dataset.stamp = stamp;
    var close = button("", "round", function () { game.select(-1); });
    close.setAttribute("aria-label", "Close");
    close.append(icon("close"));
    var title = el("div", "", [
      el("h3", "", zone ? A.LEVEL_NAMES[t][lv] : info.name),
      el("small", "", zone ? (lv ? "Level " + lv + " of 5" : "Waiting for builders") : info.blurb)
    ]);
    panel.replaceChildren(el("header", "", [picture(t, zone ? Math.max(1, lv) : 0, 44), title, close]));
    parts.nodes.forEach(function (node) { panel.append(node); });
    panel.hidden = false;
    panel.scrollTop = scroll;
    $("lens-menu").hidden = true;
  }

  function zoneParts(s, i, t, lv) {
    var nodes = [];
    var checks = sim.growthChecks(s, i);
    var failing = checks.filter(function (c) { return !c.ok; });
    var state = sim.status(s, i);
    var verdict;
    if (lv >= 5 && state === "top") verdict = ["good", "As grand as it gets."];
    else if (!failing.length) verdict = ["good", lv ? "Growing into a " + A.LEVEL_NAMES[t][lv + 1].toLowerCase() + "." : "Builders are on their way."];
    else {
      var first = failing[0];
      var why = lower(first.fix || first.label);
      if (first.k === "mood") {
        var worst = sim.moodFactors(s, i).filter(function (f) { return f.fix; }).sort(function (x, y) { return x.v - y.v; })[0];
        why = "mood too low. " + (worst ? worst.label + " hurts most." : "Add parks and services nearby.");
      }
      verdict = [state === "bad" ? "bad" : "wait", (lv ? "Not growing: " : "Nothing built yet: ") + why];
    }
    nodes.push(el("p", "verdict " + (verdict[0] === "good" ? "" : verdict[0]), verdict[1]));
    if (lv) {
      var cap = A.CAP[t][lv];
      var label = t === T.HOME ? "Residents" : "Staff";
      var fill = el("i");
      fill.style.width = Math.round((s.occ[i] / cap) * 100) + "%";
      nodes.push(el("p", "sub", [el("span", "", label), el("span", "", s.occ[i] + " of " + cap)]), el("div", "meter", fill));
    }
    var factors = [];
    if (checks.length) {
      nodes.push(el("p", "sub", lv ? "To reach level " + (lv + 1) : "To get started"));
      var list = el("ul", "checks");
      checks.forEach(function (c) {
        var row = el("li", "", [icon(c.ok ? "yes" : "no"), el("span", "", c.label)]);
        if (c.fix) row.append(el("small", "", c.fix));
        list.append(row);
      });
      nodes.push(list);
    }
    if (t === T.HOME && lv) {
      factors = sim.moodFactors(s, i);
      nodes.push(el("p", "sub", [el("span", "", "Mood"), el("span", "", s.d.homeMood[i] + " of 100")]));
      nodes.push(factorList(factors));
    }
    return { nodes: nodes, key: [verdict, s.occ[i], checks, factors] };
  }

  function lower(text) {
    return text.charAt(0).toLowerCase() + text.slice(1);
  }

  function factorList(factors) {
    var list = el("ul", "factors");
    factors.slice().sort(function (a, b) { return (a.k === "base" ? -1 : b.k === "base" ? 1 : a.v - b.v); }).forEach(function (f) {
      var row = el("li", "", [el("b", f.v < 0 ? "minus" : "", signed(f.v)), el("span", "", f.label)]);
      if (f.v < 0 && f.fix) row.append(el("small", "", f.fix));
      list.append(row);
    });
    return list;
  }

  function otherParts(s, i, t, info) {
    var d = s.d;
    var nodes = [];
    var key = [];
    var active = sim.isActive(s, d, i);
    if (info.road && !d.access[i]) nodes.push(el("p", "verdict bad", "Not working: no road leads from here to the harbour."));
    else if (info.use && !d.powered[i]) nodes.push(el("p", "verdict bad", "Not working: not enough power. You make " + d.supply + " and need " + d.draw + "."));
    else if (info.road) nodes.push(el("p", "verdict", "Working well."));
    if (t === T.ROAD) {
      var linked = d.conn[i];
      nodes.push(el("p", "verdict " + (linked ? "" : "bad"), linked ? "Linked to the harbour." : "Not linked to the harbour, so it carries nothing."));
      var load = Math.round(d.load[i]);
      nodes.push(el("p", "sub", [el("span", "", "Trips a day"), el("span", "", load + (load > A.BUSY_ROAD ? " (busy)" : ""))]));
      key.push(linked, load);
    }
    if (info.supply) {
      nodes.push(el("p", "sub", [el("span", "", "Town power used"), el("span", "", d.draw + " of " + d.supply)]));
      key.push(d.draw, d.supply);
    }
    if (info.r) {
      var service = sim.SERVICES[t];
      nodes.push(el("p", "sub", [el("span", "", "Residents within " + info.r + " tiles"), el("span", "", String(d.served[service]))]));
      key.push(d.served[service]);
    }
    if (info.up) nodes.push(el("p", "sub", [el("span", "", "Upkeep a day"), el("span", "", String(info.up))]));
    if (t !== T.HARBOUR) {
      var refund = sim.refundOf(s, i);
      nodes.push(el("div", "row-buttons", button(refund ? "Clear it, get " + refund + " back" : "Clear it", "quiet", function () { game.clearSelected(); })));
      key.push(refund);
    }
    key.push(active);
    return { nodes: nodes, key: key };
  }

  /* ---------- Toasts ---------- */

  function toast(content, className, life) {
    var node = el("div", "toast " + (className || ""), content);
    var host = $("toasts");
    while (host.children.length > 2) host.firstChild.remove();
    host.append(node);
    root.setTimeout(function () {
      node.classList.add("leaving");
      root.setTimeout(function () { node.remove(); }, 320);
    }, life || 3200);
  }

  function goalToast(goal) {
    var pics = el("span", "pics");
    (goal.unlock || []).forEach(function (t) { pics.append(picture(t, sim.isZone(t) ? 2 : 0, 40)); });
    var names = (goal.unlock || []).map(function (t) { return A.TYPES[t].name; }).join(" and ");
    var text = el("span", "", [el("b", "", "Goal done: +" + coins(goal.coins) + " coins"), names ? "New: " + names : goal.name]);
    toast(goal.unlock ? [pics, text] : [text], "goal", 4600);
  }

  /* ---------- Modals ---------- */

  function openModal(title, nodes, options) {
    options = options || {};
    if ($("veil").hidden) lastFocus = document.activeElement;
    $("modal-title").textContent = title;
    $("modal-body").replaceChildren();
    nodes.forEach(function (node) { $("modal-body").append(node); });
    $("modal-body").scrollTop = 0;
    $("modal-tabs").hidden = !options.tabs;
    $("modal").classList.toggle("tabbed", !!options.tabs);
    $("modal-close").hidden = !!options.locked;
    modalClose = options.locked ? "locked" : options.onClose || null;
    modalTab = options.tab || null;
    $("veil").hidden = false;
    $("lens-menu").hidden = true;
    game.hold("modal", true);
    var first = $("modal-body").querySelector("[data-first]") || $("modal-close");
    first.focus({ preventScroll: true });
  }

  function closeModal() {
    if ($("veil").hidden) return;
    var after = modalClose;
    modalClose = null;
    modalTab = null;
    $("veil").hidden = true;
    game.hold("modal", false);
    if (lastFocus && lastFocus.isConnected && lastFocus.offsetParent) lastFocus.focus({ preventScroll: true });
    else $("stage").focus({ preventScroll: true });
    if (typeof after === "function") after();
  }

  function trapFocus(event) {
    if (event.key !== "Tab") return;
    var items = Array.prototype.filter.call($("modal").querySelectorAll("button, textarea, input"), function (node) {
      return !node.disabled && node.offsetParent;
    });
    if (!items.length) return;
    var first = items[0];
    var last = items[items.length - 1];
    if (event.shiftKey && document.activeElement === first) {
      last.focus();
      event.preventDefault();
    } else if (!event.shiftKey && document.activeElement === last) {
      first.focus();
      event.preventDefault();
    }
  }

  var TABS = [
    { id: "budget", name: "Budget", title: "Budget", fill: budgetTab },
    { id: "people", name: "People", title: "People and mood", fill: peopleTab },
    { id: "goals", name: "Goals", title: "Goals", fill: goalsTab },
    { id: "save", name: "Save", title: "Save your town", fill: saveTab }
  ];

  function showTown(id) {
    var tab = TABS.filter(function (t) { return t.id === id; })[0];
    openModal(tab.title, tab.fill(), { tabs: true, tab: id });
    $("modal-tabs").replaceChildren();
    TABS.forEach(function (t) {
      var node = button(t.name, t.id === id ? "on" : "", function () { showTown(t.id); });
      $("modal-tabs").append(node);
    });
  }

  function ledger(rows) {
    var grid = el("div", "ledger");
    rows.forEach(function (row) {
      var strong = row[2] ? "total " : "";
      grid.append(el("span", strong, row[0]), el("b", strong + (row[1] < 0 ? "minus" : ""), signed(row[1])));
    });
    return grid;
  }

  function budgetTab() {
    var s = game.town;
    var b = s.d.budget;
    var nodes = [];
    if (sim.canAskAid(s)) {
      nodes.push(el("div", "note", ["The harbour can bail you out. ", button("Ask for help", "solid hot", function () { showRescue(); })]));
    }
    var rows = [["Tax from residents", b.homes], ["Tax from shops", b.shops], ["Tax from workshops", b.works], ["Harbour grant", b.stipend]].filter(function (r) { return r[1]; });
    Object.keys(b.lines).map(function (t) { return [Number(t), b.lines[t]]; }).sort(function (a, c) { return c[1] - a[1]; }).forEach(function (line) {
      var count = s.d.counts[line[0]];
      rows.push([A.TYPES[line[0]].name + (count > 1 ? " \u00d7" + count : ""), -line[1]]);
    });
    if (b.staff >= 0.5) rows.push(["Town staff (rises with size)", -b.staff]);
    rows.push(["Each day", s.d.net, true]);
    var book = ledger(rows);
    var value = el("b", "", s.tax + "%");
    var slider = document.createElement("input");
    slider.type = "range";
    slider.min = "4";
    slider.max = "18";
    slider.value = String(s.tax);
    slider.setAttribute("aria-label", "Tax rate");
    var remark = el("p", "", taxRemark(s.tax));
    slider.addEventListener("input", function () {
      sim.setTax(s, Number(slider.value));
      value.textContent = s.tax + "%";
      remark.textContent = taxRemark(s.tax);
      var fresh = budgetTab();
      var next = fresh.filter(function (n) { return n.classList.contains("ledger"); })[0];
      book.replaceWith(next);
      book = next;
      game.changed();
    });
    var tax = el("label", "tax", [el("span", "", "Tax"), slider, value]);
    nodes.push(el("p", "lead", "You have " + coins(s.money) + " coins."), tax, remark, book);
    if (A.ads.embedded()) {
      var ready = s.festHours <= 0;
      nodes.push(el("h3", "", "Harbour festival"));
      nodes.push(el("p", "", ready ? "Watch a short sponsor break to earn " + coins(sim.festivalPrize(s)) + " coins and two cheerful days." : "The festival is on! You can host another in " + Math.ceil(s.festHours / 24) + (s.festHours > 24 ? " days." : " day.")));
      var fest = button("Host a festival", "solid", function () { game.sponsor("festival"); });
      fest.disabled = !ready;
      nodes.push(fest);
    }
    return nodes;
  }

  function taxRemark(tax) {
    var effect = Math.round((10 - tax) * (tax > 10 ? 2.2 : 1.4));
    if (tax === 10) return "10% is fair. Nobody minds.";
    return tax > 10 ? "More coins, but every home loses " + -effect + " mood." : "Fewer coins, but every home gains " + effect + " mood.";
  }

  function peopleTab() {
    var s = game.town;
    var d = s.d;
    var nodes = [];
    nodes.push(el("div", "score", [
      cell(coins(d.pop), "residents"), cell(String(d.mood), "mood"), cell(coins(d.jobs), "jobs")
    ]));
    if (d.pop) nodes.push(el("p", "", d.jobless > 0 ? d.jobless + " people cannot find work." : d.staffing < 0.95 ? "There are more jobs than workers: homes are wanted." : "Everyone who wants a job has one."));
    nodes.push(el("h3", "", "What the town wants"));
    var want = el("div", "ledger");
    [[T.HOME, "Homes"], [T.SHOP, "Shops"], [T.WORK, "Workshops"]].forEach(function (row) {
      var v = d.demand[row[0]];
      var open = d.openPlots[row[0]];
      var text = v > 0.5 ? "Many more" : v > 0.15 ? "Some more" : v > 0.02 ? "A few more" : "Enough for now";
      want.append(el("span", "", row[1] + (open ? " (" + open + " empty)" : "")), el("b", v > 0.02 ? "" : "minus", text));
    });
    nodes.push(want);
    nodes.push(el("h3", "", "What bothers people"));
    var list = sim.issues(s).slice(0, 7);
    if (!list.length) nodes.push(el("p", "", d.pop ? "Nothing at all. Well done!" : "Nobody lives here yet."));
    list.forEach(function (issue) {
      var row = el("div", "issue-row", [
        el("span", "", [el("b", "", issueText(issue)), el("small", "", issue.tip)]),
        button("Show me", "quiet", function () {
          closeModal();
          game.setTool(0);
          game.select(issue.at, true);
        })
      ]);
      nodes.push(row);
    });
    return nodes;
  }

  function cell(value, label) {
    return el("div", "", [el("b", "", value), el("small", "", label)]);
  }

  function goalsTab() {
    var s = game.town;
    var nodes = [];
    var rows = A.GOALS.map(function (goal, n) { return { goal: goal, n: n }; });
    if (s.goal >= A.GOALS.length) rows.push({ goal: sim.currentGoal(s), n: s.goal });
    nodes.push(el("p", "", Math.min(s.goal, A.GOALS.length) + " of " + A.GOALS.length + " done. Goals pay coins and unlock new buildings."));
    rows.sort(function (a, b) { return rank(a) - rank(b) || a.n - b.n; });
    function rank(r) { return r.n === s.goal ? 0 : r.n > s.goal ? 1 : 2; }
    rows.forEach(function (r) {
      var goal = r.goal;
      var done = r.n < s.goal;
      var now = r.n === s.goal;
      var names = (goal.unlock || []).map(function (t) { return A.TYPES[t].name; }).join(", ");
      var detail = now ? goal.hint + (names ? " Unlocks: " + names + "." : "") : names ? "Unlocks: " + names : "+" + goal.coins + " coins";
      var have = Math.max(0, Math.min(goal.need, goal.value(s)));
      nodes.push(el("div", "goal-row" + (now ? " now" : done ? "" : " later"), [
        icon(done ? "yes" : now ? "flag" : "lock"),
        el("span", "", [el("b", "", goal.name), el("small", "", detail)]),
        el("b", "", now ? (goal.need > 1 ? coins(have) + "/" + coins(goal.need) : "") : "")
      ]));
    });
    return nodes;
  }

  function saveTab() {
    var nodes = [];
    var saved = game.store();
    var keeps = saved && A.save.isPersistent();
    nodes.push(el("p", keeps ? "" : "note", keeps
      ? "Your town saves by itself in this browser. A code lets you keep a copy or move it to another device."
      : "This page can only remember your town until it closes. Keep the code below to come back to it later."));
    nodes.push(el("h3", "", "Your town as a code"));
    var out = document.createElement("textarea");
    out.readOnly = true;
    out.value = A.save.encode(game.town);
    out.id = "save-code";
    out.setAttribute("aria-label", "Save code");
    out.spellcheck = false;
    out.addEventListener("focus", function () { out.select(); });
    var said = el("p", "feedback");
    var copy = button("Copy code", "solid", function () {
      out.focus();
      out.select();
      out.setSelectionRange(0, out.value.length);
      var copied = false;
      try {
        copied = document.execCommand("copy");
      } catch (error) {
        copied = false;
      }
      said.className = "feedback good";
      said.textContent = copied ? "Copied. Paste it somewhere safe." : "Selected. Copy it with Ctrl+C, or hold and choose Copy.";
    });
    nodes.push(out, el("div", "row-buttons", copy), said);

    nodes.push(el("h3", "", "Load a town from a code"));
    var into = document.createElement("textarea");
    into.id = "load-code";
    into.placeholder = "Paste a code that starts with APRI1";
    into.setAttribute("aria-label", "Code to load");
    into.spellcheck = false;
    var answer = el("p", "feedback");
    var load = button("Load this town", "solid", function () {
      answer.className = "feedback bad";
      if (!into.value.trim()) {
        answer.textContent = "Paste a code first.";
        return;
      }
      try {
        var town = A.save.decode(into.value);
        closeModal();
        game.adopt(town);
        toast("Welcome back! Day " + (Math.floor(town.hour / 24) + 1) + ", " + coins(town.d.pop) + " residents.");
      } catch (error) {
        answer.textContent = error.message + " Your town is unchanged.";
        A.audio.play("no");
      }
    });
    nodes.push(into, el("div", "row-buttons", load), answer, el("p", "", "Loading replaces the town you are playing now."));
    return nodes;
  }

  function showMenu() {
    var s = game.town;
    var grid = el("div", "menu-grid");
    var resume = button("Back to town", "solid wide", closeModal);
    resume.dataset.first = "1";
    grid.append(
      resume,
      button("How to play", "quiet", showHelp),
      button("Save or load", "quiet", function () { showTown("save"); }),
      button("Sound: " + (game.meta.muted ? "off" : "on"), "quiet", function (node) {
        game.toggleMute();
        node.textContent = "Sound: " + (game.meta.muted ? "off" : "on");
      }),
      button("Music: " + (game.meta.music ? "on" : "off"), "quiet", function (node) {
        game.toggleMusic();
        node.textContent = "Music: " + (game.meta.music ? "on" : "off");
      }),
      button("New town", "quiet", showIslands),
      button("About", "quiet", showAbout)
    );
    openModal("Paused", [
      el("p", "", A.ISLANDS[s.island].name + " island, day " + (Math.floor(s.hour / 24) + 1) + ". Best town: " + coins(game.meta.best) + " residents. Longest run of happy days: " + game.meta.streak + "."),
      grid
    ]);
  }

  function showHelp() {
    var how = el("div", "how");
    [
      [T.ROAD, 0, "Build roads from the harbour. They bring settlers and carry power."],
      [T.BREEZE, 0, "Put a power source beside a road."],
      [T.HOME, 2, "Mark out homes, shops and workshops along the road. They build and grow by themselves."],
      [T.WORK, 2, "Workshops smoke. Keep them away from homes, or plant trees between."],
      [T.PARK, 0, "Parks, clinics and schools lift the mood and unlock taller buildings."]
    ].forEach(function (row) { how.append(picture(row[0], row[1], 46), el("span", "", row[2])); });
    var keys = el("div", "keys");
    [
      ["Drag", "Move the map. With a building tool, right-drag or hold Space."],
      ["Wheel", "Zoom. On touch, pinch."],
      ["Tap or click", "Build, or look at a building to see why it is not growing."],
      ["Drag a tool", "Build a whole line or block. On touch, hold first, then drag."],
      ["Arrows, Enter", "Move the tile cursor and build. WASD moves the map."],
      ["1 to 0", "Pick a tool. Z undoes, Esc puts the tool away."],
      ["P, [ ]", "Pause, slower, faster."],
      ["L, G, B, M", "Lenses, goals, budget, sound."]
    ].forEach(function (row) { keys.append(el("span", "", el("kbd", "", row[0])), el("span", "", row[1])); });
    openModal("How to play", [
      how,
      el("p", "note", "Stuck? Tap any building. It lists exactly what it is waiting for. If the coins run out, the harbour always helps."),
      el("h3", "", "Controls"),
      keys
    ], { onClose: null });
  }

  function showAbout() {
    openModal("About Apricotta", [
      el("p", "lead", "A small island city about roads, neighbours and one very big apricot tree."),
      el("p", "", "Apricotta is an original game. Its code, drawings, sounds, music and text were all made for it. Every picture is drawn and every sound is played by the game itself, with no outside files."),
      el("p", "", "Copyright (c) 2026 Serious014i. All rights reserved."),
      el("p", "", "The game stores your town in this browser only. It collects nothing.")
    ]);
  }

  function showIslands() {
    var picks = el("div", "islands");
    A.ISLANDS.forEach(function (island, n) {
      var seed = 1 + Math.floor(Math.random() * 1e6);
      var map = document.createElement("canvas");
      drawMap(map, seed, n);
      var node = button("", "", function () {
        closeModal();
        game.startNew(seed, n);
      });
      node.append(map, el("b", "", island.name), el("small", "", island.note));
      picks.append(node);
    });
    var nodes = [el("p", "", "Pick an island. Every start is a little different.")];
    if (game.town.d.pop > 0 || game.town.goal > 0) {
      nodes.push(el("p", "note", "This replaces your current town. To keep it, copy its code first."));
    }
    nodes.push(picks);
    if (game.town.goal > 0) nodes.push(el("div", "row-buttons", button("Copy my town's code first", "quiet", function () { showTown("save"); })));
    openModal("New town", nodes);
  }

  function drawMap(canvas, seed, island) {
    var town = sim.create(seed, island);
    canvas.width = 224;
    canvas.height = 112;
    var c = canvas.getContext("2d");
    var N = A.N;
    for (var i = 0; i < N * N; i++) {
      if (!town.land[i]) continue;
      var x = i % N;
      var y = Math.floor(i / N);
      c.fillStyle = town.type[i] === T.GROVE ? "#5fae62" : town.land[i] === 2 ? "#f2dba6" : "#a3d076";
      if (i === town.harbour) c.fillStyle = "#e4574f";
      c.beginPath();
      c.moveTo(112 + (x - y) * 4, (x + y) * 2);
      c.lineTo(116.5 + (x - y) * 4, 2 + (x + y) * 2);
      c.lineTo(112 + (x - y) * 4, 4.5 + (x + y) * 2);
      c.lineTo(107.5 + (x - y) * 4, 2 + (x + y) * 2);
      c.fill();
    }
  }

  /* Bankruptcy. Never final: every button leads back to a working town. */
  function showRescue() {
    var s = game.town;
    var d = s.d;
    var b = d.budget;
    var nodes = [];
    nodes.push(el("p", "lead", s.money < 0 ? "Your town owes " + coins(-s.money) + " coins and cannot build." : "You have " + coins(s.money) + " coins and hardly any income."));
    var cause = "";
    if (d.net < 0) {
      var big = Object.keys(b.lines).sort(function (x, y) { return b.lines[y] - b.lines[x]; })[0];
      var most = "";
      if (big && b.lines[big] >= b.staff) most = A.TYPES[big].name.toLowerCase() + " at " + coins(b.lines[big]);
      else if (b.staff >= 1) most = "town staff at " + coins(b.staff);
      cause = "You spend " + coins(b.upkeep) + " a day and earn " + coins(b.income) + "." + (most ? " The biggest cost is " + most + " a day." : "");
    } else if (s.money < 0) {
      cause = "You earn " + coins(d.net) + " a day, so waiting also works.";
    }
    if (cause) nodes.push(el("p", "", cause));
    nodes.push(el("p", "note", "The harbour will clear the debt, put you at " + A.AID_TARGET + " coins and pay half your upkeep for 3 days. People grumble a little (\u22124 mood) until then."));
    var row = el("div", "row-buttons sticky");
    var accept = button("Accept help", "solid hot", function () {
      game.rescue(0);
      closeModal();
    });
    accept.dataset.first = "1";
    row.append(accept);
    if (A.ads.embedded()) row.append(button("Watch a sponsor for " + A.AID_TARGET * 2, "solid", function () { game.sponsor("rescue"); }));
    row.append(button("I'll fix it myself", "quiet", closeModal), button("Start a new town", "quiet", showIslands));
    nodes.push(row);
    nodes.push(el("p", "", "To fix it yourself: raise tax in the budget, clear a costly building for half its price, or fill empty homes. Help stays on offer."));
    openModal("The coffers are empty", nodes);
  }

  function showWin() {
    var s = game.town;
    var go = button("Keep growing", "solid hot", closeModal);
    go.dataset.first = "1";
    openModal("Apricotta Day!", [
      el("p", "lead", "A thousand islanders dance under the Great Apricot Tree. You did it!"),
      el("div", "score", [
        cell(coins(s.d.pop), "residents"), cell(String(s.d.mood), "mood"), cell(String(Math.floor(s.hour / 24) + 1), "days"),
        cell(coins(s.d.levels[T.HOME][5] + s.d.levels[T.SHOP][5] + s.d.levels[T.WORK][5]), "level 5s"), cell(String(s.bestStreak), "happy days in a row"), cell(String(s.aids), "rescues")
      ]),
      el("p", "", "The town is yours to keep growing, with a new goal every 150 residents. Or try another island."),
      el("div", "row-buttons sticky", [go, button("Try another island", "quiet", showIslands)])
    ]);
  }

  /* ---------- Title and ad break ---------- */

  function showTitle(hasTown) {
    $("play").textContent = hasTown ? "Continue" : "Play";
    $("fresh").hidden = !hasTown;
    var best = game.meta.best;
    $("title-best").textContent = best ? "Best town: " + coins(best) + " residents" : "";
    refreshSound();
  }

  function leaveTitle() {
    $("title").classList.add("leaving");
    $("hud").hidden = false;
    $("hud").classList.add("fading");
    root.requestAnimationFrame(function () {
      root.requestAnimationFrame(function () { $("hud").classList.remove("fading"); });
    });
    root.setTimeout(function () { $("title").hidden = true; }, 600);
  }

  function refreshSound() {
    var node = $("title-sound");
    node.replaceChildren(icon(game.meta.muted ? "mute" : "sound"));
    node.setAttribute("aria-label", game.meta.muted ? "Sound is off" : "Sound is on");
  }

  function showBreak(open) {
    $("break").hidden = !open;
    $("break-skip").hidden = true;
    if (open) {
      root.setTimeout(function () {
        if (!$("break").hidden) $("break-skip").hidden = false;
      }, 6000);
    }
  }

  A.ui = {
    WRECK: WRECK,
    init: init,
    refresh: refresh,
    refreshClock: refreshClock,
    refreshSound: refreshSound,
    useKey: useKey,
    showTray: showTray,
    trayOpen: function () { return !!openTray || !$("lens-menu").hidden; },
    closePops: function () {
      showTray(null);
      $("lens-menu").hidden = true;
    },
    setLens: setLens,
    cycleLens: cycleLens,
    lensInfo: lensInfo,
    setTip: setTip,
    showInspector: showInspector,
    toast: toast,
    goalToast: goalToast,
    showTown: showTown,
    showMenu: showMenu,
    showIslands: showIslands,
    showRescue: showRescue,
    showWin: showWin,
    showTitle: showTitle,
    leaveTitle: leaveTitle,
    showBreak: showBreak,
    closeModal: closeModal,
    modalOpen: function () { return !$("veil").hidden; },
    modalTab: function () { return modalTab; }
  };
})(window);
