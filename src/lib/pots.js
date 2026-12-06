
// ============================== AL.pots: which potion to drink (2026-12-05) ==============================
// Sean 2026-12-05: everybody uses the Super potions (hpotx / mpotx, 10000 HP / MP). The older ones still in a bag are drunk when the Super ones run out.
AL.pots = (function () {
  "use strict";
  // qty(name) -> count; primary = the configured potion; kind = "hp" | "mp". Returns the name to drink, or null.
  function usable(qty, primary, kind) {
    const k = kind.charAt(0); // hpot1 / mpot1
    for (const n of [primary, k + "pot1", k + "pot0"]) if (n && qty(n) > 0) return n;
    return null;
  }
  return { usable };
})();
