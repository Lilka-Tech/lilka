# Linux provider fixture alignment — 2026-09-19

`test/integration/server/lilka/history-linux-providers.integration.test.ts` now targets the supported operational ai-memory 2.0.3 binary at `/opt/memory/operational/ai-memory`. The retired investigative engine and its MemPalace-specific tools were removed from this fixture; product code was not changed.

All operational assertions remain: separate user and project scopes, real write/read, disconnect and restart with persisted readback, rejection of cross-scope marker leakage, project root changes hiding the original marker, and readback from the original project root afterward. The existing Linux plus `LILKA_HISTORY_LINUX_PROVIDERS=1` condition and 60-second timeout are unchanged.

No `bootstrapLinux` or `bootstrap-linux` symbol/script is present in the current repository, including `.cursor`, `docs`, `test`, and infrastructure files searched with ignored files included. The fixture's own `resolveInstalled` bootstrap no longer has any MemPalace branch and requires only the ai-memory binary. No Linux dependency was installed and no Linux runtime was invoked on this Mac.

Validation:

- Focused Biome formatter/lint: passed (`native-linux-provider-biome.log`).
- `bun run typecheck`: passed (`native-linux-provider-typecheck.log`).
- Focused Linux fixture plus existing runtime catalog unit suite: **5 passed, 1 existing platform skip, 0 failed, 6 assertions** (`native-linux-provider-catalog.log`). The executed Mac catalog test explicitly verifies that the removed investigative backend is rejected.

The provider fixture still requires a Linux runner with ai-memory 2.0.3 installed in its expected local path before its integration behavior can be claimed as verified on Linux. This remains a platform validation pending item, not an additional skip or a product fallback.
