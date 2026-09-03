(() => {
  "use strict";

  if (window.__VTO_WATCHER_429_RELOAD_GUARD__) return;
  window.__VTO_WATCHER_429_RELOAD_GUARD__ = true;

  const nativeSetTimeout = window.setTimeout.bind(window);
  const fnToString = Function.prototype.toString;

  window.setTimeout = function(handler, delay, ...args) {
    if (typeof handler === "function") {
      let source = "";
      try { source = fnToString.call(handler); } catch (_) {}

      // Amazon A to Z is a SPA. Full page reloads can leave only the shell/header
      // visible while the main content becomes a white screen. V4.2.9 blocks only
      // VTO Watcher's reload callbacks inside this isolated extension world.
      if (/\blocation\.reload\s*\(/.test(source)) {
        return nativeSetTimeout(() => {
          console.warn("[VTO Watcher V4.2.9] Prevented automatic full-page reload.");
        }, Math.max(0, Number(delay) || 0));
      }
    }

    return nativeSetTimeout(handler, delay, ...args);
  };
})();
