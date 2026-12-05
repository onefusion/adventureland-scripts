  // ---- paid protection (Sean 2026-12-05, lib/protect.js) ----
  const protect_client = () => {
    try { const c = parent && parent.enhancement_client; return c && c.quote && c.submit ? c : null; } catch (e) { return null; }
  };
  // what one input item is worth to us: the game's value x PROTECT_VALUE_MULT (replacing it costs more than it sells for)
  const protect_value = (name, level) => raw_value(name, level) * CFG.PROTECT_VALUE_MULT;
  // kind: "upgrade" | "compound"; data: the quote / submit request (bag slot numbers). Returns the request to submit protected, or null (attempt as before).
  // When protection is worth it but the gold is not on hand, it is withdrawn from the bank (never below COMPOUND_BANK_FLOOR); `back()` walks to the NPC again.
  async function protect_plan(kind, data, name, level, back) {
    const c = protect_client();
    if (!CFG.PROTECT_ENABLED || !c) return null;
    const quote = () => call(() => c.quote(kind, Object.assign({}, data)));
    let q = await quote();
    if (q.failed) { say("Protection: no quote (" + q.reason + ") - attempting without", "#E0A040"); return null; }
    const a = AL.protect.advise({ kind, quote: q, value: protect_value(name, level), max_fee: CFG.PROTECT_MAX_FEE, margin: CFG.PROTECT_MARGIN });
    const tag = name + " +" + level + ": fee " + Math.round(a.fee) + "g, expected loss avoided ~" + Math.round(a.saving) + "g";
    if (!a.use) {
      if (a.fee) say("Protection not bought (" + a.why + ") - " + tag);
      return null;
    }
    if (!q.protection_affordable || character.gold < a.fee) {
      const want = Math.ceil(a.fee - character.gold);
      if (want > 0) {
        if (!(await open_bank_for_compound())) return null;
        if (Number(character.bank && character.bank.gold) - want < CFG.COMPOUND_BANK_FLOOR) { say("Protection not bought: the fee would take the bank below its floor - " + tag, "#E0A040"); await back(); return null; }
        const before = character.gold;
        await call(() => bank_withdraw(want));
        await call(() => wait_for(() => character.gold >= before + want - 1, 5000));
      }
      await back();
      q = await quote();
      if (q.failed || !q.protection_eligible || !q.protection_affordable) { say("Protection not bought: still not possible after fetching gold - " + tag, "#E0A040"); return null; }
    }
    say("PROTECTED " + kind + " - " + tag, "#8AB4D0");
    return Object.assign({}, data);
  }
