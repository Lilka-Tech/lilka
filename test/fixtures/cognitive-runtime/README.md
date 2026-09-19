# Offline cognitive runtime checks

The fixture runs the real `JevDecisionModelAdapter` against `POST /v1/systemone` on a loopback HTTP server. It checks the serialized state, candidate questions, conditional branches, answers, probabilities and synthetic Authorization header. The transport redirect changes only Jev's destination; native `fetch` still performs the HTTP request and enforces aborts. No production API key or benchmark is used.

The same server implements streaming `POST /v1/chat/completions`. Persisted scenarios use Lilka's real LM Studio provider adapter, AI SDK loop, cognitive coordinator, decision registry, `GenerateConversationStreamUseCase`, Agent create/query/update use cases, and SQLite repositories. The injected tool `record_status` validates typed arguments and writes a real JSON file in a temporary workspace. Startup seeds, desktop capture credential publication and process heartbeat lifecycle are replaced because they are outside the conversation behavior under test. SQLite is in memory; workspace files and servers are removed on teardown. Sentinel tests verify that caller credentials, heartbeat and environment survive successful execution and failed initialization unchanged.

Run each command from the repository root:

```sh
bun run test:bounded -- bun test test/unit/server/lilka/modules/messages/outbound/adapters/cognitive-execution-model.test.ts test/unit/server/lilka/modules/messages/outbound/mappers/ai-stream-cognitive-choice.test.ts
bun run test:bounded -- bun test test/integration/server/lilka/cognitive-runtime/jev-http.integration.test.ts
bun run test:bounded -- bun test test/e2e/lilka/cognitive-runtime/strategies.e2e.test.ts
bun run test:bounded -- bun test/e2e/lilka/cognitive-runtime/smoke.ts
```

The smoke changes the strategy of the same persisted Agent, reads it back, executes all four strategies and checks exactly one tool effect. Expected generative requests: System 2 Only = 2, System 1 First with closed inputs = 0, System 2 First = 2, System 1 Only = 0. Open content in System 1 First requires one generative request, then control returns to System 1.

System 1 Only scenarios also omit the Agent's generative model, verify that runtime candidates never offer `SYSTEM_2`, and preserve typed closed arguments through the real tool executor. Required open content, unavailable/slow/malformed decisions, low confidence and revoked permission produce `SYSTEM_1_ONLY_UNSUPPORTED`, persisted failure and zero generative requests. A later invalid decision preserves the earlier tool result. Cancellation remains cancellation. `captureFailure` is opt-in on `harness.run`; default scenarios still throw failures immediately.

`startJevHttpStub(options)` returns the loopback URL, recorded Jev/model requests, captured authorization headers, mutable options and `stop()`. Options support a per-question choice function, confidence, delay, HTTP status, malformed response and an arrival callback. `installLocalJevTransport(stub)` returns a restore function and rejects unexpected non-loopback `fetch` requests. This process-scoped transport must be restored after each suite; use isolated processes when running other suites that replace global fetch.

These checks prove wire integration and runtime behavior against a deterministic local server. Real Jev model quality, latency and service compatibility still require future validation with the actual service.

Convenience commands: `bun run test:cognitive-runtime:smoke` and `bun run test:e2e:strategies` (Firefox, isolated app).

For the full suite without the explicitly deferred benchmark, provide a dedicated local test PostgreSQL URL and run:

```sh
CI=true LILKA_REGENERATE_MANIFEST=true LILKA_TEST_EXCLUDE_BENCHMARK=true LILKA_TEST_RUN_MUTATION=false bun run test
bun run check
bun run generate:check
```

`DATABASE_URL` is passed only to PostgreSQL batches; SQLite and other tiers receive isolated child environments. The optional benchmark exclusion preserves the default suite when unset. Mutation verification is performed separately by the SDD verifier. Native/history opt-ins and platform limits are recorded in the feature validation report.

The bounded Bun test worker also gets private writable data, heartbeat and memory directories; installed runtime binaries remain available. Each browser harness creates its own runtime directory and Vite cache before loading the application, so chat, agency, Code and ACP UI can run concurrently without sharing credentials or invalidating dependency caches.

## Actual LM Studio inference (explicit opt-in)

Load a local model in LM Studio and start its OpenAI-compatible server on loopback. Supply the **served model identifier** explicitly; the probes do not download, load, start or substitute models. A missing server/model, timeout or inference error fails after opt-in. The default URL is `http://127.0.0.1:1234/v1`; `LILKA_COGNITIVE_LMSTUDIO_URL` can select another loopback URL. External URLs are rejected.

```sh
LILKA_COGNITIVE_LMSTUDIO=1 LILKA_COGNITIVE_LMSTUDIO_MODEL='your-served-model-id' LILKA_TEST_TIMEOUT_MS=360000 bun run test:bounded -- bun test test/integration/server/lilka/cognitive-runtime/real-lmstudio.integration.test.ts
LILKA_COGNITIVE_LMSTUDIO=1 LILKA_COGNITIVE_LMSTUDIO_MODEL='your-served-model-id' LILKA_TEST_TIMEOUT_MS=900000 bun run test:bounded -- bun test test/e2e/lilka/cognitive-runtime/real-lmstudio.e2e.test.ts
```

The adapter suite uses real `AiPort` and local HTTP inference with isolated SQL Provider/Model records. It validates runtime-owned candidate selection, a fresh generated marker, generated code against independent behavior assertions, and a refused local connection with both disabled and explicitly enabled fallback. The Agent suite executes persisted project conversations with actual model decisions/generation and a temporary-file tool effect. It verifies a closed Agent's completed execution journal contains explicit cognitive decisions and no generation operation. It asserts both Jev fixture and model fixture requests remain empty, so no synthetic inference answer can satisfy these cases. The fixture tool and peripheral startup replacements remain the same as the offline suite; these tests do not claim memory, Knowledge, subagent or browser coverage.

`createPersistedRuntimeHarness({ model: { name, baseUrl } })` opts into the real model transport; omitting options retains the existing offline fixture. Reasoning models share the output-token budget between reasoning and their JSON answer, so the closed adapter reserves at least 2,048 output tokens while keeping the existing 8,192-token cap. This behavior was reproduced with Qwen3-4B: the former 256-token budget stopped before any JSON, and the corrected budget produced a validated selection.
