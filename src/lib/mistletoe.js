// ============================== AL.mistletoe: all four characters exchange mistletoes (Sean 2026-12-18) ==============================
// Sean 2026-12-20: CFG.MODES = candy canes at Santa (winterland) first, then the mistletoes left over at Faith; the same cycle for each. set("mistletoe_first","mistletoe") starts with the mistletoes.
// The winter event vendors go away when the event ends and Sean holds over 35,000 mistletoes. For now every character (Goodies, SexyDexy, SexyWexy, SexyHexy)
// drops what it is doing and works through them. The ONLY thing that overrides this is the Grinch event: while he is up near town the scripts behave
// as before (the party waits at the post and shoots him, the Merchant stays at his stand), and the mistletoe work resumes RESUME_MS after the last sign of him.
//
// One cycle per character (the same code runs in all four scripts; each script calls `await AL.mistletoe.step(ctx)` early in its main loop and goes on with its
// normal work only when it returns false):
//   1. leftovers first: rewards the vendor buys are sold at Gabriel (junk list rewards: scarves, swords, hats ...)
//   2. no mistletoes in the bag: walk to the bank, put the reward stacks that are worth keeping into it (Raw Emerald, elixirs, rare gear), take ONE whole stack of
//      mistletoes out (a retrieve takes a whole stack, up to 9,999). Each character starts at a different stack so they do not fight over one.
//   3. walk to Faith (npc "mistletoe", winter_inn) and exchange BATCH (30) mistletoes: one exchange gives one reward and up to 30 non-stackable rewards can land, so
//      30 is what the bag is kept free for. The Merchant casts Mass Exchange++ before EVERY exchange (-90% time of the next one, 200 MP, 50 ms cooldown).
//   4. back to 1.
// OFF by default since 2026-12-21. Switch on from the game console:  set("mistletoe_focus", "on")   (off again: set("mistletoe_focus", "off")).  Ends by itself when the bank and the bag hold no mistletoes.
AL.mistletoe = (function () {
  "use strict";
  const { now, d2, call, wait } = AL;
  const CFG = {
    ENABLED: true,
    // Sean 2026-12-20: the mistletoes are mostly done; now the Candy Canes go to Santa first, then whatever mistletoes are left go to Faith. A mode ends (and the next starts)
    // when the bank and the bag hold none of its item; ITEM / NPC / NPC_FALLBACK / VENDOR always hold the current mode.
    MODES: [
      { item: "candycane", npc: "santa", vendor: "Santa", fallback: { map: "winterland", x: 1242, y: -1631 } },
      { item: "mistletoe", npc: "mistletoe", vendor: "Faith", fallback: { map: "winter_inn", x: 94, y: -181 } },
    ],
    ITEM: "candycane",
    NPC: "santa",
    VENDOR: "Santa",
    NPC_FALLBACK: { map: "winterland", x: 1242, y: -1631 },
    BATCH: 30, // exchanges per visit = bag slots kept free for the rewards
    SELL_NPC: "basics", // Gabriel
    SELL_FALLBACK: { map: "main", x: -89, y: -165 },
    // Sean 2026-12-18: of the gear the exchange gives only the Mearring, Primordial Essence (offering), the High / Legendary Upgrade and Compound Scrolls and the Armor / Weapon Boxes are banked;
    // all other gear is sold to Gabriel (the winter sets, Santa's Belt, Mooncake Shield, Angel Wings, Super Mittens, anything new of a gear type). Not gear, so still banked:
    // Raw Emerald (it is exchanged at Xyn), Hot Chocolate, Eggnog.
    SELL_REWARDS: ["warmscarf", "snowball", "candycanesword", "ornamentstaff", "merry", "rednose", "xmashat", "xmasshoes", "xmassweater", "xmaspants", "mittens", "santasbelt", "mshield", "angelwings", "supermittens"],
    KEEP_REWARDS: ["mearring", "offering", "scroll1", "cscroll1", "scroll3", "cscroll3", "armorbox", "weaponbox", "northstar", "x0", "x1", "x2", "x3", "x4", "x5", "x6", "x7", "x8", "gem0", "hotchocolate", "eggnog"], // put in the bank
    GEAR_TYPES: ["helmet", "chest", "pants", "gloves", "shoes", "cape", "ring", "earring", "amulet", "belt", "orb", "weapon", "shield", "source", "quiver", "misc_offhand", "throw"],
    POST: { map: "main", x: -110, y: 15 }, // the Grinch's post (same as the Ranger's SAFE_SPOT)
    POST_RADIUS: 600,
    RESUME_MS: 90000, // the Grinch event counts as over this long after the last sign of him
    BOOST: ["massexchangepp", "massexchange"], // Merchant only, best first
    HP_POTION: "hpotx",
    MP_POTION: "mpotx",
    DRINK_HP_PCT: 0.55,
    DRINK_MP_PCT: 0.25,
    PACE_MIN_MS: 120, // pause after each exchange (grows when the server answers "throttled")
    PACE_MAX_MS: 3000,
    EXCHANGE_WAIT_MS: 20000,
    MAX_FAILS: 3, // exchanges in a row that fail: the visit ends and is retried after RETRY_MS
    RETRY_MS: 60000,
    TRAVEL_MS: 240000, // a walk from the farm to the bank or Winterland can take minutes (the scripts' default timeouts are 60-90 s)
    HOUSEKEEP_FREE: 12, // Merchant: fewer free bag slots than this (after the rewards are sold) = too full for useful batches
    HOUSEKEEP_MS: 10 * 60000, // Merchant: with fewer than HOUSEKEEP_FREE free bag slots (a bag of belts to compound, ...) the focus gives way to his normal loop (bank, tidy, compound, upgrades) this long
    HOUSEKEEP_GAP_MS: 5 * 60000, // ... and then runs on its own at least this long before it gives way again
    MIN_BATCH: 5, // with fewer free bag slots than this plus one the character says so and waits
  };

  const M = { fin: false, said: {}, grinch_at: 0, grinch_said: false, pause_until: 0, fails: 0, pace: CFG.PACE_MIN_MS, ok_run: 0, total: 0, t_first: 0, fetch_fail: 0, drink_at: 0, boost_off: false, started: false };

  // ---------------------------------------------------- switches
  function on() {
    if (!CFG.ENABLED || M.fin) return false;
    try {
      // Sean 2026-12-21: the winter drops are processed - the focus is OFF unless set("mistletoe_focus", "on") is run in that character's console (it lasts across reloads)
      const v = String(get("mistletoe_focus") || "").toLowerCase();
      return v === "on" || v === "1" || v === "true" || v === "yes";
    } catch (e) {}
    return false;
  }
  // Grinch event: he is live on the server near the post, or in view, or was this long ago
  function grinch_active() {
    const t = now();
    try {
      const g = parent.S && parent.S.grinch;
      if (g && g.live) {
        const near = g.map === CFG.POST.map && Number.isFinite(Number(g.x)) && d2({ x: Number(g.x), y: Number(g.y) }, CFG.POST) <= CFG.POST_RADIUS;
        if (near) M.grinch_at = t;
      }
      if (Object.values(parent.entities || {}).some((e) => e && e.type === "monster" && e.mtype === "grinch" && !e.dead && !e.rip && e.visible !== false)) M.grinch_at = t;
    } catch (e) {}
    return M.grinch_at > 0 && t - M.grinch_at < CFG.RESUME_MS;
  }

  // ---------------------------------------------------- bag helpers
  const bag_q = (name) => {
    let n = 0;
    for (let i = 0; i < character.isize; i++) {
      const it = character.items[i];
      if (it && it.name === name) n += it.q || 1;
    }
    return n;
  };
  const bag_slot = (name) => {
    let best = -1;
    for (let i = 0; i < character.isize; i++) {
      const it = character.items[i];
      if (it && it.name === name && (best < 0 || (it.q || 1) > (character.items[best].q || 1))) best = i;
    }
    return best;
  };
  const free_slots = () => {
    let n = 0;
    for (let i = 0; i < character.isize; i++) if (!character.items[i]) n++;
    return n;
  };
  // names the exchange can give (G.drops.mistletoe: [rate, name] or [rate, "open", name])
  function reward_names() {
    const out = {};
    try {
      for (const e of (G.drops && G.drops[CFG.ITEM]) || []) {
        const n = e[1] === "open" ? e[2] : e[1];
        if (typeof n === "string") out[n] = true;
      }
    } catch (e) {}
    for (const n of CFG.SELL_REWARDS.concat(CFG.KEEP_REWARDS)) out[n] = true;
    return out;
  }
  // a reward that is sold: on the sell list, or any other gear the drop table names (the keep list wins)
  function reward_sells(n) {
    if (CFG.KEEP_REWARDS.indexOf(n) !== -1) return false;
    if (CFG.SELL_REWARDS.indexOf(n) !== -1) return true;
    const t = G.items && G.items[n] && G.items[n].type;
    return CFG.GEAR_TYPES.indexOf(t) !== -1;
  }
  function junk_names(is_merchant) {
    const L = (AL.config && AL.config.lists) || {};
    const out = {};
    for (const n of (L.junk_both || []).concat(is_merchant ? L.junk_merchant_only || [] : [])) out[n] = true;
    for (const n of Object.keys(reward_names())) if (reward_sells(n)) out[n] = true;
    for (const n of CFG.KEEP_REWARDS) delete out[n];
    return out;
  }
  // locked items and items with a special property (shiny, glitched, ...) are never sold
  const safe_to_sell = (it) => !it.l && !it.p;
  const sell_slots = (ctx) => {
    const junk = junk_names(!!ctx.merchant);
    const out = [];
    for (let i = 0; i < character.isize; i++) {
      const it = character.items[i];
      if (it && junk[it.name] && it.name !== CFG.ITEM && safe_to_sell(it)) out.push(i);
    }
    return out;
  };
  // reward items that stay: banked when the room is needed
  const keep_slots = () => {
    const rw = reward_names();
    const out = [];
    for (let i = 0; i < character.isize; i++) {
      const it = character.items[i];
      if (it && rw[it.name] && (!reward_sells(it.name) || !safe_to_sell(it)) && it.name !== CFG.ITEM) out.push(i); // (gear that must not be sold - locked, special property - is banked too)
    }
    return out;
  };
  const place = (id, fallback) => {
    let n = null;
    try {
      n = find_npc(id);
    } catch (e) {}
    return n && n.map ? { map: n.map, x: n.x, y: n.y } : fallback;
  };
  const near = (p, r) => character.map === p.map && d2(character, p) <= r;

  // ---------------------------------------------------- potions (the scripts' own loops do not run during a long visit)
  async function drink_if_needed() {
    if (now() - M.drink_at < 1300 || character.rip) return;
    const hp = character.max_hp ? character.hp / character.max_hp : 1;
    const mp = character.max_mp ? character.mp / character.max_mp : 1;
    let name = null;
    if (hp < CFG.DRINK_HP_PCT) name = AL.pots.usable(bag_q, CFG.HP_POTION, "hp");
    if (!name && mp < CFG.DRINK_MP_PCT) name = AL.pots.usable(bag_q, CFG.MP_POTION, "mp");
    if (!name) return;
    M.drink_at = now();
    await call(() => equip(locate_item(name)));
  }
  // runs `fn` while a timer drinks potions every 1.5 s (a walk through Winterland can take a few hits)
  async function guarded(fn) {
    let busy = false;
    const timer = setInterval(() => {
      if (busy) return;
      busy = true;
      drink_if_needed().then(() => (busy = false), () => (busy = false));
    }, 1500);
    try {
      return await fn();
    } finally {
      clearInterval(timer);
    }
  }
  async function go(ctx, dest, why) {
    if (near(dest, 25)) return {};
    return guarded(() => ctx.travel({ map: dest.map, x: dest.x, y: dest.y }, CFG.TRAVEL_MS, why));
  }

  // ---------------------------------------------------- selling (Gabriel)
  async function sell_trip(ctx) {
    const list = sell_slots(ctx);
    if (!list.length) return true;
    const g = place(CFG.SELL_NPC, CFG.SELL_FALLBACK);
    if (ctx.label) ctx.label("Mistletoe: selling rewards at Gabriel");
    const r = await go(ctx, g, "mistletoe: selling the rewards");
    if (r.failed) {
      ctx.say("Mistletoe: could not reach Gabriel: " + r.reason, "#CF575F");
      M.pause_until = now() + CFG.RETRY_MS;
      return false;
    }
    let sold = 0;
    const gold0 = character.gold;
    for (const i of sell_slots(ctx)) {
      const it = character.items[i];
      if (!it) continue;
      const name = it.name;
      const res = await call(() => sell(i, it.q || 1));
      const gone = await call(() => wait_for(() => !character.items[i] || character.items[i].name !== name, 2500));
      if (res.failed || gone.failed) {
        ctx.say("Mistletoe: could not sell " + name + ": " + (res.reason || gone.reason || "slot unchanged"), "#CF575F");
        continue;
      }
      sold++;
      await wait(120);
    }
    if (sold) {
      const msg = "Mistletoe: sold " + sold + " item(s) at Gabriel (+" + Math.max(0, character.gold - gold0) + " gold)";
      ctx.say(msg, "#5BCB5B");
      try { console.log("[" + character.name + "] " + msg); } catch (e) {}
    }
    return true;
  }

  // ---------------------------------------------------- bank
  const packs_of = () => Object.keys(character.bank || {}).filter((k) => /^items\d+$/.test(k) && Array.isArray(character.bank[k]));
  function bank_stacks(name) {
    const out = [];
    for (const pack of packs_of())
      character.bank[pack].forEach((it, i) => {
        if (it && it.name === name) out.push({ pack, i, q: it.q || 1 });
      });
    return out;
  }
  const who_index = () => {
    const r = (AL.config && AL.config.roster) || {};
    const order = [r.merchant && r.merchant.name, r.leader && r.leader.name, r.warrior && r.warrior.name, r.priest && r.priest.name].filter(Boolean);
    const k = order.indexOf(character.name);
    if (k >= 0) return k;
    let h = 0;
    for (const c of character.name) h = (h * 31 + c.charCodeAt(0)) % 997;
    return h % 4;
  };
  async function bank_deposit(ctx) {
    let n = 0;
    for (const i of keep_slots()) {
      const it = character.items[i];
      if (!it) continue;
      const name = it.name;
      const onto = (G.items[name] && G.items[name].s) ? bank_stacks(name).find((s) => s.q < (G.items[name].s || 1)) : null;
      let res = await call(() => (onto ? bank_store(i, onto.pack) : bank_store(i)));
      let gone = await call(() => wait_for(() => !character.items[i] || character.items[i].name !== name || (character.items[i].q || 1) < (it.q || 1), 3000));
      if (res.failed || gone.failed) {
        res = await call(() => bank_store(i));
        gone = await call(() => wait_for(() => !character.items[i] || character.items[i].name !== name, 3000));
      }
      if (res.failed || gone.failed) {
        ctx.say("Mistletoe: could not store " + name + " in the bank: " + (res.reason || gone.reason), "#CF575F");
        continue;
      }
      n++;
      await wait(150);
    }
    return n;
  }
  // true = a stack is in the bag now; false = none could be had (M.fin or a pause is set when that is final / temporary)
  // the current item is used up: the next one in CFG.MODES, false when there is none
  function next_mode(ctx) {
    const i = CFG.MODES.findIndex((m) => m.item === CFG.ITEM);
    const m = CFG.MODES[i + 1];
    if (!m) return false;
    CFG.ITEM = m.item; CFG.NPC = m.npc; CFG.VENDOR = m.vendor; CFG.NPC_FALLBACK = m.fallback;
    M.empty_reads = 0; M.fetch_fail = 0; M.pause_until = 0;
    const msg = "Mistletoe focus: no more " + CFG.MODES[i].item + "s - now the " + m.item + "s go to " + m.vendor;
    ctx.say(msg, "#5BCB5B");
    try { console.log("[" + character.name + "] " + msg); } catch (e) {}
    return true;
  }
  async function fetch_stack(ctx) {
    if (ctx.label) ctx.label("Mistletoe: taking a stack out of the bank");
    const r = character.map === "bank" ? {} : await guarded(() => ctx.travel("bank", CFG.TRAVEL_MS, "mistletoe: the bank"));
    if (r.failed || character.map !== "bank") {
      ctx.say("Mistletoe: could not reach the bank: " + (r.reason || "wrong map"), "#CF575F");
      M.pause_until = now() + CFG.RETRY_MS;
      return false;
    }
    const ready = await call(() => wait_for(() => character.bank, 8000));
    if (ready.failed) {
      ctx.say("Mistletoe: the bank data never loaded", "#CF575F");
      M.pause_until = now() + CFG.RETRY_MS;
      return false;
    }
    const stored = await bank_deposit(ctx);
    if (stored) ctx.say("Mistletoe: stored " + stored + " reward stack(s) / item(s) in the bank");
    const stacks = bank_stacks(CFG.ITEM);
    if (!stacks.length && (M.empty_reads = (M.empty_reads || 0) + 1) < 3) {
      // an empty read right after walking in can be a bank that is not fully loaded: look again twice (20 s apart) before the mode ends for good
      ctx.say("Mistletoe: no mistletoe stack in the bank (check " + M.empty_reads + " of 3) - looking again in 20 s", "#E0A040");
      M.pause_until = now() + 20000;
      return false;
    }
    if (!stacks.length && !bag_q(CFG.ITEM) && next_mode(ctx)) return true; // that item is done: the next mode starts
    if (!stacks.length) {
      M.fin = true;
      const msg = "Mistletoe focus ends: no " + CFG.ITEM + "s left in the bank or the bag (" + M.total + " exchanged by me). Back to normal work.";
      ctx.say(msg, "#5BCB5B");
      try { console.log("[" + character.name + "] " + msg); } catch (e) {}
      return false;
    }
    M.empty_reads = 0;
    stacks.sort((a, b) => a.pack.localeCompare(b.pack, undefined, { numeric: true }) || a.i - b.i);
    const k = who_index() % stacks.length; // each character starts at its own stack
    const order = stacks.slice(k).concat(stacks.slice(0, k));
    await wait(Math.floor(Math.random() * 2500)); // two characters at the same stack: the second one finds it empty and takes the next
    for (const st of order) {
      const before = bag_q(CFG.ITEM);
      const res = await call(() => bank_retrieve(st.pack, st.i));
      const ok = await call(() => wait_for(() => bag_q(CFG.ITEM) > before, 4000));
      if (!res.failed && !ok.failed) {
        M.fetch_fail = 0;
        ctx.say("Mistletoe: took " + (bag_q(CFG.ITEM) - before) + " " + CFG.ITEM + " out of the bank (" + st.pack + " slot " + st.i + "), " + bag_q(CFG.ITEM) + " in the bag", "#5BCB5B");
        return true;
      }
    }
    M.fetch_fail++;
    ctx.say("Mistletoe: could not take any stack out of the bank (another character was faster?) - try " + M.fetch_fail, "#CF575F");
    M.pause_until = now() + 8000 + Math.floor(Math.random() * 8000);
    if (M.fetch_fail >= 6) {
      M.pause_until = now() + 5 * 60000;
      M.fetch_fail = 0;
    }
    return false;
  }

  // ---------------------------------------------------- exchanging
  const stat_key = () => "mistletoe_stats_" + character.name;
  function save_stats() {
    try {
      set(stat_key(), JSON.stringify({ total: M.total, at: new Date().toISOString() }));
    } catch (e) {}
  }
  // Merchant: Mass Exchange++ (or Mass Exchange) right before an exchange. Returns the name cast, or null.
  async function boost(ctx) {
    if (!ctx.merchant || M.boost_off) return null;
    for (const name of CFG.BOOST) {
      const sk = G.skills && G.skills[name];
      if (!sk || character.level < (sk.level || 0)) continue;
      const cost = Number(sk.mp) || 0;
      if (character.mp < cost + 5) {
        const pot = AL.pots.usable(bag_q, CFG.MP_POTION, "mp");
        if (!pot) continue;
        await call(() => equip(locate_item(pot)));
        await call(() => wait_for(() => character.mp >= cost + 5, 2500));
        if (character.mp < cost + 5) continue;
      }
      for (let tries = 0; tries < 3; tries++) {
        if (typeof is_on_cooldown === "function" && is_on_cooldown(name)) {
          await wait(60);
          continue;
        }
        const res = await call(() => use_skill(name));
        if (!res.failed) return name;
        if (!/cooldown|too_soon|throttl/i.test(String(res.reason || ""))) break;
        await wait(80);
      }
    }
    return null;
  }
  async function exchange_batch(ctx) {
    const faith = place(CFG.NPC, CFG.NPC_FALLBACK);
    const free = free_slots();
    const want = Math.min(CFG.BATCH, bag_q(CFG.ITEM), free - 1);
    if (free - 1 < CFG.MIN_BATCH) { // (only a lack of bag room waits: a few mistletoes left over are exchanged all the same)
      if (!M.said.room || now() - M.said.room > 600000) {
        M.said.room = now();
        ctx.say("Mistletoe: only " + free + " free bag slots - waiting (needs " + (CFG.MIN_BATCH + 1) + "; free some space or store things in the bank)", "#CF575F");
      }
      M.pause_until = now() + 120000;
      return false;
    }
    if (want < CFG.BATCH && want < bag_q(CFG.ITEM) && (!M.said.small || now() - M.said.small > 600000)) {
      M.said.small = now();
      ctx.say("Mistletoe: only " + free + " free bag slots - exchanging " + want + " at a time instead of " + CFG.BATCH, "#E0A040");
    }
    if (ctx.label) ctx.label("Mistletoe: exchanging at " + CFG.VENDOR);
    const r = await go(ctx, faith, "mistletoe: " + CFG.VENDOR);
    if (r.failed) {
      ctx.say("Mistletoe: could not reach " + CFG.VENDOR + ": " + r.reason, "#CF575F");
      M.pause_until = now() + CFG.RETRY_MS;
      return false;
    }
    const t0 = now();
    let done = 0;
    let fails = 0;
    let boosted = 0;
    while (done < want) {
      if (!ctx.alive() || character.rip || grinch_active() || !on()) break;
      if (character.hp < character.max_hp * 0.35) {
        await drink_if_needed();
        await wait(400);
        if (character.hp < character.max_hp * 0.35) break;
      }
      await drink_if_needed();
      const slot = bag_slot(CFG.ITEM);
      if (slot < 0) break;
      const before = bag_q(CFG.ITEM);
      if (await boost(ctx)) boosted++;
      const res = await call(() => exchange(slot));
      if (res.failed) {
        const why = String(res.reason || res.response || "unknown");
        if (/throttl|too_fast|cooldown/i.test(why)) {
          M.pace = Math.min(CFG.PACE_MAX_MS, M.pace * 2);
          await wait(M.pace);
          continue;
        }
        fails++;
        ctx.say("Mistletoe: exchange failed: " + why + " (" + fails + "/" + CFG.MAX_FAILS + ")", "#CF575F");
        if (fails >= CFG.MAX_FAILS) {
          M.pause_until = now() + CFG.RETRY_MS;
          break;
        }
        await wait(1000);
        continue;
      }
      await call(() => wait_for(() => bag_q(CFG.ITEM) < before || (character.q && character.q.exchange), 3000));
      await call(() => wait_for(() => !(character.q && character.q.exchange), CFG.EXCHANGE_WAIT_MS));
      await call(() => wait_for(() => bag_q(CFG.ITEM) < before, 2000));
      if (bag_q(CFG.ITEM) >= before) {
        fails++;
        ctx.say("Mistletoe: an exchange used nothing up (" + fails + "/" + CFG.MAX_FAILS + ")", "#CF575F");
        if (fails >= CFG.MAX_FAILS) {
          M.pause_until = now() + CFG.RETRY_MS;
          break;
        }
        await wait(1000);
        continue;
      }
      fails = 0;
      done += before - bag_q(CFG.ITEM);
      if (++M.ok_run >= 20) {
        M.ok_run = 0;
        M.pace = Math.max(CFG.PACE_MIN_MS, Math.floor(M.pace * 0.8));
      }
      if (M.pace > 0) await wait(M.pace);
    }
    M.total += done;
    if (!M.t_first) M.t_first = t0;
    save_stats();
    if (done) {
      const secs = (now() - t0) / 1000;
      const msg = "Mistletoe: exchanged " + done + " in " + secs.toFixed(1) + " s (" + (secs / done).toFixed(2) + " s each" + (ctx.merchant ? ", Mass Exchange cast " + boosted + "x" : "") + "), " + bag_q(CFG.ITEM) + " left in the bag, " + M.total + " in total by me (" + Math.round((M.total / Math.max(1, (now() - M.t_first) / 3600000))) + "/h)";
      ctx.say(msg, "#5BCB5B");
      try { console.log("[" + character.name + "] " + msg); } catch (e) {}
    }
    return done > 0;
  }

  // ---------------------------------------------------- the entry point
  // ctx = { say, travel(dest, max_ms, why), alive(), merchant: bool, label(text) optional }. Returns true when it used this pass (the caller returns), false when
  // the character should do its normal work (switched off, finished, resting, or the Grinch event is on).
  async function step(ctx) {
    if (!on()) return false;
    if (character.rip) return false;
    if (grinch_active()) {
      if (!M.grinch_said) {
        M.grinch_said = true;
        ctx.say("Mistletoe focus paused: the Grinch event is on - back to normal work until he has been gone " + Math.round(CFG.RESUME_MS / 1000) + " s", "#E0A040");
      }
      return false;
    }
    if (M.grinch_said) {
      M.grinch_said = false;
      ctx.say("Mistletoe focus resumes (no sign of the Grinch)", "#51D2E1");
    }
    if (ctx.merchant && now() < (M.yield_until || 0)) return false; // housekeeping window: the Merchant's normal loop runs
    if (now() < M.pause_until) {
      await wait(1000); // a pause after a problem: stand still (the log says why) instead of going back to farming
      return true;
    }
    if (!M.started) {
      M.started = true;
      try { // set("mistletoe_first", "mistletoe") starts with that item instead of the first one of CFG.MODES
        const f = String(get("mistletoe_first") || "");
        for (let k = 0; f && CFG.ITEM !== f && k < CFG.MODES.length; k++) if (!next_mode({ say: () => {} })) break;
      } catch (e) {}
      const msg = "Mistletoe focus is ON: only the Grinch event interrupts it (set(\"mistletoe_focus\",\"off\") stops it). " + CFG.BATCH + " exchanges per visit" + (ctx.merchant ? ", Mass Exchange++ before every exchange" : "");
      ctx.say(msg, "#51D2E1");
      try { console.log("[" + character.name + "] " + msg); } catch (e) {}
    }
    try {
      // 1) rewards Gabriel buys
      if (sell_slots(ctx).length) {
        await sell_trip(ctx);
        return true;
      }
      // 1b) Merchant: not enough bag room for a full batch - his normal loop (tidy, bank, compound, upgrade) makes room first
      if (ctx.merchant && now() >= (M.yield_ok || 0) && free_slots() < CFG.HOUSEKEEP_FREE && !keep_slots().length) { // (rewards that belong in the bank are stored first, below)
        M.yield_until = now() + CFG.HOUSEKEEP_MS;
        M.yield_ok = M.yield_until + CFG.HOUSEKEEP_GAP_MS;
        const msg = "Mistletoe focus: only " + free_slots() + " free bag slots - the normal bank / tidy / compound routine runs for " + Math.round(CFG.HOUSEKEEP_MS / 60000) + " min to make room";
        ctx.say(msg, "#E0A040");
        try { console.log("[" + character.name + "] " + msg); } catch (e) {}
        return false;
      }
      // 2) mistletoes in the bag, with room for the rewards: exchange; rewards that stay (Raw Emerald, ...) are banked when the room runs short
      if (bag_q(CFG.ITEM) > 0) {
        if (free_slots() - 1 < CFG.BATCH && keep_slots().length) {
          const ok = await fetch_bank_only(ctx);
          if (ok) return true;
        }
        await exchange_batch(ctx);
        return true;
      }
      // 3) nothing to exchange: a stack from the bank
      await fetch_stack(ctx);
      return true;
    } catch (e) {
      ctx.say("Mistletoe: error " + ((e && e.message) || e), "#CF575F");
      M.pause_until = now() + 15000;
      return true;
    }
  }
  // a bank visit only to make room (keeps the stack in the bag)
  async function fetch_bank_only(ctx) {
    if (ctx.label) ctx.label("Mistletoe: storing rewards in the bank");
    const r = character.map === "bank" ? {} : await guarded(() => ctx.travel("bank", CFG.TRAVEL_MS, "mistletoe: storing rewards"));
    if (r.failed || character.map !== "bank") {
      M.pause_until = now() + CFG.RETRY_MS;
      return false;
    }
    await call(() => wait_for(() => character.bank, 8000));
    const n = await bank_deposit(ctx);
    if (n) ctx.say("Mistletoe: stored " + n + " reward stack(s) / item(s) in the bank");
    return true;
  }

  return { step, on, grinch_active, CFG, M, _test: { sell_slots, keep_slots, reward_names, free_slots } };
})();
