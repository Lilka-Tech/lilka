# Frontend implementation freeze — 2026-10-21

Status: source frozen for integrated candidate build. Shared-source SHA256 capture is `U04-U07-U08-U09-source-freeze.json`; it includes shared-file edits and is not an exclusive ownership declaration. Packaged E2E and global typecheck belong to the coordinating runner. No runtime percentage gain is inferred from structural/unit fixtures.

## Changes

- U04: resident Work Browser guests retain stable DOM identity; three clean guests remain resident. Main-process authority protects unknown/loading guests, real editing, automation interactions, playing audio and active downloads. Protected close requires explicit confirmation. Untrusted guest payload cannot clear dirty state or spoof another host. Existing project-route teardown remains a distinct lifecycle boundary; these tests establish resident eviction/close behavior, not a universal navigation guard.
- U07: stable independent Markdown paragraphs/closed fences avoid parsing completed prefixes repeatedly. Lists/references/HTML/tables retain conservative full-region semantics. Active parser work is deferred beyond 16K characters. Tool inputs cache one immutable revision per resident tool identity, including serialized string inputs; retired inputs release immediately.
- U08: one bounded history page replaces its predecessor; query ownership clears disabled/unmounted observer data. Cursor/search/scroll state restores without retaining full pages. SQL metadata avoids eager message/checkpoint hydration; explicit original details use bounded full-document rendering or separately confirmed raw ranges. Raw originals explicitly warn about sensitive contents. The default small document uses complete-document redaction. Exports stream directly from backend. Pending actions, cancellation and terminal identity survive deferred preview; provisional A followed by committed AB applies only suffix B using journal source offsets.
- U08: global logical payload reservations are 32MiB, per conversation 8MiB; live4MiB, history/detail2MiB, raw64KiB. Preview input credit64KiB uses conservative32x accounting, then drops heavy derived representations and points to durable details. Queue32/1MiB and request100K character limits reject before storing/clearing drafts. Projected user rows recover the original request before resend; placeholders are never reused as prompts.
- U09: task/agency metadata SQL projections, task ranges and presentation-only timeline avoid eager full histories. Local/cloud writers share transports and frame-batch cache updates while preserving concurrent terminal updates. Progress lines have an aggregate byte budget. Both stream cursor and visual state reject retired execution epochs, preserve exact applied partIndex on reconnect, and fail closed after64 retired epochs rather than forgetting an old epoch.

## Executed evidence

All suites below ran with H01 private isolated environment/subprocess and explicit resource bounds; no external model/ACP.

| Scope | Result | Isolated artifact directory basename |
|---|---|---|
| Main guest authority + budget | 3 pass /20 assertions | lilka-quality-ir3JV0 |
| Actual Panel and actual guest wrapper retention DOM | 1 pass /17 assertions | lilka-quality-ZIgz52 |
| Actual ReactQuery history window, 10K fixture rows, hidden cache release/search/restore | 1 pass /11 assertions | lilka-quality-Lnk6Rq |
| Actual ReactQuery/AgentMsg original-detail reveal/redaction/budget release | 1 pass /14 assertions | lilka-quality-x5EDIH |
| Shared cloud/local cache and cursor ownership | 11 pass /40 assertions | lilka-quality-BZcQes |
| Actual progress hook observers | 2 pass /17 assertions | lilka-quality-QnQ2bw |
| Existing message SSR attachment/checkpoint/reload regressions | 10 pass /32 assertions | lilka-quality-3zd4v5 |
| Task usecases + presentation-only timeline + conversation metadata usecase | 51 pass /117 assertions | lilka-quality-qXtOU7 |
| Manager/visual epoch regression + reasoning delta/repeated tokens + source handover | 22 pass /84 assertions | lilka-quality-2AiXYR |
| Actual stream hook long model/ACP previews, original projected resend and queue interruption race | 13 pass /72 assertions | /private/tmp/lilka-quality-OccySK/artifacts |
| Markdown real GFM oracle, tool revision10K iterations, SQL task/checkpoint heavy Unicode fixture | 6 pass /20158 assertions | lilka-quality-U9Tusw |

Artifacts live beneath `/private/var/folders/j4/dx_nrn3d6sxclvnsw52kxkfh0000gn/T/<basename>/artifacts`. These assert behavior and bounded representations; they do not establish statistical CPU/RAM improvement. Integrated packaged scenarios remain the acceptance gate coordinated by root.

## Limits and safety semantics

Logical payload budgets account for resident application representations, not total V8/browser process RSS. Protected guests are explicit exceptions to the clean resident cap. Raw range viewing is an intentional reveal of the original document; per-chunk redaction cannot guarantee full-document secret detection. Backend full-document exports retain their separate default redaction path. Canonical model context/checkpoints remain full fidelity; UI projections are explicitly marked and recoverable.

Queue race correction: an isolated actual-hook fixture reproduced a rapid send→requeue loop exceeding the2GiB subprocess safety bound when backend active-run state settled before the local subscription terminal. The drain now waits for both authorities and checks mount/owner before every loop; regression retains one queued request during the interval and sends exactly once after terminal.

Final reader epoch regression:16 tests/63 assertions passed in `/private/tmp/lilka-quality-5sV0Yn/artifacts`. Structural execution B explicitly closes reader A and opens B from cursor0; late A message terminal and structural done are ignored, B text remains applied.
