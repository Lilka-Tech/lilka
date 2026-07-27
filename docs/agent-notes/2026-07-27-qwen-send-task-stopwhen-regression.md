# 2026-07-27 Qwen send_task Failure — stopWhen Regression

## Classification

Finding Note / incident evidence.

## Root cause

Commit `bebeb8ef` (context-aware compaction) removed `stopWhen: stepCountIs(MAX_AGENT_STREAM_STEPS)` from `AiStreamMapper.buildStreamResult` without replacing it.

AI SDK v6 defaults to `stopWhen: stepCountIs(1)` — **one LLM turn per `streamText` call**. Effects:

1. Model generates plain text → stream ends with `finishReason: stop` → no tool calls, no `send_task`.
2. Even when the model calls a tool once, there is no follow-up turn to continue the loop or call `send_task` after work.
3. Nudge retry had the same limitation: full tool schema + single step + text bias on Qwen 4-bit.

This explains intermittent success **before** the compaction change (100-step loop) vs failure **after** (1-step default), especially on large initial prompts where Qwen prefers text over tools.

Compaction at 70% context does **not** replace multi-step tool loops; it only restarts when the window fills.

## Fix applied

1. Restored `stopWhen: stepCountIs(100)` in `ai-stream.mapper.ts` (compatible with compaction).
2. Nudge path now uses `forceSendTaskHandoff`: `activeTools: ['send_task']` + `toolChoice: { type: 'tool', toolName: 'send_task' }` to remove schema noise on retry.

## Validation

- `ai-stream.mapper.stop-when.test.ts` passes.
- Re-run agency task with `qwen/qwen3.6-35b-a3b` after deploy.

## Residual risks

- Local Qwen may still skip tools on the **first** turn when prompt + tools exceed reliable capacity; nudge should recover via forced `send_task`.
- LM Studio silent truncation before 70% compaction threshold remains possible; monitor `usage.inputTokens` vs `contextWindow`.
