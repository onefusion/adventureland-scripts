  // ===================== STAND HAND-OFF TEST (Sean 2026-12-06) =====================
  // The Merchant gives this character his SECOND stand item, we open it and report what the trade slots show, then give it back.
  // Question: do the listings belong to the stand item (they follow it) or to the character (the stand is only a licence)?
  // Nothing is bought or sold. Only runs when the Merchant asks (set("stand_hand","1") on him), never on its own.
  const trade_snapshot = () => {
    const o = [];
    for (let n = 1; n <= 40; n++) {
      const x = character.slots && character.slots["trade" + n];
      if (x && x.name) o.push(n + ":" + x.name + ":" + (x.q || 1) + ":" + (x.rid || ""));
    }
    return o.join("|");
  };
  const stand_bag_index = () => (character.items || []).findIndex((x) => x && /^stand\d/.test(x.name));
  function stand_hand_ask() {
    const busy = grinch_fight() || !!R.boss || attackers_now().length > 0;
    if (busy) {
      AL.send(CFG.MERCHANT_NAME, { type: "stand_hand_pos", ok: false, why: "I am in a fight" });
      return;
    }
    R.stand_hand = { phase: "wait", at: now() };
    say("Stand test: the Merchant wants to hand me a stand for a test - waiting here for it", "#51D2E1");
    AL.send(CFG.MERCHANT_NAME, { type: "stand_hand_pos", ok: true, map: character.map, x: character.x, y: character.y });
  }
  async function stand_hand_step() {
    const h = R.stand_hand;
    if (!h) return false;
    if (now() - h.at > 120000) {
      R.stand_hand = null;
      say("Stand test: hand-off timed out, nothing happened to my bag", "#CF575F");
      return false;
    }
    if (h.phase === "wait") {
      if (stand_bag_index() < 0) {
        await wait(400);
        return true;
      }
      h.phase = "open";
    }
    const idx = stand_bag_index();
    let res = { ok: false, why: "", stand: null, snap: "", before: trade_snapshot() };
    try {
      const r = await call(() => open_stand(idx));
      if (r && r.failed) res.why = "open_stand failed: " + r.reason;
      await call(() => wait_for(() => !!character.stand, 3000));
      res.stand = character.stand || null;
      let last = trade_snapshot(), since = now();
      const t0 = now();
      while (now() - since < 1500 && now() - t0 < 6000) {
        await wait(300);
        const cur = trade_snapshot();
        if (cur !== last) {
          last = cur;
          since = now();
        }
      }
      res.snap = last;
      res.ok = !res.why;
    } catch (e) {
      res.why = "error: " + ((e && e.message) || e);
    }
    try {
      await call(() => close_stand());
      await call(() => wait_for(() => !character.stand, 3000));
    } catch (e) {}
    let back = false;
    for (let k = 0; k < 4 && !back; k++) {
      const i = stand_bag_index();
      if (i < 0) {
        back = true;
        break;
      }
      await call_paced("transfer", () => send_item(CFG.MERCHANT_NAME, i, 1));
      await call(() => wait_for(() => stand_bag_index() < 0, 3000));
      back = stand_bag_index() < 0;
    }
    R.stand_hand = null;
    const names = res.snap ? res.snap.split("|").map((x) => x.split(":").slice(0, 2).join("=")) : [];
    AL.send(CFG.MERCHANT_NAME, { type: "stand_hand_result", ok: res.ok, why: res.why, stand: res.stand ? String(res.stand) : "", count: names.length, names: names.slice(0, 30), before: res.before ? res.before.split("|").length : 0, returned: back });
    say("Stand test: hand-off done - the stand showed " + names.length + " listing(s), " + (back ? "given back" : "COULD NOT GIVE IT BACK - it is in my bag") + (res.why ? " (" + res.why + ")" : ""), back ? "#51D2E1" : "#CF575F");
    return true;
  }
