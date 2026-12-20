#!/usr/bin/env bash
# Project: MONEYPENNY | Version: 0.5.8 | Change ID: unverified (W2) | Date: 2026-12-20 | Purpose: each mutation must be caught by the new test.
# Usage: bash tools/mutation-check.sh A|B|C   (run from the repository root on a clean checkout)
set -uo pipefail
m="$1"
node tools/mutate.mjs "$m" || { echo "MUTATION $m NOT APPLIED"; exit 1; }
out=$(node --test test/payer-wording.test.js 2>&1)
rc=$?
echo "$out" | grep -E "^# (tests|pass|fail)|forbidden word found" | head -n 20
if [ "$rc" -eq 0 ]; then echo "MUTATION $m SURVIVED: the new test passed with the word back in"; exit 1; fi
if ! grep -q "forbidden word found" <<<"$out"; then echo "MUTATION $m: test failed, but not on the forbidden-word check"; exit 1; fi
echo "MUTATION $m CAUGHT"
