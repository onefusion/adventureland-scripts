#!/bin/bash
# Runs the whole mock-world suite in two parallel shards (about 85 s on 2 CPUs).
#   tests/run_suite.sh   -> the dist/ build
# Extra: DUMP_LOGS=prefix writes <prefix>_s0.log / _s1.log with every log line of every scenario (diff two builds with it).
cd "$(dirname "$0")" || exit 1
export MERCHANT_FILE="dist/AutoMerchant v6.js" RANGER_FILE="dist/AutoRanger v6.js" PRIEST_FILE="dist/AutoPriest v6.js" WARRIOR_FILE="dist/AutoWarrior v6.js" LIB_FILE="dist/AL Libs v6.js"
tmp=$(mktemp -d)
for i in 0 1; do
  if [ -n "$DUMP_LOGS" ]; then export DUMP_LOGS="${DUMP_LOGS%%_s*}_s$i.log"; fi
  SHARD=$i/2 node v4_smoke.js > "$tmp/s$i.out" 2>&1 &
done
wait
cat "$tmp"/s0.out "$tmp"/s1.out | grep -v "^PASS" | grep -E "^FAIL|^   |^      |scenario\(s\) failed" | head -80
echo "passed: $(cat "$tmp"/s0.out "$tmp"/s1.out | grep -c '^PASS')  failed: $(cat "$tmp"/s0.out "$tmp"/s1.out | grep -c '^FAIL')"
