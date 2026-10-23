# SC22 queued cancellation: packaged scenario contract

Implemented `test/harness/desktop/scenarios/queued-cancellation.mjs`, exporting `verifyQueuedCancellation(context,registerFixture)`, `queuedCancellationModelScenario`, and the independent SQLite oracle. Root owns CLI integration and app launch. The campaign requires provider inference cap 1 before launch and must run separately from the parallel-team overlap campaign.

The normal API seed creates one loopback fixture provider/model/agent, then a second conversation uses the same agent/project. UI submits A, observes its prefix and held HTTP barrier, then submits B. SQLite must show B's actual active run and correlated admission in queued state while A owns the provider. Correlation joins admission.teamId to either the actual generation run ID or conversation ID and records which key was observed; it does not guess the request ID. Current AiAdapter normal generation explicitly passes generationRunId into admissionTeamId, but the oracle also covers the supported conversation-key fallback.

The real cancellation mutation receives B's captured run ID. Before releasing A, the scenario requires durable cancelled admission with the same request ID, cancelled run and assistant lifecycle, and exactly one prepared/cancelled model-call record with sentAt still NULL. Then A finishes with exact content, B remains cancelled, and a quiescence window of at least 1,100 ms must contain no new fixture request or durable message. There is exactly one scripted HTTP turn (A); any attempt to dispatch B makes the fixture reject and assertComplete fail.

H01 fixture/oracle validation: 4 tests passed, 24 assertions, 47 ms. Artifacts `/private/tmp/lilka-quality-ODtpuW/artifacts`. Tests include real loopback held-stream completion, strict rejection of B after capacity release, SQLite queued/cancelled/final goldens for run-key and conversation-key correlation, and negatives for sentAt, changed request identity and wrong assistant run.

No packaged execution or product edit occurred for this task. These checks validate the fixture and durable oracle, not actual app queued cancellation until the root launches the exported scenario.

CI manifest now inventories 84 existing files. Added queued cancellation, browser fixture, soak, schema legacy matrix, appearance activation SQL, conversation stream errors and background regressions without removing previous required files. The root task owns the next full updated run.
