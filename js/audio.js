/* Synthesised sound: short effects and a slow, generative tune. */
(function (root) {
  "use strict";

  var A = root.Apricotta;
  var ctx = null;
  var master = null;
  var fxBus = null;
  var tuneBus = null;
  var muted = false;
  var music = true;
  var held = false;
  var timer = 0;
  var nextBeat = 0;
  var beat = 0;
  var night = 0;
  var last = {};

  /* Two gentle four-chord loops, in semitones from A2. */
  var CHORDS = [
    [0, 7, 12, 16, 19],
    [5, 12, 17, 21, 24],
    [9, 16, 21, 24, 28],
    [7, 14, 19, 23, 26]
  ];

  function start() {
    if (!ctx) {
      var Context = root.AudioContext || root.webkitAudioContext;
      if (!Context) return;
      try {
        ctx = new Context();
      } catch (error) {
        return;
      }
      master = ctx.createGain();
      master.gain.value = 0;
      var limiter = ctx.createDynamicsCompressor();
      master.connect(limiter);
      limiter.connect(ctx.destination);
      fxBus = ctx.createGain();
      fxBus.gain.value = 0.5;
      fxBus.connect(master);
      tuneBus = ctx.createGain();
      tuneBus.gain.value = 0.16;
      var soft = ctx.createBiquadFilter();
      soft.type = "lowpass";
      soft.frequency.value = 1700;
      tuneBus.connect(soft);
      soft.connect(master);
      nextBeat = ctx.currentTime + 0.4;
      timer = root.setInterval(schedule, 200);
    }
    apply();
  }

  function apply() {
    if (!ctx) return;
    var quiet = muted || held;
    if (!quiet && ctx.state === "suspended") ctx.resume();
    master.gain.cancelScheduledValues(ctx.currentTime);
    master.gain.setTargetAtTime(quiet ? 0 : 0.9, ctx.currentTime, 0.05);
    if (held && ctx.state === "running") {
      root.setTimeout(function () {
        if (held && ctx.state === "running") ctx.suspend();
      }, 200);
    }
  }

  function tone(freq, at, length, volume, type, bus, slide) {
    var osc = ctx.createOscillator();
    var gain = ctx.createGain();
    osc.type = type || "sine";
    osc.frequency.setValueAtTime(freq, at);
    if (slide) osc.frequency.exponentialRampToValueAtTime(Math.max(30, freq * slide), at + length);
    gain.gain.setValueAtTime(0.0001, at);
    gain.gain.exponentialRampToValueAtTime(volume, at + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, at + length);
    osc.connect(gain);
    gain.connect(bus || fxBus);
    osc.start(at);
    osc.stop(at + length + 0.05);
  }

  function noise(at, length, volume, freq) {
    var frames = Math.floor(ctx.sampleRate * length);
    var buffer = ctx.createBuffer(1, frames, ctx.sampleRate);
    var data = buffer.getChannelData(0);
    for (var i = 0; i < frames; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / frames);
    var source = ctx.createBufferSource();
    source.buffer = buffer;
    var filter = ctx.createBiquadFilter();
    filter.type = "lowpass";
    filter.frequency.value = freq;
    var gain = ctx.createGain();
    gain.gain.value = volume;
    source.connect(filter);
    filter.connect(gain);
    gain.connect(fxBus);
    source.start(at);
  }

  function note(semi) {
    return 110 * Math.pow(2, semi / 12);
  }

  function schedule() {
    if (!ctx || ctx.state !== "running") return;
    if (nextBeat < ctx.currentTime - 1) nextBeat = ctx.currentTime + 0.1;
    while (nextBeat < ctx.currentTime + 0.5) {
      if (music && !muted && !held) playBeat(nextBeat);
      nextBeat += 0.42;
      beat++;
    }
  }

  function playBeat(at) {
    var bar = Math.floor(beat / 8);
    var step = beat % 8;
    var chord = CHORDS[bar % 4];
    if (step === 0) {
      tone(note(chord[0]), at, 3.4, 0.5, "sine", tuneBus);
      tone(note(chord[1]), at, 3.2, 0.2, "triangle", tuneBus);
    }
    var density = night > 0.5 ? 0.38 : 0.62;
    if (Math.random() < (step % 2 ? density * 0.6 : density)) {
      var semi = chord[1 + Math.floor(Math.random() * 4)] + 12;
      tone(note(semi), at, 1.1, 0.26, "triangle", tuneBus);
      tone(note(semi + 12), at, 0.5, 0.07, "sine", tuneBus);
    }
  }

  var FX = {
    click: function (t) { tone(620, t, 0.07, 0.18, "triangle"); },
    pick: function (t) { tone(520, t, 0.08, 0.2, "triangle"); tone(780, t + 0.05, 0.1, 0.16, "triangle"); },
    road: function (t) { noise(t, 0.09, 0.4, 900); tone(190, t, 0.1, 0.24, "sine", null, 0.7); },
    place: function (t) { tone(260, t, 0.13, 0.36, "sine", null, 0.6); tone(660, t + 0.04, 0.14, 0.18, "triangle"); },
    grand: function (t) {
      noise(t, 0.25, 0.4, 500);
      [0, 4, 7, 12].forEach(function (s, k) { tone(note(24 + s), t + k * 0.07, 0.4, 0.2, "triangle"); });
    },
    wreck: function (t) { noise(t, 0.32, 0.7, 620); tone(130, t, 0.26, 0.4, "sine", null, 0.45); },
    undo: function (t) { tone(560, t, 0.08, 0.18, "triangle"); tone(420, t + 0.06, 0.1, 0.18, "triangle"); },
    no: function (t) { tone(200, t, 0.12, 0.26, "square", null, 0.8); },
    grow: function (t) { tone(note(31), t, 0.16, 0.13, "triangle"); tone(note(38), t + 0.07, 0.24, 0.12, "triangle"); },
    coin: function (t) { tone(990, t, 0.08, 0.14, "triangle"); tone(1320, t + 0.06, 0.2, 0.13, "triangle"); },
    warn: function (t) { tone(440, t, 0.16, 0.22, "triangle"); tone(330, t + 0.15, 0.26, 0.22, "triangle"); },
    goal: function (t) {
      [0, 4, 7, 12, 16].forEach(function (s, k) { tone(note(24 + s), t + k * 0.09, 0.45, 0.24, "triangle"); });
    },
    win: function (t) {
      [0, 4, 7, 12, 7, 12, 16, 19, 24].forEach(function (s, k) { tone(note(24 + s), t + k * 0.13, 0.7, 0.26, "triangle"); });
    }
  };

  function play(name) {
    if (!ctx || muted || held || ctx.state !== "running") return;
    var now = ctx.currentTime;
    /* A fast drag or a growth spurt should not stack into noise. */
    if (last[name] && now - last[name] < 0.07) return;
    last[name] = now;
    FX[name](now);
  }

  A.audio = {
    start: start,
    play: play,
    setMuted: function (value) { muted = value; apply(); },
    setMusic: function (value) { music = value; },
    hold: function (value) { held = value; apply(); },
    setNight: function (value) { night = value; },
    state: function () { return { ready: !!ctx, muted: muted, held: held, running: !!ctx && ctx.state === "running", timer: timer }; }
  };
})(window);
