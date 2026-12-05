
// ============================== AL.protect: is paid protection worth it for this attempt? (2026-12-05) ==============================
// Rules confirmed by Sean 2026-12-05 for this server:
//   upgrade  - protection only prevents DESTRUCTION (a failure still lowers the item by one level);
//   compound - a protected failure returns 2 of the 3 items, an unprotected failure returns none.
// So protection saves, on average:  upgrade (destruction_chance - protected_destruction_chance) x value of the item,
//                                   compound (1 - success chance) x value of 2 of the input items.
// The odds and the fee come from the server's live quote (parent.enhancement_client.quote), never from G.upgrades.
AL.protect = (function () {
  "use strict";
  const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);
  // o: { kind, quote, value (gold: what ONE input item is worth to us), max_fee (0 = no cap), margin (saving must exceed fee x margin) }
  function advise(o) {
    const q = o.quote;
    if (!q || !q.protection_eligible) return { use: false, fee: 0, saving: 0, why: "not offered" };
    const fee = num(q.protection_fee);
    const chance = num(q.final_chance !== undefined ? q.final_chance : q.chance);
    const saving = o.kind === "compound"
      ? Math.max(0, 1 - chance) * 2 * num(o.value)
      : Math.max(0, num(q.destruction_chance) - num(q.protected_destruction_chance)) * num(o.value);
    if (!(fee > 0)) return { use: saving > 0, fee: 0, saving, why: "free" };
    if (saving <= fee * (num(o.margin) || 1)) return { use: false, fee, saving, why: "saves less than it costs" };
    if (num(o.max_fee) && fee > num(o.max_fee)) return { use: false, fee, saving, why: "fee over the cap" };
    return { use: true, fee, saving, why: "worth it" };
  }
  return { advise };
})();
