// ============================== AL.testmode: data gathering instead of normal automation (Sean 2026-12-05) ==============================
// While roster.test_mode.enabled (config.js) is true, every character skips its normal script completely: no farming, hunts, events, courier trips, selling,
// compounding, upgrading, lottery, donations, crafting or attribute spending.
//   Ranger / Warrior / Priest: park in town and download a data file; again whenever level, gear, bag or attributes change, or on the "Export data" button.
//   Merchant: one bank survey per build (also the "Run survey" button): reads the bank, takes upgrade / compound candidates to the upgrade NPC, asks the server for
//             PREVIEW QUOTES (what the upgrade window shows when items are selected), puts everything back and downloads the file.
// Nothing here upgrades, compounds, sells, destroys or exchanges anything. The only spending is scrolls the quotes need and the bank does not hold (capped).
// To leave test mode: set enabled: false, build, push - the characters pick the new build up by themselves.
AL.testmode = (function () {
  "use strict";
  const { now, d2, call, wait } = AL;
  const cfg = () => (AL.config.roster && AL.config.roster.test_mode) || {};
  const on = () => cfg().enabled === true;
  const FIELDS = ["name", "ctype", "level", "xp", "max_xp", "map", "x", "y", "hp", "max_hp", "mp", "max_mp", "attack", "heal", "frequency", "range", "speed", "str", "dex", "int", "vit", "for",
    "armor", "resistance", "apiercing", "rpiercing", "crit", "critdamage", "evasion", "reflection", "lifesteal", "manasteal", "mp_cost", "mp_reduction", "output", "courage", "mcourage", "pcourage",
    "xpm", "goldm", "luckm", "gold", "isize", "esize", "slots", "items", "s"];
  const copy = (v) => {
    try { return JSON.parse(JSON.stringify(v)); } catch (e) { return String(v); }
  };

  async function snapshot(extra) {
    const out = { taken_at: new Date().toISOString(), test_mode: 1, build: String(globalThis.__AL_BUILD || ""), G_version: G.version, character: {} };
    for (const k of FIELDS) if (character[k] !== undefined) out.character[k] = copy(character[k]);
    if (character.bank) out.character.bank = copy(character.bank);
    out.attribute_points = copy(await call(() => get_attribute_points())); // a read; nothing is allocated
    return Object.assign(out, extra || {});
  }
  function download(say, data) {
    const file = "snapshot_" + character.name + "_" + data.taken_at.slice(11, 19).replace(/:/g, "") + ".json";
    try {
      const doc = parent.document;
      const a = doc.createElement("a");
      a.href = parent.URL.createObjectURL(new parent.Blob([JSON.stringify(data)], { type: "application/json" }));
      a.download = file;
      if (doc.body && doc.body.appendChild) doc.body.appendChild(a);
      a.click();
      if (a.remove) a.remove();
      say("DATA SAVED: " + file + " (browser downloads folder; if the browser asks, allow multiple downloads)", "#5BCB5B");
      return true;
    } catch (e) {
      say("DATA NOT SAVED: " + ((e && e.message) || e), "#CF575F");
      return false;
    }
  }

  // town skill first (monsters interrupt it, so up to 3 tries), then walk to the spot
  async function park(say, mover, spot) {
    if (character.map === spot.map && d2(character, spot) <= 60) return true;
    for (let i = 0; i < 3 && (character.map !== spot.map || d2(character, spot) > 400); i++) {
      const from = { map: character.map, x: character.x, y: character.y };
      await call(() => stop());
      const r = await call(() => town());
      if (!r.failed) await call(() => wait_for(() => character.map !== from.map || d2(character, from) > 150, 12000));
      if (character.map !== from.map || d2(character, from) > 150) break;
      await wait(1000);
    }
    const r = await mover.travel(spot, 120000, "test mode parking spot");
    if (r.failed) say("Could not reach the parking spot: " + r.reason, "#CF575F");
    return !r.failed;
  }

  const bag_signature = () => JSON.stringify([character.level, character.str, character.dex, character.int, character.vit,
    Object.keys(character.slots || {}).sort().map((k) => { const i = character.slots[k]; return i ? k + i.name + (i.level || 0) + (i.stat_type || "") : ""; }),
    (character.items || []).map((i) => (i ? i.name + (i.level || 0) + "x" + (i.q || 1) : ""))]);

  // ---------------------------------------------------- the Merchant's bank survey
  const pack_names = (bank) => Object.keys(bank || {}).filter((k) => /^items\d+$/.test(k) && Array.isArray(bank[k])).sort();
  const free_slots = () => (character.items || []).filter((i) => !i).length;
  const bag_find = (name, level) => (character.items || []).reduce((a, i, n) => (i && i.name === name && (level === undefined || (i.level || 0) === level) ? a.concat(n) : a), []);
  function bank_find(name, level) {
    const found = [];
    for (const p of pack_names(character.bank)) character.bank[p].forEach((i, n) => { if (i && !i.l && i.name === name && (level === undefined || (i.level || 0) === level)) found.push({ pack: p, i: n, q: i.q || 1 }); });
    return found;
  }
  // which items to ask about: one entry per (kind, grade, level), up to per_key different items each
  function plan(items, c) {
    const counts = {}, chosen = [], per_key = {}, total = { upgrade: 0, compound: 0 };
    for (const i of items) if (i && !i.l && G.items[i.name]) counts[i.name + "|" + (i.level || 0)] = (counts[i.name + "|" + (i.level || 0)] || 0) + 1;
    for (const id of Object.keys(counts).sort()) {
      const [name, lv] = id.split("|"), level = Number(lv), def = G.items[name];
      const kind = def.upgrade ? "upgrade" : def.compound ? "compound" : "";
      if (!kind || (kind === "compound" && counts[id] < 3)) continue;
      const grade = item_grade({ name, level });
      if (!(grade >= 0 && grade <= 3)) continue;
      const key = kind + grade + "+" + level;
      if ((per_key[key] || 0) >= c.per_key || total[kind] >= c.max[kind]) continue;
      per_key[key] = (per_key[key] || 0) + 1;
      total[kind]++;
      chosen.push({ kind, name, level, grade, count: kind === "compound" ? 3 : 1, scroll: (kind === "upgrade" ? "scroll" : "cscroll") + grade });
    }
    return chosen;
  }

  async function open_bank(say, mover) {
    if (character.stand) await call(() => close_stand());
    if (character.map !== "bank") {
      const r = await mover.travel("bank", 0, "survey: bank");
      if (r.failed) return say("Survey: could not reach the bank: " + r.reason, "#CF575F"), false;
    }
    const r = await call(() => wait_for(() => character.bank, 8000));
    if (r.failed || !character.bank) return say("Survey: bank data never loaded", "#CF575F"), false;
    return true;
  }
  async function take(place) {
    const before = free_slots();
    const r = await call(() => bank_retrieve(place.pack, place.i));
    if (r.failed) return false;
    return !(await call(() => wait_for(() => !character.bank[place.pack][place.i] || free_slots() < before, 4000))).failed;
  }
  // store every bag slot that was empty when the survey started
  async function put_back(say, was_empty) {
    for (const n of was_empty) {
      if (!character.items[n]) continue;
      const r = await call(() => bank_store(n));
      if (!r.failed) await call(() => wait_for(() => !character.items[n], 4000));
      if (character.items[n]) say("Survey: could not put " + character.items[n].name + " back in the bank (left in the bag)", "#CF575F");
    }
  }

  async function survey(say, mover, c) {
    const report = { planned: [], quotes: [], skipped: [], scroll_gold: 0 };
    if (!(await open_bank(say, mover))) return null;
    const was_empty = (character.items || []).map((i, n) => (i ? -1 : n)).filter((n) => n >= 0);
    report.bank_before = copy(character.bank);
    const everything = pack_names(character.bank).reduce((a, p) => a.concat(character.bank[p]), (character.items || []).slice());
    const todo = plan(everything, c);
    report.planned = todo.map((t) => t.kind + " " + t.name + " +" + t.level);
    say("SURVEY: " + todo.length + " item(s) to quote (previews only)", "#51D2E1");
    const quoter = parent.enhancement_client;
    if (!quoter || typeof quoter.quote !== "function") {
      say("Survey: the page has no enhancement_client.quote - bank data only", "#CF575F");
      return report;
    }
    const no_scroll = {};
    let guard = 0;
    while (todo.length && guard++ < 40) {
      if (!(await open_bank(say, mover))) break;
      // scrolls: from the bank when it holds them, otherwise remembered for buying
      const buy_list = [];
      for (const s of Array.from(new Set(todo.map((t) => t.scroll)))) {
        if (bag_find(s).length || no_scroll[s]) continue;
        const b = bank_find(s)[0];
        if (b && free_slots() > 5) await take(b);
        else if (!b) buy_list.push(s);
      }
      if (guard === 1) for (const o of ["offeringp", "offering", "offeringx"]) { const b = !bag_find(o).length && bank_find(o)[0]; if (b && free_slots() > 8) await take(b); }
      const batch = [];
      for (let k = 0; k < todo.length; ) {
        const t = todo[k], here = bag_find(t.name, t.level), need = t.count - here.length;
        if (need > 0 && free_slots() - need < 3) { k++; continue; }
        let ok = true;
        const places = bank_find(t.name, t.level);
        for (let n = 0; n < need; n++) if (!places[n] || !(await take(places[n]))) { ok = false; break; }
        todo.splice(k, 1);
        if (ok) batch.push(t);
        else report.skipped.push(t.name + " +" + t.level + ": could not be taken out of the bank");
      }
      if (!batch.length) break;
      // buy the missing scrolls, one of each, inside the cap
      const wanted = buy_list.filter((s) => batch.some((t) => t.scroll === s) && !bag_find(s).length);
      const price = (s) => (G.items[s] && G.items[s].g) || Infinity;
      const affordable = [];
      let cost = 0;
      for (const s of wanted) {
        if (G.items[s] && G.items[s].buy !== false && report.scroll_gold + cost + price(s) <= c.max_scroll_gold) { affordable.push(s); cost += price(s); }
        else no_scroll[s] = "over the " + c.max_scroll_gold + " gold cap or not for sale";
      }
      if (cost > character.gold) await call(() => bank_withdraw(Math.ceil(cost - character.gold)));
      if (affordable.length) {
        await mover.travel(find_npc("scrolls"), 0, "survey: scrolls");
        for (const s of affordable) {
          const before = character.gold;
          const r = await call(() => buy_with_gold(s, 1));
          if (!r.failed) await call(() => wait_for(() => bag_find(s).length, 4000));
          if (bag_find(s).length) { report.scroll_gold += Math.max(0, before - character.gold) || price(s); say("SURVEY: bought 1x " + s, "#E0A040"); }
          else no_scroll[s] = "could not be bought: " + (r.reason || "?");
        }
      }
      const went = await mover.travel(find_npc("newupgrade"), 0, "survey: upgrade NPC");
      if (went.failed) say("Survey: could not reach the upgrade NPC: " + went.reason, "#CF575F");
      for (const t of batch) {
        const s = bag_find(t.scroll)[0], at = bag_find(t.name, t.level);
        if (s === undefined || at.length < t.count) { report.skipped.push(t.name + " +" + t.level + ": " + (s === undefined ? "no " + t.scroll + " (" + (no_scroll[t.scroll] || "?") + ")" : "item missing")); continue; }
        const offers = [null];
        for (const o of ["offeringp", "offering", "offeringx"]) { const n = bag_find(o)[0]; if (n !== undefined) offers.push(n); }
        for (const off of offers) {
          const data = { scroll_num: s, offering_num: off, clevel: t.level };
          if (t.kind === "upgrade") data.item_num = at[0];
          else data.items = at.slice(0, 3);
          const reply = await call(() => quoter.quote(t.kind, data)); // quote() always sends calculate: true
          report.quotes.push({ kind: t.kind, item: t.name, level: t.level, grade: t.grade, scroll: t.scroll, offering: off === null ? "" : character.items[off].name, reply: copy(reply) });
          await wait(c.quote_gap_ms);
        }
      }
      say("SURVEY: " + report.quotes.length + " quote(s) so far, " + todo.length + " item(s) left", "#51D2E1");
      if (!(await open_bank(say, mover))) break;
      // items go back after every batch; scrolls and offerings stay in the bag until the end
      for (const n of was_empty) {
        const i = character.items[n];
        if (i && !/scroll|^offering/.test(i.name)) await put_back(say, [n]);
      }
    }
    if (await open_bank(say, mover)) {
      await put_back(say, was_empty);
      report.bank_after = true;
    }
    report.skipped = report.skipped.concat(todo.map((t) => t.name + " +" + t.level + ": not reached"));
    return report;
  }

  // env: { tag, alive, slot, restart }
  function run(env) {
    const c = Object.assign({ per_key: 2, max: { upgrade: 40, compound: 20 }, max_scroll_gold: 2000000, quote_gap_ms: 700, tick_ms: 5000, change_gap_ms: 60000 }, cfg());
    const say_log = AL.logger(env.tag);
    const say = (m, color) => {
      say_log(m, color);
      try { console.log("[" + env.tag + "] " + m); } catch (e) {}
    };
    const merchant = env.tag === "Merchant";
    const roster = AL.config.roster;
    const mover = AL.mover({ say, default_ms: 120000 });
    const spots = c.spots || { Ranger: { map: "main", x: -170, y: 55 }, Warrior: { map: "main", x: -190, y: 75 }, Priest: { map: "main", x: -150, y: 75 }, Merchant: { map: "main", x: -115, y: -5 } };
    const T = { busy: "", sig: "", saved_sig: "", saved_at: 0, force: true, survey_now: false };
    say("TEST MODE: normal automation is off - this character only gathers data", "#E0A040");
    try { set_message("TEST MODE"); } catch (e) {}
    try { add_top_button("al_export", "Export data", () => (T.force = true)); } catch (e) {}
    if (merchant) {
      try { add_top_button("al_survey", "Run survey", () => (T.survey_now = true)); } catch (e) {}
      let done = "";
      try { done = String(get("al_testmode_survey") || ""); } catch (e) {}
      T.survey_now = done !== String(globalThis.__AL_BUILD || "-");
    } else {
      // characters still running the previous build only pick this one up when told: ask them to reload now (ignored by anyone already in test mode)
      const all = [roster.leader].concat(roster.followers, [roster.warrior, roster.priest]).map((m) => m.name).filter((n) => n !== character.name);
      for (const n of all) call(() => send_cm(n, { type: "ctl", cmd: "reload_now" }));
    }
    AL.reengage_button({ say, slot: env.slot, restart: env.restart });
    if (AL.update && roster.update && roster.update.enabled !== false) {
      const upd = AL.update.create({ say, cfg: roster.update, current: () => String(globalThis.__AL_BUILD || ""), can_reload: () => T.busy, reload: () => AL.reengage({ say, slot: env.slot, restart: env.restart }) });
      const timer = setInterval(() => (env.alive() ? upd.tick() : clearInterval(timer)), 5000);
    }
    async function step() {
      if (character.rip) return void (await call(() => respawn()));
      if (merchant && T.survey_now) {
        T.survey_now = false;
        T.busy = "the survey is running";
        const report = await survey(say, mover, c);
        if (!report) return;
        if (!character.bank) await open_bank(say, mover);
        if (download(say, await snapshot({ survey: report }))) {
          try { set("al_testmode_survey", String(globalThis.__AL_BUILD || "-")); } catch (e) {}
          T.saved_sig = "";
          T.force = false;
        }
        say("SURVEY DONE: " + report.quotes.length + " quote(s), " + report.skipped.length + " skipped, " + report.scroll_gold + " gold spent on scrolls", "#5BCB5B");
        await park(say, mover, spots.Merchant);
        return;
      }
      T.busy = "parking";
      if (!(await park(say, mover, spots[env.tag]))) return;
      T.busy = "";
      const sig = bag_signature();
      const settled = sig === T.sig;
      T.sig = sig;
      if (T.force || (!merchant && settled && sig !== T.saved_sig && now() - T.saved_at >= c.change_gap_ms)) {
        T.force = false;
        T.busy = "saving data";
        download(say, await snapshot());
        T.saved_sig = sig;
        T.saved_at = now();
      }
    }
    (async () => {
      await wait(3000);
      while (env.alive()) {
        try { await step(); } catch (e) { say("ERROR: " + ((e && e.message) || e), "#CF575F"); }
        T.busy = "";
        await wait(c.tick_ms);
      }
    })();
    return T;
  }
  return { on, run, plan };
})();
