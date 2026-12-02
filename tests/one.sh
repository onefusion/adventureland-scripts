#!/bin/bash
# Run ONE scenario (name prefix) against the dist build:  bash tests/one.sh SS1
# LOGN=60 shows more log lines of a failing scenario; add -v to see every check.
cd "$(dirname "$0")" || exit 1
export MERCHANT_FILE="dist/AutoMerchant v6.js" RANGER_FILE="dist/AutoRanger v6.js" PRIEST_FILE="dist/AutoPriest v6.js" WARRIOR_FILE="dist/AutoWarrior v6.js" LIB_FILE="dist/AL Libs v6.js"
node v4_smoke.js "$1" ${3:-}
