# Mixed campaign seed contract correction

Actual packaged negative3fU0yK stopped before the mixed scenario could run: `TRPCClientError: Cannot perform update query because update values are not defined. Call "qb.set(...)" method to specify updated values.` Cleanup confirmed12owned/0remaining.

Cause: long-mixed-details called updateModel({id,contextWindow:262144}); the actual UpdateModelSchema does not expose contextWindow and strips it, leaving onlyid. The router passes the remaining empty object to the repository, and TypeORM rejects the empty UPDATE. CreateModelSchema already supports contextWindow.

The harness now passes optional modelContextWindow to seedAcpLocal's normal CREATE API. Default32768 and its payload remain unchanged; the mixed lane requests262144 upfront. Positive-safe-integer validation runs before any mutation. No product API, model behavior or semantic oracle was changed. General product handling of empty updates is a separate API-hardening question, not claimed fixed here.

Focused validation: actual DTO contracts prove CREATE preserves the requested field, UPDATE strips the unsupported legacy request, defaults remain32768, invalid values cause zero mutations, and the mixed script/canonical oracles remain unchanged. Seven cases passed in two existing files (TSz8Mq/vI5pVR), log focused.log. Desktop independently reviewed the three harness files and found no blocker. Packaged retake is root-owned and pending this evidence.
