/*
 * PlayDesk ad bridge. Asks the host page for a break and always settles: with
 * the host's answer, when the player skips, or on a timeout.
 */
(function (root) {
  "use strict";

  var A = root.Apricotta;
  var waiting = null;
  var count = 0;

  function embedded() {
    return root.parent !== root;
  }

  root.addEventListener("message", function (event) {
    if (event.source !== root.parent) return;
    var data = event.data;
    if (!waiting || !data || data.type !== "playdesk:ad-result" || data.requestId !== waiting.id) return;
    var known = data.status === "completed" || data.status === "skipped";
    settle(known ? data.status : "unavailable");
  });

  function settle(status) {
    var job = waiting;
    if (!job) return;
    waiting = null;
    root.clearTimeout(job.timer);
    job.done(status);
  }

  /* done receives "completed", "skipped" or "unavailable", exactly once. */
  function request(placement, reason, done) {
    if (waiting) return done("unavailable");
    if (!embedded()) return done("unavailable");
    count++;
    var id = "apricotta-" + Date.now().toString(36) + "-" + count;
    waiting = { id: id, done: done, timer: root.setTimeout(function () { settle("unavailable"); }, placement === "rewarded" ? 45000 : 25000) };
    try {
      root.parent.postMessage({ type: "playdesk:ad-break", requestId: id, placement: placement, reason: reason }, "*");
    } catch (error) {
      settle("unavailable");
    }
    return undefined;
  }

  A.ads = {
    request: request,
    giveUp: function () { settle("unavailable"); },
    embedded: embedded,
    busy: function () { return !!waiting; }
  };
})(window);
