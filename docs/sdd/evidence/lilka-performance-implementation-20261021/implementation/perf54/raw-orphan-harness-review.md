# RAW orphan and native foreground harness contracts

Focused local validation: `raw-orphan-pressure.test.ts` passed 1 case (artifact DllTp7); `acp-native-pressure.test.ts` passed 9 cases (artifact dXCqm4). These are component/harness results, not packaged acceptance.

The new stopped-database lane creates a fresh conversation through the normal API and seeds only that migrated private database while the app is stopped. It records a running user/run/trace/call and 6,003 confirmed original parts: 2,000 calls, refinements and results of exactly 4,096 UTF-8 bytes, plus narrative/reasoning. It deliberately omits a provider finish packet and labels this a synthetic stopped-database prefix rather than a literal SIGKILL.

The component fixture uses the real MessageEntity schema and destroys/reinitializes the file SQLite DataSource between two recovery passes. It checks stable user, assistant, run, trace and call identities, owner/principal/anchor, failed canonical reference, exact full-part digest and all batch identities/digests/ranges. Negative cases reject foreign user/call IDs, changed ledger/content digests and a mismatched resend policy. `runtime_restart` deliberately permits explicit user resend (`canResend=1`, recovery service contract); this does not authorize automatic provider redispatch.

The packaged helper requires exact SQL terminal recovery before invoking UI/details/export checks. Its endpoint-health probes and provider-work identity fences before/after boots and quiescence ensure the fixture remains observable and no inference/session work appears. JSON/Markdown export equality with private RAW is asserted only for this synthetic secret-free fixture; public export representation remains redacted.

The native campaign now captures resource diagnostics while the work chat is mounted, navigates the actual renderer to `about:blank`, and requires strict transport settlement plus zero live transport connections afterward. This is a foreground-closed quiet measurement. It does not reinterpret a 4-KiB active UI subscription owner as a leak or subtract that owner from the original oracle.

Frontend independently reviewed the final harness and signed off. Packaged execution, complete wiring and the full manifest run remain root-owned.
