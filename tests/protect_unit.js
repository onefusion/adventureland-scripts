// AL.protect unit check: node tests/protect_unit.js (after node build/build.js)
const fs = require("fs"), vm = require("vm");
const ctx = { console, setTimeout, clearInterval, Promise, Date, JSON, Math, Object, Array, Number, String, setInterval() {}, character: { name: "Dexy" }, parent: { entities: {} }, game_log() {} };
ctx.globalThis = ctx; vm.createContext(ctx);
const mod = { exports: {} };
vm.runInContext("(function(exports,module){" + fs.readFileSync("dist/AL Libs v6.js", "utf8") + "\n})", ctx)(mod.exports, mod);
let fails = 0; const ok = (c, m) => { console.log((c ? "ok   " : "FAIL ") + m); if (!c) fails++; };
const P = mod.exports.protect;
const uq = { protection_eligible: true, protection_fee: 33700, destruction_chance: 0.12, protected_destruction_chance: 0, final_chance: 0.56 };
ok(!P.advise({ kind: "upgrade", quote: uq, value: 200000 }).use, "protect upgrade: cheap item, not worth it");
ok(P.advise({ kind: "upgrade", quote: uq, value: 400000 }).use, "protect upgrade: over break-even, buy");
const cq = { protection_eligible: true, protection_fee: 257000, final_chance: 0.89 };
ok(!P.advise({ kind: "compound", quote: cq, value: 1000000 }).use && P.advise({ kind: "compound", quote: cq, value: 1300000 }).use, "protect compound: break-even about 1.17M per ingredient");
ok(!P.advise({ kind: "compound", quote: cq, value: 9e9, max_fee: 100000 }).use, "protect: fee cap");
ok(!P.advise({ kind: "upgrade", quote: { protection_eligible: false }, value: 9e9 }).use, "protect: not offered");
console.log(fails ? fails + " FAILED" : "all ok"); process.exit(fails ? 1 : 0);
