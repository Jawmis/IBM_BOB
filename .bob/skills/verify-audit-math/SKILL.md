---
name: verify-audit-math
description: Use when editing lib/audit-engine/ or lib/extractor/ — runs npm test to verify 0 false positives and 100% recall against data/expected_leakage.json.
---

# Verify Audit Math

Activate this skill whenever any file under `lib/audit-engine/` or `lib/extractor/` is modified.
The goal is to confirm the deterministic engine still produces 100% recall and 0 false positives against the benchmark ground truth.

## Steps

1. **Run the full test suite.**

   Use `execute_command` to run:
   ```
   npm test
   ```
   from the workspace root.

2. **Interpret the results.**

   - If all tests pass (exit code 0): confirm "✅ Audit math verified — 35/35 tests passing, 0 false positives." (adjust count if tests have been added).
   - If any test fails: immediately identify whether the failure is in `lib/audit-engine/audit-engine.test.ts` (unit rules) or `scripts/benchmark.test.ts` (precision/recall).

3. **If the benchmark precision/recall test fails:**

   - Check the error message for which of the 10 planted errors is now missed (recall failure) or which clean invoices are incorrectly flagged (false positives).
   - If a recall failure: a rule in `lib/audit-engine/rules/` is too lenient. Tighten the condition.
   - If a false positive: a rule is too aggressive. The clean invoices in `scripts/seed-benchmark.ts` are spread across distinct billing periods — if periods were accidentally shared with error invoices, that is the likely cause.
   - After any fix, re-run `npm test` to confirm.

4. **If a unit rule test fails:**

   - Check boundary cases: exact-at-cap (should be null), 1-cent-over-cap (should fire).
   - For `checkVolumeDiscount`: spend must be `>=` threshold, not `>`.
   - For `checkDuplicate`: cross-invoice check requires identical line-item signatures (skuOrRole + quantity + unitPriceCents), not just matching subtotalCents.
   - After fixing, re-run `npm test`.

5. **Also regenerate ground truth if seed data changed.**

   If `scripts/seed-benchmark.ts` was modified, run:
   ```
   npm run seed
   ```
   This regenerates `data/expected_leakage.json`. Then re-run `npm test` to confirm the new ground truth passes.

## Critical constraints to remember

- ALL money is integer cents — never floating-point dollars.
- `Math.round` is the only rounding function; never `Math.floor` or `Math.ceil`.
- `lib/audit-engine/` rules are pure sync functions — no async, no DB, no LLM.
- `seedBenchmark()` resets `_idCounter = 1` — always call it fresh in each test run.
- Mock `ExtractedRules` in `lib/extractor/contract.ts` import directly from `scripts/seed-benchmark.ts` — they are guaranteed to stay in sync with benchmark data.
