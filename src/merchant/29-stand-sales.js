  // ============================ STAND SALES (Sean 2026-12-05) ============================
  // Three kinds go on the stand by themselves: gear nobody in the party can use, approved spares (highest level only) and bulk
  // consumables. Everything else is never listed here. What sits in a trade slot does not use bag or bank space.
  const GEAR_TYPES = ["weapon", "shield", "source", "quiver", "misc_offhand", "helmet", "chest", "pants", "shoes", "gloves", "ring", "earring", "amulet", "belt", "cape", "orb"];
  const stand_craft_item = (name, only_targets) =>
    Object.keys(G.craft || {}).some(
      (k) =>
        (!only_targets || CFG.CRAFT_TARGETS.some((t) => t.item === k)) &&
        ((G.craft[k] && G.craft[k].items) || []).some((x) => x[1] === name)
    );
  function stand_blocked(it) {
    const d = G.items[it.name];
    return (
      !d || !!it.l || !!it.p || !!it.expires || !!d.e || !!d.quest ||
      /^([cux]?scroll|offering|[hm]pot)/.test(it.name) ||
      CFG.STAND_NEVER.indexOf(it.name) !== -1 ||
      CFG.JUNK_SELLABLE.indexOf(it.name) !== -1 || // junk keeps going to Gabriel
      never_sell(it)
    );
  }
  function stand_unusable(name) {
    const d = G.items[name];
    if (!d || GEAR_TYPES.indexOf(d.type) === -1) return false;
    const mine = CFG.STAND_PARTY_CLASSES;
    if (d.class && d.class.length && !d.class.some((c) => mine.indexOf(c) !== -1)) return true;
    if (d.type !== "weapon" || !d.wtype || !G.classes) return false;
    if (!mine.every((c) => G.classes[c])) return false;
    return !mine.some((c) => ["mainhand", "offhand", "doublehand"].some((h) => (G.classes[c][h] || {})[d.wtype]));
  }
  // "unusable" | "spare" | "bulk" | null
  function stand_kind(it) {
    if (!it || stand_blocked(it)) return null;
    if (CFG.STAND_BULK.indexOf(it.name) !== -1) return stand_craft_item(it.name) ? null : "bulk";
    if (stand_craft_item(it.name, true)) return null;
    if (CFG.STAND_SPARES.indexOf(it.name) !== -1) return "spare";
    return stand_unusable(it.name) ? "unusable" : null;
  }
  function stand_price(kind, it) {
    const d = G.items[it.name];
    let v = Number(d && d.g) || 0;
    if (it.level) {
      const fn = value_fn();
      v = fn ? Number(fn({ name: it.name, level: it.level }, 1)) || 0 : 0; // no value function: an upgraded item cannot be priced
    }
    const mult = kind === "bulk" ? CFG.STAND_BULK_MULT : kind === "spare" ? CFG.STAND_SPARE_MULT : CFG.STAND_UNUSABLE_MULT;
    return Math.round(v * mult);
  }
  const stand_party = () => [CFG.RANGER_NAME].concat((CFG.SUPPORT_NAMES || []).filter((n) => n !== CFG.RANGER_NAME));
  // a spare that is better than the same item somebody wears is not a spare
  const spare_wanted = (it) =>
    stand_party().some((who) => {
      const g = gear_of(who);
      return Object.values((g && g.slots) || {}).some((w) => w && w.name === it.name && (w.level || 0) < (it.level || 0));
    });
  const stand_listed = () => {
    const out = [];
    for (let n = 1; n <= trade_slot_count(); n++) {
      const x = character.slots && character.slots["trade" + n];
      if (x && x.name) out.push({ n, it: x });
    }
    return out;
  };
  // free slots of the stand whose listings are showing: the selling stand keeps its potion slots and a spare one, storage stands use all
  const stand_free = (selling) => {
    const out = [];
    for (let n = selling ? CFG.SALE_FIRST_SLOT : 1; n <= trade_slot_count(); n++)
      if (!(character.slots && character.slots["trade" + n] && character.slots["trade" + n].name)) out.push(n);
    return selling ? out.slice(0, Math.max(0, out.length - CFG.STAND_SALES_KEEP_SLOTS)) : out;
  };
  // the highest level ever seen per spare item survives sales and reloads, so a sold +2 does not promote the +1
  function spare_levels(items) {
    let high = {};
    try {
      high = JSON.parse(get("stand_high") || "{}") || {};
    } catch (e) {}
    for (const it of items)
      if (it && CFG.STAND_SPARES.indexOf(it.name) !== -1) high[it.name] = Math.max(high[it.name] || 0, it.level || 0);
    try {
      set("stand_high", JSON.stringify(high));
    } catch (e) {}
    return high;
  }
  function stand_candidates(views) {
    const found = [];
    for (let i = 0; i < character.isize; i++) if (character.items[i]) found.push({ it: character.items[i], bag: i });
    for (const pack in character.bank || {}) {
      if (!/^items\d+$/.test(pack) || !Array.isArray(character.bank[pack])) continue;
      character.bank[pack].forEach((it, i) => it && found.push({ it, pack, i }));
    }
    const listed = [].concat(...views.map((v) => v.listed));
    for (const v of views.slice(1)) for (const x of v.listed) found.push({ it: x.it, stand: v.idx, n: x.n }); // stored on another stand: may move up
    const high = spare_levels(found.map((f) => f.it).concat(listed.map((x) => x.it)));
    const spares_ok = stand_party().every(gear_fresh_for);
    const out = [];
    for (const f of found) {
      const kind = stand_kind(f.it);
      if (!kind) continue;
      if (kind === "spare" && (!spares_ok || (f.it.level || 0) < (high[f.it.name] || 0) || spare_wanted(f.it))) continue;
      const price = stand_price(kind, f.it);
      if (price > 0) out.push(Object.assign({ kind, price, name: f.it.name, level: f.it.level || 0, q: f.it.q || 1, stack: !!G.items[f.it.name].s }, f));
    }
    // worth listing? a stack counts as a whole (everything of it in the bag, the bank and already on the stand); below STAND_MIN_VALUE it goes to the vendor
    const totals = {};
    const own = views[0] ? views[0].listed : [];
    for (const c of out) {
      if (c.stand !== undefined) continue;
      if (c.stack) totals[c.name] = (totals[c.name] || 0) + c.price * c.q;
    }
    for (const c of out) {
      if (c.stand !== undefined) {
        c.low = false;
        continue;
      }
      let tot = c.stack ? totals[c.name] : c.price;
      if (c.stack) for (const x of own) if (x.it.name === c.name) tot += (Number(x.it.price) || c.price) * (x.it.q || 1);
      c.low = tot < CFG.STAND_MIN_VALUE;
    }
    // a stackable already on the stand is never listed a second time: what is in the bag or the bank is merged into the listing (listing taken down, combined, listed again),
    // unless listing + the rest would be more than one inventory stack holds - then the rest goes to the vendor (Sean 2026-12-06)
    const qty = {};
    for (const c of out) if (c.stack && c.stand === undefined) qty[c.name] = (qty[c.name] || 0) + c.q;
    for (const c of out) {
      if (!c.stack || c.stand !== undefined || c.low) continue;
      const x = own.find((o) => o.it.name === c.name && o.n >= CFG.SALE_FIRST_SLOT);
      const max = Number(G.items[c.name].s) || 0;
      if (x && max > 1 && (x.it.q || 1) + qty[c.name] > max) c.low = true;
    }
    return out.sort((a, b) => b.price * b.q - a.price * a.q);
  }
  const stand_label = (c) => (c.stack ? c.name : c.name + " +" + c.level);
  const stand_view = (idx) => ({ idx, listed: stand_listed().map((x) => ({ n: x.n, it: Object.assign({}, x.it) })), free: stand_free(idx === stand_items()[0]) });
  // waits until the trade slots stop changing (stable for 1.5 s, at most 6 s): the server updates them some time after a stand opens
  async function settle_slots() {
    let last = snap_slots(), since = now();
    const t0 = now();
    while (now() - since < 1500 && now() - t0 < 6000) {
      await wait(300);
      const cur = snap_slots();
      if (cur !== last) {
        last = cur;
        since = now();
      }
    }
    return last;
  }
  async function switch_stand(idx) {
    if (character.stand) {
      await call(() => close_stand());
      await call(() => wait_for(() => !character.stand, 3000));
    }
    await call(() => (idx === undefined ? open_stand() : open_stand(idx)));
    const r = await call(() => wait_for(() => !!character.stand, 3000));
    await settle_slots(); // the trade slots follow the stand that is open (they can lag behind the open)
    return !r.failed;
  }
  const slots_print = (v) => JSON.stringify(v.listed.map((x) => [x.n, x.it.name, x.it.rid, x.it.q]));
  // what every stand holds. views[0] is the selling stand.
  async function look_at_stands() {
    const idx = stand_items();
    if (!CFG.STAND_EXTRA || idx.length < 2 || S.stand_shared || !stand_verified()) return [stand_view(idx[0])];
    const r = await travel(CFG.STAND_SPOT, 0, "stand sales: looking at the stands");
    if (r.failed) return null;
    const views = [];
    for (const i of idx) {
      if (!(await switch_stand(i))) {
        say("Stand sales: could not open the stand in bag slot " + i, "#CF575F");
        if (!views.length) return null;
        continue;
      }
      const v = stand_view(i);
      if (views.length && views[0].listed.length && slots_print(v) === slots_print(views[0])) {
        S.stand_shared = true;
        say("Stand sales: the second stand shows the same listings as the first - using only the first", "#CF575F");
        break;
      }
      views.push(v);
    }
    await switch_stand(idx[0]);
    await call(() => close_stand());
    return views;
  }
  async function list_one(p, slot) {
    const c = p.c;
    const idx = bag_list((x) => x.name === c.name && (c.stack || (x.level || 0) === c.level) && stand_kind(x) === c.kind)
      .sort((a, b) => (character.items[b].q || 1) - (character.items[a].q || 1))[0];
    if (idx === undefined) return false;
    const q = c.stack ? character.items[idx].q || 1 : 1;
    const res = await call(() => trade(idx, slot, c.price, q));
    const up = await call(() => wait_for(() => !!(character.slots["trade" + slot] && character.slots["trade" + slot].name === c.name), 4000));
    if (res.failed || up.failed) {
      say("Stand sales: listing " + stand_label(c) + " failed: " + (res.reason || up.reason), "#CF575F");
      return false;
    }
    say("Stand sales: " + (q > 1 ? q + "x " : "") + stand_label(c) + " on trade" + slot + (p.to ? " of stand " + (p.to + 1) + " (storage)" : "") + " @ " + c.price + " (" + c.kind + ")", "#58CF40");
    return true;
  }
  async function take_off(slot) {
    await call(() => unequip("trade" + slot));
    const r = await call(() => wait_for(() => !(character.slots["trade" + slot] && character.slots["trade" + slot].name), 3000));
    return !r.failed;
  }
  // stand-kind items worth less than STAND_MIN_VALUE: out of the bank if needed, then sold to the vendor
  async function stand_vendor(low) {
    let n = 0;
    const gold0 = character.gold;
    for (const c of low) {
      if (has_jobs()) break;
      if (c.pack !== undefined) {
        if (free_slots() < 4) continue;
        const x = character.bank[c.pack] && character.bank[c.pack][c.i];
        if (!x || x.name !== c.name) continue;
        const before = quantity(c.name);
        const res = await call(() => bank_retrieve(c.pack, c.i));
        const ok = await call(() => wait_for(() => quantity(c.name) > before, 4000));
        if (res.failed || ok.failed) continue;
      }
      for (const i of bag_list((x) => x.name === c.name && (c.stack || (x.level || 0) === c.level) && stand_kind(x) === c.kind)) {
        const it = character.items[i];
        if (!it) continue;
        const res = await call(() => sell(i, it.q || 1));
        const gone = await call(() => wait_for(() => !character.items[i] || character.items[i].name !== c.name, 2500));
        if (!res.failed && !gone.failed) n++;
        await wait(150);
      }
    }
    if (n) say("Stand sales: " + n + " item(s) sold to the vendor (below the stand minimum of " + CFG.STAND_MIN_VALUE + ", or more than a stack holds with the listing) (+" + Math.max(0, character.gold - gold0) + "g)", "#58CF40");
    return n;
  }
  // how long a listing may stay up: STAND_AGE_BASE_MS per STAND_AGE_STEP_VALUE of listing value (at least one)
  const stand_max_age = (total) => Math.max(1, Math.ceil(total / CFG.STAND_AGE_STEP_VALUE)) * CFG.STAND_AGE_BASE_MS;
  // listings that have been up too long go to the vendor; several listings of one stackable are taken down so they come back as ONE stack
  async function stand_aging() {
    if (!CFG.STAND_AGING) return 0;
    let book = {};
    try {
      book = JSON.parse(get("stand_since") || "{}") || {};
    } catch (e) {}
    if (!character.stand) {
      const r = await travel(CFG.STAND_SPOT, 0, "stand sales: checking how long the listings have been up");
      if (r.failed) return 0;
      await call(() => open_selling_stand());
      await call(() => wait_for(() => !!character.stand, 3000));
      await settle_slots();
    }
    const listed = stand_listed().filter((x) => x.n >= CFG.SALE_FIRST_SLOT);
    const next = {};
    const old = [];
    const by_name = {};
    for (const x of listed) {
      const it = x.it;
      const d = G.items[it.name];
      const stack = !!(d && d.s);
      const key = stack ? it.name : it.name + ":" + (it.level || 0) + ":" + (it.rid || x.n);
      const q = it.q || 1;
      const prev = book[key];
      const rec = { t: prev ? prev.t : now(), q };
      if (prev && stack && q < prev.q) rec.t = now(); // part of it sold: the clock starts again
      if (next[key]) rec.t = Math.min(rec.t, next[key].t);
      next[key] = rec;
      if (stack) (by_name[it.name] = by_name[it.name] || []).push(x);
      const total = (Number(it.price) || 0) * (stack ? q : 1);
      if (now() - rec.t > stand_max_age(total)) old.push({ x, key, stack });
    }
    let sold = 0;
    const gold0 = character.gold;
    for (const o of old) {
      if (has_jobs()) break;
      const it = o.x.it;
      if (!(await take_off(o.x.n))) continue;
      const hours = Math.round(((now() - next[o.key].t) / 3600000) * 10) / 10;
      for (const i of bag_list((b) => b.name === it.name && (o.stack || (b.level || 0) === (it.level || 0)))) {
        const bi = character.items[i];
        if (!bi) continue;
        const res = await call(() => sell(i, bi.q || 1));
        const gone = await call(() => wait_for(() => !character.items[i] || character.items[i].name !== it.name, 2500));
        if (!res.failed && !gone.failed) sold++;
        await wait(150);
      }
      delete next[o.key];
      say("Stand sales: " + (o.stack ? it.name + " (stack)" : it.name + " +" + (it.level || 0)) + " did not sell in " + hours + " h - sold to the vendor", "#E0A040");
    }
    for (const name in by_name) {
      const rest = by_name[name].filter((x) => !old.some((o) => o.x === x));
      if (rest.length < 2 || has_jobs()) continue;
      for (const x of rest) await take_off(x.n); // back in the bag as one stack; the listing step below puts the whole stack up again
      say("Stand sales: " + rest.length + " listings of " + name + " taken down to be listed again as one stack", "#51D2E1");
    }
    try {
      set("stand_since", JSON.stringify(next));
    } catch (e) {}
    if (sold) say("Stand sales: " + sold + " unsold listing(s) sold to the vendor (+" + Math.max(0, character.gold - gold0) + "g)", "#E0A040");
    return sold;
  }
  async function stand_sales_round() {
    S.standsale_force = false;
    S.standsale_next = now() + CFG.STAND_SALES_EVERY_MS;
    await drain_stand("a stand sales round");
    await stand_aging();
    const views = await look_at_stands();
    if (!views || !(await open_bank_for_compound())) return go_home();
    const cands = stand_candidates(views);
    const all = cands.filter((c) => !c.low);
    const low = cands.filter((c) => c.low && c.stand === undefined);
    if (low.length) await stand_vendor(low);
    const free = views.map((v) => v.free.length);
    const picks = []; // one entry per listing to make: p.to = which view (0 = selling stand)
    const stacks = {};
    for (const c of all) {
      const stored = c.stand !== undefined;
      if (c.stack && !stored && stacks[c.name]) {
        stacks[c.name].parts.push(c);
        continue;
      }
      const cur = c.stack && views[0].listed.find((x) => x.it.name === c.name && x.n >= CFG.SALE_FIRST_SLOT);
      let to = 0;
      if (cur) {
        if (stored) continue;
      } else {
        to = free.findIndex((n, k) => n > 0 && (k === 0 || !stored)); // a stored item only ever moves up to the selling stand
        if (to < 0) continue;
        free[to]--;
      }
      const p = { c, cur: cur || null, to, parts: [c] };
      if (c.stack && !stored) stacks[c.name] = p;
      picks.push(p);
    }
    const taken = [];
    for (const p of picks) {
      if (has_jobs()) break;
      let got = false;
      for (const part of p.parts) {
        if (part.pack === undefined) {
          got = true; // already in the bag, or on a storage stand
          continue;
        }
        if (free_slots() < 2) break;
        const x = character.bank[part.pack] && character.bank[part.pack][part.i];
        if (!x || x.name !== part.name) continue;
        const before = quantity(part.name);
        const res = await call(() => bank_retrieve(part.pack, part.i));
        const ok = await call(() => wait_for(() => quantity(part.name) > before, 4000));
        if (res.failed || ok.failed) say("Stand sales: could not take " + stand_label(part) + " out of the bank", "#CF575F");
        else got = true;
      }
      if (got) taken.push(p);
    }
    if (!taken.length) {
      say("Stand sales: nothing new to list (" + all.length + " candidate stack(s), " + free[0] + " free stand slot(s))");
      return go_home();
    }
    const r = await travel(CFG.STAND_SPOT, 0, "stand sales: back to the stand");
    if (r.failed) return;
    const multi = views.length > 1;
    let n = 0;
    try {
      // first take what moves up off the storage stands
      for (const v of views.slice(1)) {
        const up = taken.filter((p) => p.c.stand === v.idx);
        if (!up.length || has_jobs() || !(await switch_stand(v.idx))) continue;
        for (const p of up) p.off = free_slots() > 1 && (await take_off(p.c.n));
      }
      for (let k = 0; k < views.length; k++) {
        const mine = taken.filter((p) => p.to === k && (p.c.stand === undefined || p.off));
        if (!mine.length || has_jobs()) continue;
        if (multi) {
          if (!(await switch_stand(views[k].idx))) continue;
        } else if (!character.stand) {
          await call(() => open_selling_stand());
          await wait(500);
        }
        for (const p of mine) {
          if (has_jobs()) break;
          let slot = 0;
          if (p.cur) {
            if (!(await take_off(p.cur.n))) continue;
            slot = p.cur.n;
          } else slot = stand_free(k === 0)[0];
          if (slot && (await list_one(p, slot))) n++;
        }
      }
    } finally {
      if (multi) {
        await switch_stand(stand_items()[0]); // the selling stand is the one showing again
        await call(() => close_stand()); // go_home / ensure_stand open it at the spot
      }
    }
    say("Stand sales: " + n + " listing(s) made");
    return go_home();
  }
  function stand_sales_due() {
    try {
      if (String(get("stand_sale") || "")) {
        set("stand_sale", "");
        S.standsale_force = true;
      }
    } catch (e) {}
    if (S.standsale_next === undefined) S.standsale_next = now() + CFG.STAND_SALES_FIRST_MS;
    return !has_jobs() && (!!S.standsale_force || (CFG.STAND_SALES_ENABLED && !is_paused() && now() >= S.standsale_next)) && free_slots() >= 3;
  }
  // ---- live self-test of a second stand (Sean 2026-12-05): runs by itself once when the bag holds 2+ stands (again if their number changes) ----
  const stand_verified = () => {
    try {
      const r = JSON.parse(get("stand_test") || "null");
      return !!r && !!r.ok && r.n === stand_items().length;
    } catch (e) {
      return false;
    }
  };
  // "14 listing(s): hpot0,mpot0,..." for the test report
  const brief_slots = (snap) => (snap ? snap.split("|").length + " listing(s): " + snap.split("|").map((x) => x.split(":")[0] + "=" + x.split(":")[1]).join(",") : "nothing");
  const snap_slots = () => {
    const o = [];
    for (let n = 1; n <= trade_slot_count(); n++) {
      const x = character.slots && character.slots["trade" + n];
      if (x && x.name) o.push(n + ":" + x.name + ":" + (x.q || 1) + ":" + (x.rid || ""));
    }
    return o.join("|");
  };
  // says how many stands are in the bag (once per change). Runs on its own timer, so it shows even when the scheduler never gets to the stand test.
  function stand_count_note() {
    if (!CFG.STAND_TEST_ENABLED || !character.items) return;
    const n_stands = stand_items().length;
    if (S.standtest_seen === n_stands) return;
    S.standtest_seen = n_stands;
    say("Stand test: " + n_stands + " stand(s) in the bag" + (n_stands >= 2 ? (stand_verified() ? " - already verified for this number" : " - the test starts when he is idle (not during a job or a boss-event quiet period)") : " - the test needs 2 or more (buy another Merchant Stand and put it in the bag)"), "#51D2E1");
  }
  setInterval(() => {
    try {
      if (alive()) stand_count_note();
    } catch (e) {}
  }, 10000);
  setTimeout(() => alive() && stand_count_note(), 5000);
  function stand_test_due() {
    if (!CFG.STAND_TEST_ENABLED) return false;
    stand_count_note();
    if (has_jobs() || is_paused()) return false;
    try {
      if (String(get("stand_retest") || "")) {
        set("stand_retest", "");
        set("stand_test", "");
        S.standtest_next = 0;
      }
    } catch (e) {}
    if (S.standtest_next === undefined) S.standtest_next = now() + 60000;
    try {
      const r = JSON.parse(get("stand_test") || "null"); // a FAILED result for this number of stands is final until set("stand_retest","1") (2026-12-06: this server has one set of trade slots, extra stands add nothing)
      if (r && r.ok === false && r.n === stand_items().length) return false;
    } catch (e) {}
    return stand_items().length >= 2 && !stand_verified() && now() >= S.standtest_next && free_slots() >= 2;
  }
  // Diagnosis only (no trades): which call really opens a different stand? Logs what each way of opening shows.
  async function stand_probe(idx, lines) {
    const show = async (label, open) => {
      try {
        if (character.stand) {
          await call(() => close_stand());
          await call(() => wait_for(() => !character.stand, 3000));
        }
        const r = await call(open);
        await call(() => wait_for(() => !!character.stand, 3000));
        const sn = await settle_slots();
        lines.push("probe: " + label + " -> " + (r && r.failed ? "call failed; " : "") + "stand=" + JSON.stringify(character.stand) + "; " + brief_slots(sn));
      } catch (e) {
        lines.push("probe: " + label + " -> error " + ((e && e.message) || e));
      }
    };
    try {
      lines.push("probe: stand items " + idx.map((i) => i + "=" + JSON.stringify(character.items[i])).join(" ; "));
      await show("open_stand() with no number", () => open_stand());
      await show("open_stand(" + idx[0] + ")", () => open_stand(idx[0]));
      await show("open_stand(" + idx[1] + ")", () => open_stand(idx[1]));
      await show("open_stand(item at " + idx[1] + ")", () => open_stand(character.items[idx[1]]));
      if (typeof swap === "function") {
        await call(() => swap(idx[0], idx[1]));
        await wait(1200);
        await show("after swap(" + idx[0] + "," + idx[1] + ") open_stand(" + idx[0] + ")", () => open_stand(idx[0]));
        await show("after swap, open_stand(" + idx[1] + ")", () => open_stand(idx[1]));
        if (character.stand) {
          await call(() => close_stand());
          await call(() => wait_for(() => !character.stand, 3000));
        }
        await call(() => swap(idx[0], idx[1])); // put them back
        await wait(1200);
        const back = stand_items();
        lines.push("probe: stand items back at " + back.join(",") + (back.join(",") === idx.join(",") ? "" : " (NOT the original positions " + idx.join(",") + ")"));
      } else lines.push("probe: swap() is not available");
    } catch (e) {
      lines.push("probe: stopped - " + ((e && e.message) || e));
    }
  }
  async function stand_selftest() {
    S.standtest_next = now() + 15 * 60000;
    const idx = stand_items();
    const lines = [];
    let ok = true;
    const check = (good, msg) => {
      lines.push((good ? "ok: " : "FAIL: ") + msg);
      if (!good) ok = false;
    };
    const pot = bag_list((x) => x.name === "hpot0" && (x.q || 1) >= 2)[0];
    if (pot === undefined) {
      say("Stand test: cannot start - needs 2 or more hpot0 in the bag as the test item (retrying in 15 min)", "#CF575F");
      return;
    }
    await drain_stand("the stand test");
    const r = await travel(CFG.STAND_SPOT, 0, "stand test: back to the stand");
    if (r.failed) return;
    say("Stand test: " + idx.length + " stands in the bag (bag slots " + idx.join(",") + "). One hpot0 goes up at an absurd price and comes back; nothing else is touched", "#51D2E1");
    let placed = null;
    try {
      check(await switch_stand(idx[0]), "first stand opens");
      const a0 = snap_slots();
      lines.push("info: first stand shows " + brief_slots(a0));
      check(trade_slot_count() >= 16, "first stand shows " + trade_slot_count() + " trade slots");
      check(await switch_stand(idx[1]), "second stand opens");
      const b0 = snap_slots();
      lines.push("info: second stand shows " + brief_slots(b0));
      check(trade_slot_count() >= 16, "second stand shows " + trade_slot_count() + " trade slots");
      check(!(a0 && a0 === b0), "the two stands show different listings (" + (a0 ? "first has " + a0.split("|").length + " listing(s)" : "first is empty, so this cannot tell yet") + ")");
      let slot = 0;
      for (let n = 1; n <= trade_slot_count() && !slot; n++) if (!(character.slots["trade" + n] && character.slots["trade" + n].name)) slot = n;
      check(slot > 0, "second stand has a free slot (" + slot + ")");
      if (slot) {
        const before = quantity("hpot0");
        const t = await call(() => trade(pot, slot, 999999999, 1));
        const up = await call(() => wait_for(() => !!(character.slots["trade" + slot] && character.slots["trade" + slot].name === "hpot0"), 4000));
        check(!t.failed && !up.failed, "test item listed on trade" + slot + " of the second stand");
        placed = { slot, before };
        if (!t.failed && !up.failed) {
          const b1 = snap_slots();
          check(await switch_stand(idx[0]), "back to the first stand");
          const a1 = snap_slots();
          lines.push("info: first stand again shows " + brief_slots(a1));
          check(a1 === a0, "the first stand did not change when the second got a listing");
          await call(() => close_stand());
          await call(() => wait_for(() => !character.stand, 3000));
          await wait(800);
          const shown = snap_slots();
          lines.push("info: with every stand closed the trade slots show " + (shown === a0 ? "the first stand" : shown === b1 ? "the second stand" : shown === "" ? "nothing" : "something else (" + shown + ")"));
          check(await switch_stand(idx[1]), "second stand opens again");
          check(snap_slots() === b1, "the second stand kept its listing while it was closed");
          const back = await take_off(slot);
          check(back && quantity("hpot0") === before, "test item taken back into the bag (" + quantity("hpot0") + " of " + before + ")");
          if (back) placed = null;
        }
      }
      if (a0 && a0 === b0) await stand_probe(idx, lines); // the stands show the same slots: find out how (if at all) one can be picked
      for (let k = 2; k < idx.length; k++) {
        const o = await switch_stand(idx[k]);
        const s = snap_slots();
        check(o && !(a0 && s === a0) && !(b0 && s === b0), "stand " + (k + 1) + " opens and shows its own slots");
      }
    } finally {
      if (placed && (await switch_stand(idx[1]))) await take_off(placed.slot); // never leave the test item up
      await switch_stand(idx[0]);
      await call(() => close_stand());
    }
    try {
      set("stand_test", JSON.stringify({ n: idx.length, ok, at: now() }));
    } catch (e) {}
    for (const l of lines) say("Stand test: " + l, /^FAIL/.test(l) ? "#CF575F" : "#B0B0B0");
    try {
      const block = "Stand test " + new Date().toLocaleString() + " - " + idx.length + " stands (bag slots " + idx.join(",") + ")\n" + lines.join("\n") + "\n=> " + (ok ? "PASSED" : "FAILED");
      set("stand_test_log", block); // read it later: console.log(get("stand_test_log"))
      console.log(block); // one block, easy to copy from the console
    } catch (e) {}
    say(
      ok
        ? "Stand test: PASSED - extra stands are used as storage for stand sales"
        : 'Stand test: FAILED - extra stands stay unused. Send me these lines. (set("stand_retest","1") repeats it)',
      ok ? "#58CF40" : "#CF575F"
    );
    return go_home();
  }
  // ---- hand-off test (Sean 2026-12-06): give the second stand to the Ranger, he opens it and reports what it shows, he gives it back ----
  // Question: do a stand's listings follow the stand item (so it could be passed on) or belong to the character? Only on request: set("stand_hand","1").
  function stand_hand_due() {
    try {
      if (!String(get("stand_hand") || "")) return false;
      set("stand_hand", "");
    } catch (e) {
      return false;
    }
    if (stand_items().length < 2) {
      say("Stand test: hand-off needs 2 stands in the bag (I have " + stand_items().length + ")", "#CF575F");
      return false;
    }
    S.stand_hand_go = true;
    return true;
  }
  async function stand_hand_run() {
    S.stand_hand_go = false;
    const lines = [];
    const fail = (why) => {
      say("Stand test: hand-off stopped - " + why, "#CF575F");
      lines.push("stopped: " + why);
    };
    let sent = false;
    try {
      const ranger = CFG.RANGER_NAME;
      await drain_stand("the stand hand-off test");
      S.stand_hand_msg = {};
      await call(() => send_cm(ranger, { type: "stand_hand_ask" }));
      await call(() => wait_for(() => !!(S.stand_hand_msg || {}).stand_hand_pos, 15000));
      const pos = (S.stand_hand_msg || {}).stand_hand_pos;
      if (!pos) return fail(ranger + " did not answer");
      if (!pos.ok) return fail(ranger + " says: " + (pos.why || "no"));
      lines.push("meeting " + ranger + " on " + pos.map + " at " + Math.round(pos.x) + "," + Math.round(pos.y));
      const met = await go_to_ranger({ map: pos.map, x: pos.x, y: pos.y, from: ranger }, "stand hand-off test: meeting " + ranger);
      if (!met) return fail("could not reach " + ranger);
      const idx = stand_items();
      const give = idx[idx.length - 1]; // the second (last) stand; the selling stand stays here
      const own = snap_slots();
      lines.push("my trade slots before: " + brief_slots(own));
      const res = await call(() => send_item(ranger, give, 1));
      await call(() => wait_for(() => stand_items().length < idx.length, 3000));
      if (res.failed || stand_items().length >= idx.length) return fail("the stand was not handed over (" + (res.reason || "still in my bag") + ")");
      sent = true;
      lines.push("stand handed to " + ranger);
      await call(() => wait_for(() => !!(S.stand_hand_msg || {}).stand_hand_result, 60000));
      const r = (S.stand_hand_msg || {}).stand_hand_result;
      await call(() => wait_for(() => stand_items().length >= idx.length, 15000));
      sent = stand_items().length < idx.length;
      lines.push("my trade slots while the stand was away: " + brief_slots(snap_slots()));
      if (!r) lines.push(ranger + " sent no result");
      else {
        lines.push(ranger + " opened it: " + (r.ok ? "yes" : "NO (" + r.why + ")") + "; stand=" + JSON.stringify(r.stand));
        lines.push(ranger + " trade slots before opening: " + r.before + " listing(s); with the stand open: " + r.count + " listing(s): " + (r.names || []).join(","));
        lines.push(
          r.ok && r.count === 0
            ? "READING: the stand shows nothing for " + ranger + " - the listings belong to the character, not the stand item"
            : r.ok && r.count > 0 && r.count === (r.before || 0)
            ? "READING: nothing new showed for " + ranger + " (same as before opening) - inconclusive"
            : r.ok
            ? "READING: " + ranger + " sees listings - compare them with mine above (same = they follow the stand item)"
            : "READING: " + ranger + " could not open it - see why above"
        );
      }
      lines.push("stand back in my bag: " + (!sent ? "yes" : "NO - check " + ranger + "'s bag"));
    } catch (e) {
      lines.push("error: " + ((e && e.message) || e));
    }
    const block = "Stand hand-off test " + new Date().toLocaleString() + "\n" + lines.join("\n");
    try {
      set("stand_hand_log", block);
      console.log(block);
    } catch (e) {}
    for (const l of lines) say("Stand test: hand-off: " + l, /NO|stopped|error/.test(l) ? "#CF575F" : "#B0B0B0");
    return go_home();
  }
  // Sean: the stand test is important, so it goes FIRST in the scheduler (it is due only once, until the stand count changes)
  SCHED.tasks.unshift(sched_add({
    name: "standtest",
    label: "Stand test",
    due: () => stand_test_due(),
    run: () => stand_selftest(),
    on: () => CFG.STAND_TEST_ENABLED,
    next: () => S.standtest_next || 0,
  }));
  SCHED.tasks.pop(); // sched_add also pushed it at the end; the first entry is the one that counts
  SCHED.tasks.unshift(sched_add({
    name: "standhand",
    label: "Stand hand-off test",
    due: () => stand_hand_due(),
    run: () => stand_hand_run(),
    on: () => CFG.STAND_TEST_ENABLED,
    next: () => 0,
  }));
  SCHED.tasks.pop();
  sched_add({
    name: "standsale",
    label: "Stand sales",
    due: () => stand_sales_due(),
    run: () => stand_sales_round(),
    on: () => CFG.STAND_SALES_ENABLED,
    next: () => S.standsale_next || 0,
  });
