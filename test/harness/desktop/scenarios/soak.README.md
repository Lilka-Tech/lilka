# SC32 packaged deterministic soak

Root runner opt-in, after ordinary local session is established:

```js
import { verifySoak } from '../scenarios/soak.mjs';
quality.soak = await verifySoak(context, {
  durationMinutes: 10, // exactly10,30 or60
  onCheckpoint: async checkpoint => supervisorCheckpoint(checkpoint), // optional external sampling seam
});
```

The scenario never launches an app or replaces UI/services/prototypes. It creates a separate fixture project/workspace through normal APIs and its own loopback strict HTTP model fixture. Every minute schedules one cycle with a new conversation and two unique prompts; every request must match the exact next turn.10/30/60 minutes require20/60/120 exact accepted/completed requests. Duplicate, skipped, reordered, unexpected, cancelled or disconnected requests fail.

Every cycle:

1. Submit two turns through the real composer; visible replies and normal API state must match.
2. Read the actual SQLite file and assert exact users/assistants, complete lifecycle and durable run identity.
3. Use actual Monaco keyboard input, hide/restore and undo; original fixture file remains unchanged.
4. Run the real browser lifecycle scenario, including three clean-resident cap, protected synthetic form and full route cleanup. Download/audio disabled in soak because those capabilities have separate SC09/31 coverage.
5. Recheck SQLite after incidental UI work; exact cumulative project conversation/message counts, no live generation; assert fixture prefix counts/order and zero post-route guests/editors.

Checkpoints are named `SC32-10min`, `SC32-30min`, `SC32-60min` when included in the selected duration. Scheduling and completion use the monotonic orchestrator clock. The scenario never compresses minutes for acceptance. It returns only after the full duration, all required cycles, all checkpoint names and complete fixture assertions. Workload exceeding a scheduled minute records actual timing; the root outer deadline remains authoritative.

`soak-manifest.json` is persisted as running, per completed cycle/checkpoint, or failed with the actual exception. Cleanup failures also mark failed. `soak-fixture-events.json` preserves exact protocol evidence. CPU/RSS/process enforcement is explicitly owned by the root packaged runner; the scenario does not claim to measure them. The optional checkpoint callback can attach that supervisor evidence.

Contract tests exercise plan/duration restrictions, fail-closed strict counters and real loopback transport only. They do not run or validate a timed packaged soak. No10/30/60-minute soak has been executed by the frontend agent.
