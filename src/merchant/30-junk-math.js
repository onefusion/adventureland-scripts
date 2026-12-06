  // ======================= JUNK MATH REPORT (Sean 2026-12-06) =======================
  // set("junk_math","1") on the Merchant prints, to the console, every kind of item in his bag and bank with its count, value and what the scripts do with it:
  // junk -> vendor | stand (listed, at/above STAND_MIN_VALUE) | vendor (stand kind, below STAND_MIN_VALUE) | compound/keep | locked | hold (nothing sells or uses it).
  // Read only: nothing is moved or sold. Values are the game's own (calculate_item_value, unit value at multiplier 1); vendor = value x buy_to_sell.
  function junk_math_report() {
    const fn = value_fn();
    const unit = (it) => {
      const d = G.items[it.name];
      let v = Number(d && d.g) || 0;
      if (it.level && fn) v = Number(fn({ name: it.name, level: it.level }, 1)) || v;
      return v;
    };
    const rows = {};
    const add = (it, where) => {
      if (!it || !it.name || !G.items[it.name]) return;
      const stack = !!G.items[it.name].s;
      const key = it.name + "|" + (stack ? "" : it.level || 0);
      const r = (rows[key] = rows[key] || { name: it.name, level: stack ? 0 : it.level || 0, stack, n: 0, q: 0, bag: 0, bank: 0, locked: 0 });
      r.n++;
      r.q += it.q || 1;
      r[where]++;
      if (it.l) r.locked++;
    };
    for (let i = 0; i < character.isize; i++) add(character.items[i], "bag");
    for (const pack in character.bank || {}) if (/^items\d+$/.test(pack) && Array.isArray(character.bank[pack])) character.bank[pack].forEach((it) => add(it, "bank"));
    const sell = Number((G.multipliers && G.multipliers.buy_to_sell) || 0.6);
    const out = [];
    const sums = {};
    for (const k in rows) {
      const r = rows[k];
      const it = { name: r.name, level: r.level };
      if (/^[hm]pot|^[cux]?scroll|^offering|^elixir/.test(r.name)) continue;
      const v = unit(it);
      const total = v * r.q;
      let fate;
      if (r.locked === r.n) fate = "locked: hold";
      else if (CFG.JUNK_SELLABLE.indexOf(r.name) !== -1) fate = "junk -> vendor";
      else if (CFG.KEEP_FOR_COMPOUND.indexOf(r.name) !== -1 || (CFG.BOSS_GEAR || []).indexOf(r.name) !== -1) fate = "compound / keep";
      else {
        const kind = stand_kind(it);
        if (kind) {
          const price = stand_price(kind, it) * (r.stack ? r.q : 1);
          fate = price >= CFG.STAND_MIN_VALUE ? "stand (" + kind + ") @ " + price : "vendor (" + kind + ", " + price + " is under the stand minimum)";
        } else fate = stand_blocked(it) ? "hold (never sold: scrolls, quest, exchange, NEVER lists)" : "hold (the party may use or upgrade it)";
      }
      out.push({ r, v, total, fate });
      const g = fate.replace(/ \(.*$/, "").replace(/ @.*$/, "");
      sums[g] = sums[g] || { items: 0, value: 0 };
      sums[g].items += r.q;
      sums[g].value += total;
    }
    const bank_seen = Object.keys(character.bank || {}).some((p) => /^items\d+$/.test(p));
    out.sort((a, b) => b.total - a.total);
    const lines = out.slice(0, 80).map((o) => o.r.name + (o.r.stack ? "" : " +" + o.r.level) + " x" + o.r.q + " (bag " + o.r.bag + ", bank " + o.r.bank + ") value " + Math.round(o.v) + " each, " + Math.round(o.total) + " total, vendor ~" + Math.round(o.total * sell) + " -> " + o.fate);
    const head = Object.keys(sums).map((g) => g + ": " + sums[g].items + " item(s), value " + Math.round(sums[g].value));
    const block = "Junk math " + (() => { try { return new Date().toLocaleString(); } catch (e) { return ""; } })() + " (" + out.length + " kinds, top " + lines.length + " by value; value = the game's, vendor = value x " + sell + ")\n" + (bank_seen ? "" : "NOTE: no bank data yet (he has not visited the bank since he started) - this is the bag only; run it again after the next bank visit\n") + "SUMMARY " + head.join(" | ") + "\n" + lines.join("\n");
    try {
      set("junk_math_log", block);
      console.log(block);
    } catch (e) {}
    say("Junk math: " + out.length + " kinds listed in the console (" + head.join("; ") + ")", "#51D2E1");
  }
  setInterval(() => {
    try {
      if (alive() && String(get("junk_math") || "")) {
        set("junk_math", "");
        junk_math_report();
      }
    } catch (e) {
      say("ERROR: junk math: " + ((e && e.message) || e), "#CF575F");
    }
  }, 5000);
