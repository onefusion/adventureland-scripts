  // ============================ PARTY PICKUP (Sean 2026-12-08) ============================
  // The party lead says "we are coming to town" (party_dump). The Merchant drops what he is doing (the queue takes it first; rounds yield at their next
  // boundary, an idle walk is aborted), banks / sells what he carries so his bag is empty, goes to the lead at the town safe spot and takes EVERY
  // unlocked item of EVERY member (dump_ready -> the member hands over up to cap items -> dump_sent {count, left, names}). When his bag fills he sorts
  // (Gabriel, bank) and comes back for the rest. Only when all members are empty does he send dump_done: until then nobody leaves town.
  async function serve_party(req) {
    const members = req.members && req.members.length ? req.members : [req.from];
    for (const k of Object.keys(stack_names)) delete stack_names[k];
    for (const k of Object.keys(gear_names)) delete gear_names[k];
    const names_seen = (names) => {
      for (const n of names || []) {
        const def = G.items[n];
        if (!def) continue;
        if (def.s && !stack_protected(n)) stack_names[n] = true;
        else if (!def.s && !stack_protected(n) && CFG.KEEP_FOR_COMPOUND.indexOf(n) === -1 && CFG.JUNK_SELLABLE.indexOf(n) === -1) gear_names[n] = true;
      }
    };
    let total = 0;
    try {
      say("PARTY PICKUP for " + members.join(", ") + ": banking what I carry first", "#51D2E1");
      await drain_stand("party pickup");
      set_state(req, "EN_ROUTE");
      await sort_received(); // empty the bag: sell the shop junk, bank keepers, stackables and gold
      if (req.cancelled) return end_job(req, "CANCELLED");
      if (!(await go_to_ranger(req, "party pickup at " + req.from))) {
        if (req.cancelled) return end_job(req, "CANCELLED");
        req.reason = req.fail_reason || "unreachable";
        return end_job(req, "FAILED");
      }
      set_state(req, "ARRIVED");
      for (const n of members) {
        for (let round = 0; round < 10; round++) {
          if (req.cancelled) return end_job(req, "CANCELLED");
          if (free_slots() < 4) {
            say("PARTY PICKUP: bag nearly full - sorting before taking more from " + n, "#E1A951");
            await sort_received();
            if (!(await go_to_ranger(req, "back to the party"))) {
              req.reason = req.fail_reason || "unreachable";
              return end_job(req, "FAILED");
            }
            if (free_slots() < 4) break; // nothing to be done: the bank and the shop could not take it
          }
          const key = req.id + ":" + n;
          delete S.dump_sent[key];
          const before = received_slots().length;
          set_state(req, "TRANSFERRING");
          await reply(n, { type: "dump_ready", id: req.id, cap: Math.max(1, free_slots() - 2) });
          const got = await call(() => wait_for(() => S.dump_sent[key] !== undefined, CFG.JUNK_RECEIVE_WAIT_MS + 15000));
          if (got.failed) {
            say("PARTY PICKUP: " + n + " did not answer - skipping him", "#CF575F");
            break;
          }
          const r = S.dump_sent[key];
          names_seen(r.names);
          if (r.count) await call(() => wait_for(() => received_slots().length >= before + r.count, 5000));
          total += r.count;
          say("PARTY PICKUP: " + n + " gave " + r.count + " item(s), " + r.left + " left on him", "#51D2E1");
          if (!r.left || !r.count) break;
        }
      }
      for (const n of members) await reply(n, { type: "dump_done", id: req.id, total });
      req.result = { got: total };
      end_job(req, "DONE");
    } finally {
      if (!req.ended_at) {
        if (req.cancelled) end_job(req, "CANCELLED");
        else { req.reason = req.reason || "aborted"; end_job(req, "FAILED"); }
        for (const n of members) AL.send(n, { type: "dump_done", id: req.id, total, failed: true });
      }
    }
    S.tidy_next = 0;
    await sort_received(); // the party is free to go: sell and bank what he received
  }
