# Native mutation regression evidence — 2026-09-19

The native mutation gate passed on isolated Linux arm64 with the CI toolchain: Rust 1.98.1, cargo-mutants 25.3.1, and Bun 1.4.2. All 433 mutants were evaluated: 213 caught, 206 survived, 14 noncompiling, zero timeouts and zero internal compiler errors. Score **50.83532219570406%** exceeds the unchanged **49%** baseline. The full mutation phase took 2m46s and the gate exited 0.

## Cause and repair

The original composite mutation run completed TypeScript mutation (64.50%, break threshold 61), then failed before native mutation because cargo-mutants parsed an ignored local `.cargo/mutants.toml` containing unsupported `jobs = 2`. Both installed cargo-mutants 27.1.0 and CI-pinned 25.3.1 reject that key. `git check-ignore` identifies the repository `.*` ignore rule; this configuration was not checked in.

The tracked native runner now passes `--no-config`, `--jobs 4`, `--timeout-multiplier 4`, and `--minimum-test-timeout 120`. It therefore preserves execution bounds and does not inherit local exclusions. Full scope is 433 mutants, including 38 in `memory-sandbox.rs`, 386 in `lib.rs`, and 9 in `history_lock.rs`. The ignored local file's original contents were restored; it is not part of the tracked patch. The mutation baseline was not edited and no mutants or tests were suppressed.

The first Linux attempt used Rust 1.90.0 and produced four internal compiler errors reported by cargo-mutants as noncompiling mutants. Its score 48.9157% is **not valid gate evidence**. A second attempt was stopped after further compiler crashes. Inspection of `.github/actions/setup-ci/action.yml` established Rust 1.98.1 as the CI version. The final run used that version, produced zero compiler crashes, and classified all 14 noncompiling mutants from ordinary type/arithmetic/syntax diagnostics.

Separately, seven snapshot decoding mutants survived the original tests without compiler errors. The added Rust test exercises the existing operational memory snapshot contract: valid 512-byte and 4 MiB snapshots decode without data loss, while undersized, oversized, odd-length, invalid-hex and invalid-signature inputs are rejected. That contract is also enforced by `src/server/lilka/memories/domain/services/operational-sqlite-snapshot.ts`. The final report catches all 30 viable `decode_snapshot_hex` mutants; one arithmetic-overflow mutation does not compile.

Rustfmt also exposed existing formatting failures in the native crate. Applying CI rustfmt changed `lib.rs` and `history_lock.rs` without changing their behavior. A separate comparison proves current `lib.rs` is exactly rustfmt(HEAD) plus the new snapshot test, and `history_lock.rs` is exactly rustfmt(HEAD).

## Checks and evidence

| Check | Result | Evidence |
| --- | --- | --- |
| Native mutation gate, CI toolchain on Linux | PASS: 433 mutants, 50.8353% | `/tmp/lilka-cognitive-native-ci-mutation-final.log` |
| Complete mutation report and individual logs/diffs | Preserved | `reports/mutation/harness-fs/mutants.out/outcomes.json` |
| CI `cargo test --locked --manifest-path src/infrastructure/native/harness-fs/Cargo.toml` | PASS: 17 tests | `/tmp/lilka-cognitive-native-ci-rust-tests.log` |
| CI `cargo fmt --manifest-path src/infrastructure/native/harness-fs/Cargo.toml --check` | PASS | `/tmp/lilka-cognitive-native-ci-format-final.log` |
| Local Rust 1.92.0 locked tests and format check | PASS: 17 tests; format clean | `/tmp/lilka-cognitive-native-local-locked-tests.log`, `/tmp/lilka-cognitive-native-local-format-final.log` |
| Mutation gate assertion/impact tests | PASS: 5 tests, 22 assertions | `/tmp/lilka-cognitive-native-mutation-checks.log` |
| Runner Biome and diff whitespace | PASS | `/tmp/lilka-cognitive-native-runner-biome.log` |
| Formatting provenance | PASS; no production semantic delta | `/tmp/lilka-cognitive-native-format-provenance.log` |
| Original unsupported config reproduced with cargo-mutants 25.3.1 | Expected failure | `/tmp/lilka-cognitive-native-mutation-original-config-linux.log` |
| Earlier Rust 1.90 mutation attempts | Invalid evidence due to ICE | `/tmp/lilka-cognitive-native-mutation-linux-gate.log`, `/tmp/lilka-cognitive-native-mutation-linux-gate-repeat.log` |

The gate ran through the tracked `test/scripts/run-harness-fs-mutation.mjs` in a temporary container with a copy of the relevant files. This proves the Linux arm64 target; it is not a new Ubuntu x86_64 CI run. The existing Linux-only baseline guard remains enforced; no macOS score was presented as Linux evidence.

The temporary Colima profile `cognitive-mutation` was created with no host mounts and without activating a Docker context. Its containers, VM, runtime data and context were deleted after reports were copied out. The user's default profile, development server 5173 and LM Studio 1234 were not stopped. Cleanup: `/tmp/lilka-cognitive-native-linux-cleanup.log`.

## Manifest

- `test/scripts/run-harness-fs-mutation.mjs`: deterministic invocation and explicit existing jobs/timeouts.
- `src/infrastructure/native/harness-fs/src/lib.rs`: one snapshot boundary test plus rustfmt only.
- `src/infrastructure/native/harness-fs/src/history_lock.rs`: rustfmt only.
- `.specs/features/cognitive-runtime/native-mutation-evidence.md`: this report.
- `.specs/features/cognitive-runtime/browser-regression-evidence.md`: copied from the completed scratch report at root's request; no other report overwritten.

No commits, baseline updates, exclusions, test skips, remote writes or production state changes were made by this workstream.
