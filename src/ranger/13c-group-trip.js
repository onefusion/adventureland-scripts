  // ============================ GROUP TRIP (Sean 2026-12-06) ============================
  // No more solo potion / junk runs. When anybody needs the Merchant (courier_check finds the reason) the WHOLE party goes together:
  //   hold   everybody stops pulling: the Warrior and the Priest fight only what is already on the party, no Agitate / War Cry; I shoot
  //          normal attacks only (no 3shot / 5shot, so nothing new wakes up) and do not walk on. The leader's party_state carries hold:true.
  //          Ends when nobody is under attack (every member reports calm in party_level) or after GROUP_HOLD_MAX_MS.
  //   go     everybody is told to retreat (the Warrior and the Priest cast town and follow), I cast town and run the normal courier trip
  //          for the whole party (collect, Merchant job, hand out) with the others standing next to me.
  //   back   after the hand-out I walk back to the field, the others follow, and the retreat is lifted.
  const group_on = () => CFG.GROUP_TRIP && is_leader() && CFG.PARTY_MEMBERS.length > 0;
  const group_mates = () => CFG.PARTY_MEMBERS.concat(CFG.PARTY_SUPPORT).filter((n) => n !== character.name);
  const my_calm = () => AL.engage.attackers(parent.entities, party_all(), character, 700).length === 0;
  // names that must be calm before we leave: every member that reported lately and is on my map
  function group_uncalm() {
    const out = [];
    if (!my_calm()) out.push(character.name);
    for (const n of group_mates()) {
      const e = R.levels[n];
      if (!e || now() - e.at > CFG.GROUP_CALM_FRESH_MS || e.map !== character.map) continue;
      if (e.calm === false) out.push(n);
    }
    return out;
  }
  function group_start(why, members, gear) {
    if (R.group || R.trip || R.courier || R.ladder) return false;
    R.group = { phase: "hold", why, members, gear: !!gear, since: now(), said_at: 0 };
    R.state_sent_at = 0; // the hold goes out with the next party_state
    say("GROUP TRIP: " + why + " - holding: no new pulls, normal attacks only, until nobody is under attack; then everybody goes to town together", "#51D2E1");
    return true;
  }
  function group_tick() {
    const g = R.group;
    if (!g) return;
    if (character.rip) return group_end("the leader died");
    if (g.phase !== "hold") return;
    const waiting = group_uncalm();
    const late = now() - g.since >= CFG.GROUP_HOLD_MAX_MS;
    if (waiting.length && !late) {
      if (now() - g.said_at > 15000) {
        g.said_at = now();
        say("GROUP TRIP: waiting for " + waiting.join(", ") + " to get out of the fight (" + Math.round((now() - g.since) / 1000) + " s)", "#E1A951");
      }
      return;
    }
    if (waiting.length) say("GROUP TRIP: " + waiting.join(", ") + " still in a fight after " + Math.round(CFG.GROUP_HOLD_MAX_MS / 1000) + " s - going anyway", "#CF575F");
    g.phase = "go";
    R.state_sent_at = 0; // hold off
  }
  // the step: everybody retreats, then I run the courier trip as a trip of my own with the others beside me
  async function group_go() {
    const g = R.group;
    if (!g || g.phase !== "go") return true;
    g.phase = "trip";
    const id = AL.job_id("c");
    R.trip = { id, courier: character.name, at: now(), self: true, group: true };
    const ms = Math.min(CFG.COURIER_MAX_MS, 540000);
    for (const n of group_mates()) call(() => send_cm(n, { type: "retreat", ms, spot: false }));
    say("GROUP TRIP: " + g.why + " - everybody to town now", "#51D2E1");
    await use_town();
    courier_message(character.name, { type: "courier_go", id, members: g.members || {}, gear: g.gear });
    return true;
  }
  // the trip is over (or failed): lift the retreat so everybody goes back to the field together
  function group_end(why) {
    if (!R.group) return;
    R.group = null;
    for (const n of group_mates()) call(() => send_cm(n, { type: "retreat", ms: 0 }));
    R.state_sent_at = 0;
    say("GROUP TRIP over" + (why ? " (" + why + ")" : "") + " - back to the field together", "#5BCB5B");
  }
