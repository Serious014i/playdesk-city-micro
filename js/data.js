/* Catalogue, balance numbers and goals. No DOM here: the sim also runs in Node. */
(function (root) {
  "use strict";

  var A = (root.Apricotta = root.Apricotta || {});

  A.N = 28;
  A.HOUR_SECONDS = 2.5;

  var T = {
    NONE: 0,
    ROAD: 1,
    HOME: 2,
    SHOP: 3,
    WORK: 4,
    GROVE: 5,
    PARK: 6,
    BREEZE: 7,
    KILN: 8,
    SUN: 9,
    CLINIC: 10,
    SCHOOL: 11,
    WATCH: 12,
    SQUARE: 13,
    TRAM: 14,
    THEATRE: 15,
    TREE: 16,
    HARBOUR: 17
  };
  A.T = T;

  /* size: footprint edge. use: power draw. up: daily upkeep. r: reach in tiles. */
  A.TYPES = [];
  A.TYPES[T.ROAD] = { key: "road", name: "Road", cost: 10, up: 0.25, size: 1, drag: "path", blurb: "Links buildings to the harbour and carries power." };
  A.TYPES[T.HOME] = { key: "home", name: "Homes", cost: 20, up: 0, size: 1, drag: "area", zone: "R", blurb: "A plot where residents settle." };
  A.TYPES[T.SHOP] = { key: "shop", name: "Shops", cost: 25, up: 0, size: 1, drag: "area", zone: "C", blurb: "Clean jobs. Residents like one within 5 tiles." };
  A.TYPES[T.WORK] = { key: "work", name: "Workshops", cost: 25, up: 0, size: 1, drag: "area", zone: "I", blurb: "Plenty of jobs, but smoky. Keep away from homes." };
  A.TYPES[T.GROVE] = { key: "grove", name: "Trees", cost: 8, up: 0, size: 1, drag: "area", blurb: "Soaks up smoke next door. No upkeep." };
  A.TYPES[T.PARK] = { key: "park", name: "Park", cost: 60, up: 3, size: 1, r: 3, blurb: "Homes nearby are happier. Needed for level 3." };
  A.TYPES[T.BREEZE] = { key: "breeze", name: "Breeze tower", cost: 140, up: 5, size: 1, supply: 24, road: true, blurb: "24 clean power. Must touch a road." };
  A.TYPES[T.KILN] = { key: "kiln", name: "Kiln plant", cost: 480, up: 22, size: 2, supply: 140, road: true, blurb: "140 power, but very smoky." };
  A.TYPES[T.SUN] = { key: "sun", name: "Sun garden", cost: 900, up: 14, size: 2, supply: 130, road: true, blurb: "130 clean power." };
  A.TYPES[T.CLINIC] = { key: "clinic", name: "Clinic", cost: 280, up: 16, size: 1, r: 6, use: 3, road: true, blurb: "Homes in reach feel cared for. Needed for level 4." };
  A.TYPES[T.SCHOOL] = { key: "school", name: "School", cost: 420, up: 22, size: 2, r: 7, use: 4, road: true, blurb: "Lifts homes and trains workshop staff." };
  A.TYPES[T.WATCH] = { key: "watch", name: "Watch house", cost: 240, up: 14, size: 1, r: 6, use: 2, road: true, blurb: "Keeps the area safe from fire." };
  A.TYPES[T.SQUARE] = { key: "square", name: "Fountain square", cost: 200, up: 7, size: 1, r: 4, use: 1, road: true, blurb: "Draws shoppers and cheers up homes." };
  A.TYPES[T.TRAM] = { key: "tram", name: "Tram stop", cost: 260, up: 10, size: 1, r: 4, use: 2, road: true, blurb: "Halves traffic on the streets around it." };
  A.TYPES[T.THEATRE] = { key: "theatre", name: "Theatre", cost: 1200, up: 38, size: 2, r: 8, use: 7, road: true, blurb: "Culture for the finest buildings, level 5." };
  A.TYPES[T.TREE] = { key: "tree", name: "Great Apricot Tree", cost: 3500, up: 20, size: 2, use: 5, road: true, unique: true, blurb: "The heart of the island. Everyone is happier." };
  A.TYPES[T.HARBOUR] = { key: "harbour", name: "Harbour", cost: 0, up: 0, size: 1, blurb: "Settlers arrive here. Roads must lead back to it." };

  A.CAP = {};
  A.CAP[T.HOME] = [0, 4, 9, 18, 32, 50];
  A.CAP[T.SHOP] = [0, 3, 7, 13, 22, 34];
  A.CAP[T.WORK] = [0, 4, 9, 16, 26, 40];

  A.USE = {};
  A.USE[T.HOME] = [1, 1, 2, 3, 5, 7];
  A.USE[T.SHOP] = [1, 1, 2, 4, 6, 9];
  A.USE[T.WORK] = [1, 2, 3, 5, 8, 11];

  A.LEVEL_NAMES = {};
  A.LEVEL_NAMES[T.HOME] = ["Home plot", "Cottage", "Family house", "Townhouse", "Terrace block", "Garden tower"];
  A.LEVEL_NAMES[T.SHOP] = ["Shop plot", "Market stall", "Corner shop", "Arcade", "Market hall", "Trade house"];
  A.LEVEL_NAMES[T.WORK] = ["Workshop plot", "Work shed", "Workshop", "Mill", "Factory", "Grand works"];

  A.MOOD_NEEDED = [0, 0, 48, 56, 64, 74];
  A.BRIDGE_COST = 40;
  A.START_MONEY = 650;
  A.WORKER_SHARE = 0.55;
  A.STIPEND = 24;
  A.AID_TARGET = 500;
  A.DEBT_FLOOR = -400;
  A.BUSY_ROAD = 90;

  A.ISLANDS = [
    { name: "Kernel", note: "One broad island. A gentle start." },
    { name: "Crescent", note: "Curls around a bay. Shape your streets." },
    { name: "Twin Pips", note: "Two islets. Build a bridge to grow." }
  ];

  A.START_UNLOCKS = [T.ROAD, T.HOME, T.BREEZE];

  /* value(s) returns progress toward need. */
  A.GOALS = [
    {
      name: "Lay 5 roads from the harbour",
      hint: "Pick Road, then drag inland from the wooden pier.",
      need: 5,
      value: function (s) { return s.d.linkedRoads; },
      coins: 40
    },
    {
      name: "Raise a breeze tower",
      hint: "Power, then Breeze tower. Put it beside your road: roads carry power.",
      need: 1,
      value: function (s) { return s.d.supply > 0 ? 1 : 0; },
      coins: 60
    },
    {
      name: "Mark out 4 home plots",
      hint: "Pick Homes and place plots touching the road.",
      need: 4,
      value: function (s) { return s.d.linked[T.HOME]; },
      coins: 60
    },
    {
      name: "Welcome 12 residents",
      hint: "Plots with a road and power grow by themselves. Speed up time if you like.",
      need: 12,
      value: function (s) { return s.d.pop; },
      coins: 120,
      unlock: [T.SHOP, T.WORK]
    },
    {
      name: "Create 14 jobs",
      hint: "Mark out shops and workshops by the road. More jobs bring more settlers.",
      need: 14,
      value: function (s) { return s.d.jobs; },
      coins: 140,
      unlock: [T.GROVE, T.PARK]
    },
    {
      name: "Grow to 45 residents",
      hint: "Watch the demand bars: they show which plots the town wants next.",
      need: 45,
      value: function (s) { return s.d.pop; },
      coins: 180
    },
    {
      name: "Give 30 people a park nearby",
      hint: "A park reaches 3 tiles. Tap a home to see what lifts its mood.",
      need: 30,
      value: function (s) { return s.d.served.park; },
      coins: 180,
      unlock: [T.WATCH]
    },
    {
      name: "Grow to 100 residents",
      hint: "Low on power? Add breeze towers. Low on jobs? Add shops and workshops.",
      need: 100,
      value: function (s) { return s.d.pop; },
      coins: 300,
      unlock: [T.CLINIC, T.KILN]
    },
    {
      name: "Raise 3 homes to level 3",
      hint: "Level 3 homes need a park in reach and a mood of 56.",
      need: 3,
      value: function (s) { return s.d.levels[T.HOME][3]; },
      coins: 350,
      unlock: [T.SCHOOL]
    },
    {
      name: "Grow to 200 residents",
      hint: "Taller homes hold more people. The Growth lens shows who is stuck.",
      need: 200,
      value: function (s) { return s.d.pop; },
      coins: 450,
      unlock: [T.SQUARE, T.TRAM]
    },
    {
      name: "Raise a home to level 4",
      hint: "It needs a park, a clinic and a school in reach, and a mood of 64.",
      need: 1,
      value: function (s) { return s.d.levels[T.HOME][4]; },
      coins: 500,
      unlock: [T.SUN]
    },
    {
      name: "Earn 220 coins a day",
      hint: "Tap your coins to see the budget. More residents and staffed jobs pay more tax.",
      need: 220,
      value: function (s) { return Math.floor(s.d.net); },
      coins: 600,
      unlock: [T.THEATRE]
    },
    {
      name: "Grow to 450 residents",
      hint: "Busy streets annoy people. Spread jobs around or add a tram stop.",
      need: 450,
      value: function (s) { return s.d.pop; },
      coins: 900
    },
    {
      name: "Raise 4 buildings to level 5",
      hint: "The finest buildings want a theatre in reach. Tap one to see its list.",
      need: 4,
      value: function (s) {
        return s.d.levels[T.HOME][5] + s.d.levels[T.SHOP][5] + s.d.levels[T.WORK][5];
      },
      coins: 1000,
      unlock: [T.TREE]
    },
    {
      name: "Plant the Great Apricot Tree",
      hint: "Save up, then find a grand spot beside a road.",
      need: 1,
      value: function (s) { return s.d.great ? 1 : 0; },
      coins: 500
    },
    {
      name: "1000 residents, mood 70 or better",
      hint: "Tap the mood face to see what still bothers people.",
      need: 1000,
      value: function (s) { return s.d.mood >= 70 ? s.d.pop : Math.min(s.d.pop, 999); },
      coins: 1500,
      win: true
    }
  ];

  A.endlessGoal = function (step) {
    var need = 1150 + step * 150;
    return {
      name: "Grow to " + need + " residents",
      hint: "Your island, your pace. Keep everyone smiling.",
      need: need,
      value: function (s) { return s.d.pop; },
      coins: 800 + step * 100,
      endless: true
    };
  };
})(typeof window !== "undefined" ? window : globalThis);
