#!/usr/bin/env bash
# Project: MONEYPENNY | Version: 0.5.8 | Change ID: unverified (W2) | Date: 2026-12-20 | Purpose: the new test must FAIL on the base commit, for the forbidden-word reason.
# Usage: bash tools/base-proof.sh test/payer-wording.test.js "forbidden word found"   (run in a checkout of the base commit that has the new test file copied in)
set -uo pipefail
file="$1"
marker="$2"
out=$(node --test "$file" 2>&1)
rc=$?
echo "$out" | grep -E "^# (tests|pass|fail)|forbidden word found" | head -n 20
if [ "$rc" -eq 0 ]; then echo "BASE PROOF FAILED: the new test passes on the base commit"; exit 1; fi
if ! grep -q "$marker" <<<"$out"; then echo "BASE PROOF FAILED: the failure is not the forbidden-word check"; exit 1; fi
echo "BASE PROOF OK: the new test fails on the base commit with: $marker"
