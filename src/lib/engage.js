
// ============================== AL.engage: when to open fire, who to kill first, when a multishot is safe (2026-12-05) ==============================
// Sean 2026-12-05 (attribute-point server): the Priest is slower than the others, so the Ranger and the Warrior wait for her before they attack,
// unless one of them is being attacked. Whoever is attacked makes killing that monster the task, except on a run back to town (or to the Grinch).
// Multishot is allowed all the time; it is held back only when the monsters that would SURVIVE the volley and come to the Ranger exceed his courage.
// Everything here is pure (no game calls); tested in tests/engage_unit.js.
AL.engage = (function () {
  "use strict";
  const finite = (v) => v !== null && v !== undefined && v !== "" && Number.isFinite(Number(v));
  const dist = (a, b) => Math.hypot(Number(a.x) - Number(b.x), Number(a.y) - Number(b.y));
  const live = (e) => !!e && e.type === "monster" && !e.dead && !e.rip && e.visible !== false;

  // the monsters that are targeting anybody in `names`, nearest to `me` first; `radius` (px, from me) is optional
  function attackers(entities, names, me, radius) {
    const out = [];
    for (const id in entities || {}) {
      const e = entities[id];
      if (!live(e) || !e.target || (names || []).indexOf(e.target) === -1) continue;
      if (radius && me && dist(me, e) > radius) continue;
      out.push(e);
    }
    if (me) out.sort((a, b) => dist(me, a) - dist(me, b));
    return out;
  }
  // which attacker to kill first: the preferred one (the tank's focus) if it is attacking, else the lowest HP among those in range, else the nearest
  function first_attacker(list, in_range, prefer_id) {
    if (!list || !list.length) return null;
    const pref = prefer_id && list.find((e) => e.id === prefer_id);
    if (pref && (!in_range || in_range(pref))) return pref;
    let best = null;
    for (const e of list) {
      if (in_range && !in_range(e)) continue;
      if (!best || (Number(e.hp) || 0) < (Number(best.hp) || 0)) best = e;
    }
    return best || list[0];
  }

  // the game's armor curve (old_common_functions.js damage_multiplier)
  function damage_multiplier(defense) {
    const d = Number(defense) || 0;
    const c = (v, cap) => Math.max(0, Math.min(cap, v));
    return Math.min(1.32, Math.max(0.05,
      1 - (c(d, 100) * 0.001 + c(d - 100, 100) * 0.001 + c(d - 200, 100) * 0.00095 + c(d - 300, 100) * 0.0009 + c(d - 400, 100) * 0.00082 +
        c(d - 500, 100) * 0.0007 + c(d - 600, 100) * 0.0006 + c(d - 700, 100) * 0.0005 + Math.max(0, d - 800) * 0.0004) +
      c(-d, 50) * 0.001 + c(-50 - d, 50) * 0.00075 + c(-100 - d, 50) * 0.0005 + Math.max(0, -150 - d) * 0.00025));
  }
  // does one volley shot kill it? (10% margin: damage varies, and some monsters evade)
  function volley_kills(e, o) {
    const m = ((o.monsters || {})[e.mtype]) || {};
    const armor = finite(e.armor) ? Number(e.armor) : Number(m.armor) || 0;
    if (Number(e.evasion || m.evasion) > 10 || Number(e.avoidance || m.avoidance) > 10) return false;
    const dmg = (Number(o.attack) || 0) * (Number(o.mult) || 0) * damage_multiplier(armor - (Number(o.apiercing) || 0));
    const hp = finite(e.hp) ? Number(e.hp) : Number(m.hp) || Infinity;
    return hp <= dmg * 0.9;
  }
  // Picks the `n` monsters of a 3shot / 5shot, or null when the volley is not safe.
  //   o: { main (the target, always included), candidates (monsters in range), n, attack, mult, apiercing, monsters (G.monsters),
  //        me (my name), tank (the Warrior's name), courage, mcourage, entities (parent.entities, for the monsters already on me) }
  // Safe = after the volley, the monsters on me (those already on me plus the survivors nobody else holds) stay within my courage. "pure" damage ignores courage.
  // A volley that adds nobody to the pile is always allowed, even while I am already over my courage.
  function volley(o) {
    const mons = o.monsters || {};
    const pool = (o.candidates || []).filter(live);
    if (o.main && live(o.main) && pool.indexOf(o.main) === -1) pool.unshift(o.main);
    if (pool.length < o.n) return null;
    const rank = (e) => (e === o.main ? 0 : volley_kills(e, o) ? 1 : e.target === o.me ? 2 : o.tank && e.target === o.tank ? 3 : e.target ? 4 : 5);
    const chosen = pool.map((e, i) => ({ e, i, r: rank(e) })).sort((a, b) => a.r - b.r || a.i - b.i).slice(0, o.n).map((x) => x.e);
    const on = { phys: 0, mag: 0 };
    let pulled = 0;
    const count = (e) => {
      const t = (mons[e.mtype] || {}).damage_type;
      if (t === "pure") return false;
      if (t === "magical") on.mag++;
      else on.phys++;
      return true;
    };
    const all = Object.values(o.entities || {}).filter(live);
    for (const e of all) if (e.target === o.me && !(chosen.indexOf(e) !== -1 && volley_kills(e, o))) count(e);
    for (const e of chosen) {
      if (e.target || volley_kills(e, o)) continue; // already someone's (mine was counted above, the Warrior or another member keeps it), or dead after the volley
      if (count(e)) pulled++;
    }
    const courage = finite(o.courage) ? Number(o.courage) : 2;
    const mcourage = finite(o.mcourage) ? Number(o.mcourage) : 2;
    if (pulled && (on.phys > courage || on.mag > mcourage)) return null;
    return chosen;
  }

  // Waiting for the Priest. st ({}) lives with the caller.
  //   p: { t, me:{map,x,y}, priest:{map,x,y,rip}|null, online (she is known to be running), attacked (I or my fighting partner is a monster's target),
  //        near_px, max_wait_ms }
  // Returns { hold, say } - say is a line to log (or "").
  function priest_gate(st, p) {
    const q = p.priest;
    const here = !!q && !q.rip && q.map === p.me.map && dist(p.me, q) <= p.near_px;
    if (here || !p.online) {
      st.since = 0;
      st.gave_up = false;
      return { hold: false, say: "" };
    }
    if (p.attacked) return { hold: false, say: "" };
    if (st.gave_up) return { hold: false, say: "" };
    // a pause longer than a few seconds without being asked starts a new wait
    if (!st.since || p.t - (st.asked || 0) > 5000) {
      st.since = p.t;
      st.said = false;
    }
    st.asked = p.t;
    if (p.max_wait_ms && p.t - st.since >= p.max_wait_ms) {
      st.gave_up = true;
      return { hold: false, say: "PRIEST: still not here after " + Math.round(p.max_wait_ms / 1000) + " s - attacking without her until she is back" };
    }
    if (!st.said && p.t - st.since >= 3000) {
      st.said = true;
      return { hold: true, say: "PRIEST: holding fire until she is here (" + (!q ? "not in view" : q.rip ? "she is dead" : q.map !== p.me.map ? "on " + q.map : Math.round(dist(p.me, q)) + " px away") + ")" };
    }
    return { hold: true, say: "" };
  }
  return { attackers, first_attacker, damage_multiplier, volley_kills, volley, priest_gate };
})();
