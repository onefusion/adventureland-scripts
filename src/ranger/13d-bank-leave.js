  // ============================ BANK WATCHDOG (Sean 2026-12-08) ============================
  // The Ranger (the party leader) kept sitting in the bank map after a visit. Whatever the brain loop is doing, a Ranger that has been in the bank map for
  // more than BANK_LEAVE_MS without a bank visit running walks out to the main-town safe spot.
  let bank_leaving = false;
  const bank_watch = setInterval(async () => {
    try {
      if (!alive()) return clearInterval(bank_watch);
      if (character.map !== "bank" || R.bank_busy || character.rip) { R.bank_since = 0; return; }
      if (!R.bank_since || traveling()) R.bank_since = R.bank_since && !traveling() ? R.bank_since : now(); // another walk is already moving him: that is progress, not stuck
      if (bank_leaving || now() - R.bank_since < CFG.BANK_LEAVE_MS) return;
      bank_leaving = true;
      say("Still in the bank map " + Math.round((now() - R.bank_since) / 1000) + " s after the visit - leaving for the main town", "#E1A951");
      const r = await travel(CFG.SAFE_SPOT, 90000, "out of the bank");
      if (r.failed || character.map === "bank") say("Could not leave the bank: " + (r.reason || "still in the bank map") + " - trying again", "#CF575F");
      R.bank_since = now(); // another BANK_LEAVE_MS before the next try
    } catch (e) {
    } finally {
      bank_leaving = false;
    }
  }, 2000);
