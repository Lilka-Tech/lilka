# Desktop component/contract CI runner

Runner: `test/harness/desktop/runner/run-ci-contracts.mjs`. Inventory: `test/harness/desktop/desktop-ci-manifest.json` (76 files in 10 groups). README documents invocation, private per-file ownership, budgets, explicit host contracts, zero-test failure and platform gate. No package scripts were changed.

Executed validations:

- Initial runner smoke: six separate files, 31 tests passed (self-contract plus HTTP/ACP/data/team fixtures).
- Final host ownership/isolation/restart/resource contracts plus ACP process/warm/setup/diagnostic suites: 17 files, 68 tests passed, zero failures. Report: `desktop-ci-host-acp-final.json`.
- Final runner self-contract under H01: one file, four tests passed, including private nested environment writes and canonical Node inheritance with stripped PATH. Report: `desktop-ci-self-final.json`.

An initial host attempt exposed missing Node in the sanitized nested PATH; runtime discovery now happens before stripping, only canonical absolute `LILKA_HARNESS_NODE_PATH` is inherited, and supervisor validates the regular file. Another attempt exposed macOS Unix socket path limits when nesting the long system TMPDIR. The outer macOS environment now starts under /tmp, while nested environments retain their private parent TMPDIR to respect inherited H01 write restrictions. Both failures were corrected and the final host retake passed.

The duplicate full runner was interrupted with SIGINT and completed owned cleanup after the root task reported its own full run in progress. This evidence does not claim a full 76-file run or packaged acceptance. Root owns full-run reconciliation; frontend supplied five additional essential files after the first 71-file inventory had been loaded. No failing test was removed from the inventory.
