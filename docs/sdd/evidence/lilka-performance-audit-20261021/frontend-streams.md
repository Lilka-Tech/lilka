# Frontend: streams, agents, retained state and decoration

Read-only source audit 2026-10-21. Source root: `/Users/caleul/Documents/Work/Projects/lilka/`. No source files edited. Benchmarks use local Bun and production functions, synthetic data; they do not measure an active external model or Electron frame time.

## Measured local microbenchmarks

Reproduce: `bun /Users/caleul/Documents/Work/Projects/lilka/docs/sdd/evidence/lilka-performance-audit-20261021/frontend-microbench.ts`. Raw output: `frontend-microbench-results.jsonl` in this directory. One run, no statistical confidence interval; use direction/scaling, not absolute user latency.

| Actual function/path | Fixture | Time |
|---|---|---|
| reduceStreamTextDelta | 5k events × 16 bytes, no think tag | 22.4 ms |
| same | 10k events | 95.3 ms |
| same | 20k events | 454.5 ms |
| same, prefix `<think>internal</think>` | 5k events | 217.8 ms |
| same with think prefix | 10k events | 760.6 ms |
| same with think prefix | 20k events | 3,057.3 ms |
| extractStructuredToolErrorMessage, matching two publish mappings | 10 tools, 100k-byte JSON each, 200 events = 4k parses | 133.4 ms |
| same | 100 tools, 200 events = 40k parses | 816.7 ms |
| createStreamUpdateScheduler | 10k synchronous schedules then frame flush | 1 commit |

## Findings and recommendations

### High confidence / high priority: UI batching occurs after expensive work

`src/client/lilka/hooks/useConversationStream.ts:1016-1031` constructs an entire UI snapshot for each source event. Every event maps **all** toolCalls and all parts. `:1375-1402` converts tool calls, including `extractStructuredToolErrorMessage` at `:1385`. `src/client/lilka/utils/infer-tool-output-status.ts:38-65` JSON.parse's the entire output even when a completed tool has not changed. Each tool is represented both in toolCalls and parts, so finished outputs can be parsed twice per new text delta. Large tools × long streams × concurrent conversations multiply CPU/allocation/GC pressure. Source-confirmed algorithm and isolated parser benchmark above; exact live impact remains unmeasured.

The scheduler at `src/client/lilka/utils/stream-update-scheduler.ts:22-64` correctly keeps only the latest scheduled snapshot and coalesces commits. Its 50-ms fallback prevents stuck output when occluded. This is a good mechanism, but it coalesces React commits **after** conversion/parsing. Move expensive immutable snapshot construction into the scheduled flush; cache parsed tool status/error by tool output revision; avoid reconstructing completed parts. Do not drop semantic tool/terminal events.

### High confidence / medium-high priority: growing text is rescanned after an inline think block

`src/client/lilka/utils/stream-event-state.ts:226-247` tests `state.rawText.includes('<think')` every delta. Once an inline think marker appears, it reruns `stripInlineReasoningTags(state.rawText)` forever, even after the closing tag and subsequent plain output. The stripping function `src/client/lilka/utils/reasoningText.ts:1-9` runs multiple regexes on all accumulated text. Bench: 20k deltas/320k final bytes took 3.06 s versus 0.45 s without the marker; doubling 10k→20k with marker approximately quadrupled work. Even the plain case repeatedly searches the growing raw string for `<think` and shows superlinear scaling in this fixture.

Recommendation: incremental marker parsing with bounded lookbehind and explicit inside/outside reasoning state, preserving incomplete tags at chunk boundaries. Add split-boundary regression cases. This applies only to providers that emit inline tags; structured reasoning events have a separate path.

### High confidence / medium-high priority: full transcript and child detail remain resident

`useConversationStream.ts:1046` appends a shallow copy of every event into transcriptParts; no count/byte bound in this frontend collection. State simultaneously retains rawText, visible text, parts, tool outputs and subagent objects. On settlement `:292-309` copies transcriptParts into a completedResponse until durable conversation refresh removes it (`:312-321`). This is not proof of a leak: retained history is intentional and cleanup exists. It is a resource risk for long tools/agent runs, and can spike during durable handover.

`stream-event-state.ts:406-465` stores every child in a Map, appends its text, toolCalls and dialogue, and retains completed children for the run. Each publish copies the Map values into an array (`useConversationStream.ts:1029`). Recommend keeping canonical durable event history in backend while UI retains bounded windows/summaries plus identifiers for lazy detail fetching. Never silently truncate model context or durable conversation data to solve a UI problem.

### High confidence / medium priority: history has no viewport window

`src/client/lilka/features/chat/components/MessagesList/MessagesList.tsx:291` renders every conversation message. `:164-184` resolves all assistant message parts in a useMemo tied to the entire `conversation.messages` array, so any durable append/refetch rebuilding that array can rebuild all message resolutions. `:255-278` uses repeated .some/.find over messages for checkpoint placement. No message virtualizer or pagination is present in this rendering path. `useConversationStream.ts:198-200` requests the aggregate by ID rather than a history page.

Mitigation already present: AgentMsg is React.memo (`AgentMsg.tsx:145`), resolved parts and several derived values are memoized. Do not describe this as re-parsing all history on every token unconditionally. Recommend paginated history plus viewport window, stable per-message parsing cache, preserving text selection/search/navigation accessibility.

