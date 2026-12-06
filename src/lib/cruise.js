// ============================== AL.cruise: the party travels at the Priest's speed (Sean 2026-12-05) ==============================
// The game's cruise(speed) only sets an UPPER cap on a character's speed (cruise(500) lifts it again). The Priest is the slowest of the party, so
// the Ranger and the Warrior are capped to her speed while they travel and the cap is lifted as soon as there is a fight, a retreat or low HP.
AL.cruise = (function () {
  "use strict";
  const { call, now } = AL;
  const LIFT = 500; // far above any real speed: removes the cap
  // env: say, alive(), priest (name of the Priest, or null when I AM the Priest: I only make sure I carry no cap), engaged() -> true while fighting /
  // retreating, hp_pct (below this share the cap is lifted), calm_ms (calm this long before the cap is applied again), max_fails
  function start(env) {
    const hp_pct = env.hp_pct === undefined ? 0.5 : env.hp_pct;
    const calm_ms = env.calm_ms === undefined ? 3000 : env.calm_ms;
    const max_fails = env.max_fails || 3;
    let applied = null, emitted_at = 0, fails = 0, known = 0, known_at = 0, calm_since = 0, said_at = 0, off = false;
    async function send(v, why) {
      emitted_at = now();
      if (typeof cruise !== "function") return;
      const r = await call(() => cruise(v));
      if (r.failed) {
        if (++fails >= max_fails) {
          off = true;
          env.say("CRUISE: the server did not accept cruise(" + v + ") " + fails + " times (" + (r.reason || "no reason") + ") - switched off, the party waits for the Priest as before", "#CF575F");
        }
        return;
      }
      fails = 0;
      const was = applied;
      applied = v;
      if ((was === null || (was === LIFT) !== (v === LIFT)) && now() - said_at > 60000) {
        said_at = now();
        env.say(v === LIFT ? "CRUISE: speed cap lifted (" + why + ")" : "CRUISE: speed capped at " + v + " to travel with the Priest", "#8AB4D0");
      }
    }
    function tick() {
      if (off || !env.alive() || character.rip) return;
      if (!env.priest) {
        if (applied !== LIFT && now() - emitted_at > 15000) send(LIFT, "I am the Priest");
        return;
      }
      const p = parent.entities && parent.entities[env.priest];
      if (p && p.map !== undefined ? p.map === character.map : !!p) {
        const s = Math.floor(Number(p.speed) || 0);
        if (s > 0) {
          known = s;
          known_at = now();
        }
      }
      let busy = false;
      try {
        busy = !!env.engaged();
      } catch (e) {}
      if (character.max_hp && character.hp / character.max_hp < hp_pct) busy = true;
      if (busy) calm_since = 0;
      else if (!calm_since) calm_since = now();
      const stale = !known || now() - known_at > 30 * 60000;
      let want = LIFT, why = "fight, retreat or low HP";
      if (stale) why = "the Priest's speed is not known yet";
      else if (!busy && now() - calm_since >= calm_ms) want = known;
      else if (!busy) want = applied === null ? LIFT : applied; // calm, but not for long enough yet: keep what is set
      if (want !== applied || now() - emitted_at > 60000) {
        if (now() - emitted_at < 1500) return;
        send(want, why);
      }
    }
    const timer = setInterval(() => (env.alive() ? tick() : clearInterval(timer)), 1000);
    return { tick, state: () => ({ applied, known }) };
  }
  return { start, LIFT };
})();
