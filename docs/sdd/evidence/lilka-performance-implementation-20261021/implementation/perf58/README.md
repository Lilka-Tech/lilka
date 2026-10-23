# PERF58 — bind materialization cache to the committed skill revision

Actual V33 startup `qGQLDa` showed all 10 API-seeded packages had a database revision token but no `sourceRevision` in their filesystem cache. The first unchanged warm boot consequently read package content. The negative artifacts are retained in `negative-v33-first-warm-qGQLDa`.

`SkillMutationService.change` and migration rename now install revision triggers before their transaction, capture the resulting token through the same transaction manager after the writes, and pass it to filesystem publication. The database commit precedes the best-effort cache write. Rollback restores the old package and revision.

Normal explicit synchronization captures a revision before loading the package, compares it after loading and again at the publication boundary, and revalidates source revocation. Arbitrary snapshot synchronization does not attach a guessed latest token to old bytes.

Project snapshot application supplies explicit project/name/optional existing-ID bindings. It acquires the SQLite owner before the filesystem queue, consistent with normal mutation. After the inner transaction commits, the optional cache resolver verifies the bound package's exact files and stable token. The resolver executes inside the adapter's cache-error boundary: a cache lookup/write failure cannot roll back a filesystem package whose database transaction committed.

Focused validation: **62 unique tests passed**, with no failures across nine files. The new six-case real file-SQLite/filesystem regression checks create, file update, rename, migration rename, clone and reviewed-package changes followed by the first warm bootstrap with zero content SELECTs, zero filesystem content reads and zero content writes. It also covers file-handle reopen, the script synchronization call path, dirty filesystem/raw-SQL invalidation, revocation, stale arbitrary snapshots, snapshot concurrency, post-commit cache failures, and rollback preserving the prior token/cache. This is component evidence; it does not claim an actual script was executed or that the packaged first-warm retake has passed.

Evidence: `focused-final.log`, `focused-initial.log`, and `regressions.log`. New test: `test/harness/desktop/scenarios/backend/skill-mutation-revision-cache.test.ts`. Existing lifecycle, filesystem, migration, project snapshot and startup-observability regressions also passed. Source and test inputs were frozen after the final run; V34 typecheck/build and packaged startup acceptance remain separate gates.

Actual V34 packaged retakes passed for small/representative/large startup: 30/1,048/2,076 packages, each with zero materialization content SELECTs, zero filesystem content reads/writes, all packages skipped and zero rebuild/refresh paths on the first unchanged reopen. Every case exercised nine launches including index and stopped-filesystem faults, with cleanup zero remaining. See `packaged-startup-v34-summary.json`. This does not claim zero content work in all bootstrap phases or final global performance acceptance.

## Packaged V34 acceptance

Actual startup-small campaign `E0R7Jw` passed nine launches, including three index faults and three filesystem faults, with 70 owned processes and zero remaining. On the **first unchanged warm boot**, `skill-materialization` recorded 30 invocations, **0 content SELECTs, 0 filesystem content reads, 0 content writes, 30 skipped and 0 rebuilt**. This closes the reproduced PERF58 first-warm cache mismatch for that packaged variant. It does not establish completion of the overall performance plan or the later timed campaigns.

Root also reported representative and large first-warm surfaces of 1,048 and 2,076 packages with the same zero-content-I/O result; those variant summaries remain separate from the detailed small-campaign evidence above.
