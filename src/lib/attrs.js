
// ============================== AL.attrs: new attribute points go into the main stat (2026-12-05) ==============================
// The server awards 10 attribute points per level (page script js/attribute_points.js, attribute_client). The Ranger, the Warrior and the Priest have all
// of theirs in Dexterity / Strength / Intelligence, so new points follow. Allocating is free; only a reset costs gold, and nothing here ever resets.
AL.attrs = (function () {
  "use strict";
  const { call } = AL;
  function unspent(ch) {
    const b = ch && ch.attribute_build;
    if (!b || !b.allocated || !(Number(ch.level) > 0)) return 0;
    const spent = Object.values(b.allocated).reduce((a, n) => a + (Number(n) || 0), 0);
    return Math.max(0, ch.level * 10 - spent);
  }
  // env: stat ("dex" | "str" | "int"), say, alive(), busy() -> true while fighting
  function start(env) {
    let running = false, wait_until = 0;
    async function tick() {
      if (running || !env.alive() || character.rip || AL.now() < wait_until || (env.busy && env.busy())) return;
      const client = parent && parent.attribute_client;
      if (!client || !client.allocate || !unspent(character)) return;
      running = true;
      try {
        const state = await client.read(); // the server's own count decides
        const n = Math.floor(Number(state && state.unspent) || 0);
        if (n > 0) {
          await client.allocate({ [env.stat]: n });
          env.say("ATTRIBUTES: put " + n + " new point(s) into " + env.stat, "#5BCB5B");
        }
        wait_until = AL.now() + 60000;
      } catch (e) {
        const why = (e && e.message) || String(e);
        env.say("ATTRIBUTES: could not allocate (" + why + ") - trying again in 10 min", "#E1A951");
        wait_until = AL.now() + 600000;
        if (why === "recover_previous_attribute_operation") await call(() => client.recover());
      } finally {
        running = false;
      }
    }
    const timer = setInterval(() => (env.alive() ? tick() : clearInterval(timer)), 30000);
    return { tick };
  }
  return { unspent, start };
})();
