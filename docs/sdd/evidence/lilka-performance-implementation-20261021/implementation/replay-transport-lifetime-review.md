# Replay transport ownership — read-only review

No app/test/build executed. No workspace files changed. Source inspection proves a lifetime gap in accounting; magnitude under actual sockets remains unmeasured.

## Deterministic ownership chain
- conversation-generation-run.service.ts readReplayPage reserves 526336 logical bytes, awaits readTaskParts and releases in finally before its returned DTO reaches transport.
- Installed @trpc/server resolveResponse-CHqBlAgR.mjs: proc awaited around1950, result.data held; single query JSON.stringify + Response at2003; normal batch Promise.all then JSON.stringify at2163–2196. Default allowBatching=true at1860.
- nestjs-trpc Fastify driver does not override batching or attach a response-resource owner. Fastify adapter awaits resolveResponse then reply.send(Response).
- Fastify lib/reply.js:616–630 extracts Response.body; sendWebStream752+ holds reader, writes a chunk, waits drain if write returns false, cancels on response EOS. This provides socket backpressure, but released replay credit is not reacquired for DTO/string/body.
- Local normal queries use httpLink; subscriptions use wsLink. JSONL batching remains accepted by server even though current UI does not request it. JSONL producer takes rpcCalls promises and serializes after procedures return (resolveResponse2098–2154).
- WS respond at ws-CtGDR3bT.mjs44 uses client.send(encoded) without awaiting callback/bufferedAmount. Iterator loop can request next item after send. maxPayload1MiB in local-subscriptions.ts is an incoming frame/message bound, not outbound ownership/backpressure.

## Small deterministic fixture, first test after soak
Use real installed Fastify/tRPC plugin with real service and private fileSQLite journal, no app/model/network outside loopback. Seed four near64KiB committed batches with exact markers and digests. Instrument only transport-boundary test hooks; do not replace journal or service.
1. Register a second bounded fixture procedure whose return is controlled by a deferred barrier. Send normal batch [replayPage, heldProcedure]. Wait until page SQL completes, observe replay credit returned, keep heldProcedure blocked. tRPC rpcCalls resolved entry now retains page.data by code while ledger is zero. Assert exact payload identity and not merely RSS. Release barrier and verify full response content once.
2. Single HTTP query: hold Fastify onSend hook after tRPC serialization and before send. Capture actual Response body reference/byte count in hook; assert replay/aggregate credit still owned until close/finish. Baseline expected fail: credit zero while nonempty body held. Exercise normalfinish, clientdisconnect, serializer error, already-aborted-before-query and delayedSQL after close. Never release credit before SQL actually settles.
3. Socket backpressure: HTTP client pause its socket, server constrained writable high-water mark in fixture; repeated independent queries. Observe writableLength/body pending plus logical transport ownership. Avoid using RSS as sole oracle. Bound concurrency explicitly and clean every socket/handle.
4. JSONL batch: one page resolved, one held; pause client; check ownership while producer/readable queue retains serialized data. Include aborted page SQL which settles late.
5. WS: real subscribe producing bounded pages/large chunks; pause receiver; observe ws bufferedAmount and send callbacks. Verify producer cannot advance unboundedly and aggregate charged until callback/close plus iterator finally. Include concurrent connection close and pending iterator.next.

## Minimum correction design, pending implementation authorization
Request-scoped owner carried in tRPC context. Every page transfers its existing lease to owner on successful return; no release-and-reacquire gap. Owner counts actual procedure work, held DTO/serialization and transport terminal independently. Response finish/close alone cannot release while SQL/procedure/serialization is still active. If closed before SQL returns, reject instead of handing off DTO; release only after driver operation settles. Exceptions release once. Serialization copies require conservative additional credit before copying or a streaming encoder with bounded charged chunks; simply extending original 526336B may undercount DTO+JSON+UTF8 copies. Admission cap for active transport owners/requests prevents metadata-only fanout.

NormalHTTP/batch/JSONL owners close after all active work/serialization settles AND response finishes/closes. WS requires per-send owner or bounded outbound adapter whose callback/close releases after iterator work settles; cannot rely on incoming maxPayload or fire-and-forget send. SSE, if accepted, must use same owner discipline. Consider explicitly disallowing unsupported batching/JSONL/SSE modes only if API compatibility review permits; disabling is not proof of normal HTTP/WS boundedness.

## Limits of current conclusion
Confirmed: released credit precedes actual payload lifetime and no application transport owner identified in inspected paths. Not established: actual maximum retained heap or whether normal production concurrency hits32MiB. Kernel buffers/RSS are different from logical payload accounting. Existing ring limits protect application ring, not necessarily adapter outbound queues. No claim of lost journal data, duplicate effect or native resource leak follows from this finding.
