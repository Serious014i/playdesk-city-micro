/*
 * Loads before everything else. In a sandboxed frame without same-origin
 * rights, touching localStorage throws and history calls can fail. This keeps
 * both usable: storage falls back to memory for the session.
 */
(function () {
  "use strict";

  function memoryStorage() {
    var data = new Map();
    return {
      get length() {
        return data.size;
      },
      key: function (index) {
        return Array.from(data.keys())[index] || null;
      },
      getItem: function (key) {
        return data.has(String(key)) ? data.get(String(key)) : null;
      },
      setItem: function (key, value) {
        data.set(String(key), String(value));
      },
      removeItem: function (key) {
        data.delete(String(key));
      },
      clear: function () {
        data.clear();
      }
    };
  }

  var persistent = false;
  try {
    var probe = "__apricotta_probe";
    window.localStorage.setItem(probe, "1");
    window.localStorage.removeItem(probe);
    persistent = true;
  } catch (error) {
    persistent = false;
  }

  if (!persistent) {
    try {
      Object.defineProperty(window, "localStorage", {
        configurable: true,
        value: memoryStorage()
      });
    } catch (error) {
      persistent = false;
    }
  }
  window.playdeskStoragePersistent = persistent;

  ["pushState", "replaceState"].forEach(function (name) {
    try {
      var original = window.history[name];
      window.history[name] = function () {
        try {
          return original.apply(window.history, arguments);
        } catch (error) {
          return undefined;
        }
      };
    } catch (error) {
      return;
    }
  });
})();