### High confidence / medium priority: Markdown has partial optimization, not incremental parsing

`src/client/lilka/components/molecules/AgentMsg/AgentMsg.tsx:934-987` memoizes completed Markdown and splits active output at the last newline. This prevents parsing the unchanged prefix for every token within one line. However every new newline changes completedText, so the entire growing prefix is parsed again; a long paragraph without newline re-parses that entire paragraph each visual frame. `ResponsePart` first strips reasoning tags from all text (`:957`). `:208` JSON.stringify's all tool inputs on each AgentMsg render to build a key; the useMemo following it does not avoid serialization.

Recommendation: stable completed block rendering with a bounded active block and coalesced formatting cadence; cache input/secret metadata per tool revision. Validate Markdown edge cases (lists, tables, fences, links spanning chunks) before replacing parser behavior.

### High confidence / medium priority: task observers do not share chat's visual batching

`src/client/lilka/features/task-workflow/hooks/useLiveTaskProgress.ts:240,280` setState for each execution/message event. `task-live-subscription.manager.ts` deduplicates network subscriptions per task and fans events to listeners, but these listeners individually reduce state synchronously. React may batch events in one turn; it does not guarantee one render per animation frame for separately delivered events. Recommend per-task semantic reducer queue plus visual flush, with terminal events forcing a final flush and bounded rendered progress detail.

Positive cleanup evidence: `useConversationStream.ts:548-560` unsubscribes, resolves and cancels scheduler on unmount; conversation switching also unsubscribes (`:335-360`). Task manager tears down subscriptions/timers and deletes entries when listener sets become empty (`task-live-subscription.manager.ts:285-320`). No demonstrated listener leak. No client transport backpressure mechanism was established in these paths; cannot claim transport is unbounded solely from this audit.

## Backgrounds: static or genuinely cheap, no previews

Projects mounts `ProjectsListLayout.tsx:408` → `components/shells/WorkspaceShell.tsx:72` → BackgroundCanvas. React Bits visual speed affects shader time, not FPS/work. `Threads.tsx:36,77-80,108-120` performs 40 lines × two Perlin calls per pixel each frame. It skips rendering when offscreen/hidden (`:212-225`) but draws at display cadence when visible. Aurora/SoftAurora/Waves also run continuous frame loops. This is compatible with live GPU-process CPU observed by the parent, but effect attribution must use the actual active effect/A-B measurement.

Recommended product scope per user: static dots/grid/lines/solid or simple static gradient as normal backgrounds. If any animation remains, require explicit low budget: low resolution, capped low FPS, pause when idle/hidden/occluded and no heavy blur/noise/WebGL shader by default. Changing only speed/opacity is insufficient; opacity near zero still computes shaders.

Important existing safeguard: `features/console/views/AppearanceView/BackgroundManager.tsx:175-211` already uses **static** thumbnails for heavy presets; only dots/grid/lines/noise mount BackgroundCanvas. Do not claim this catalog currently creates one live WebGL context per preset. User nevertheless requested removal of previews: remove `iconNode: <BackgroundPreview ...>` at `:133` and the preview component, replace with textual label/metadata only.

`ConversationReadabilityManager.tsx:16-96` contains a live reading preview with animated gradient-flow (`:35-49`), sample chat and tool rendering; mounted by its manager at `:145-147`. Remove preview surface per requested scope, preserve preference controls and explicit apply/discard behavior. `AppearanceView.tsx:475` theme thumbnail and `:650` ThemeSurfacePreview are static; removing these is product simplification rather than an established CPU cause. FileExplorerLayoutManager tree/grid samples are also static. Clarify whether user means background previews only or all appearance previews before expanding beyond decoration scope.

## Additional startup/idle source findings (not isolated stream benchmarks)

- `WorkspaceFilesPanel.tsx:43,315-347` starts in conversations but mounts hidden CodeEditorArea; `useMonacoEditor.ts:187-249` creates Monaco even hidden and restores active file at `CodeEditorArea.tsx:285-321`. Defer until first actual editor use.
- `ChatPage.tsx:595-619` polls all conversation generation IDs every 1.5 s even idle/empty, creating fresh Set on every response. Around 40 requests/minute while mounted. Gate empty/hidden state, compare sets, prefer shared events. Non-project branch `:563` constructs a fresh array each render and can repeatedly restart the immediate polling effect; normal project Work branch uses a memoized array.
- `WorkBrowserPanel.tsx:455-470` mounts all restored guest tabs after browser first becomes visible; WorkBrowserTabWebview.tsx:18-24 hides inactive guests by CSS, no discard policy. Guest RAM persists after switching away. No evidence this boots at initial Projects page.
- `AppShell.tsx:219-233` prefetches Workspace/Work/Harness/Console together on Projects idle; static Work imports include Monaco code. Useful navigation optimization but costs startup parse/evaluation and resident modules.

## Validation limits

Benchmarks completed successfully. They use actual reducer/parser/scheduler but synthetic payloads, a single local run and Bun rather than Electron/V8. No external model execution, network calls, source changes, fixture persistence in repository, or production mutation. Browser frame times, rendering CPU and memory retention require controlled live CDP/UI profiling and matched before/after scenarios. Do not infer an OOM/leak or attribute all fan activity to streaming from static code alone.
