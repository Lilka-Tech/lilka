# cowork

## Stack
- **`ai` SDK + `@ai-sdk/*` providers** — Scout uses `generateObject` with a Zod schema for structured classification
- **node-cron** — schedules background Scout queue processing in the NestJS process
- **chokidar** — watches recently seen folders and re-queues Scout jobs on change
- **Node `crypto`** — SHA-256 hashing in `FileHasherAdapter`

## Environment Variables
- `SCOUT_SCHEDULER_ENABLED` — enables/disables background scheduler
- `SCOUT_SCAN_INTERVAL_CRON` — cron expression for scheduler ticks
- `SCOUT_MAX_BATCH` — max files/jobs processed per pass
- `SCOUT_RECENT_PATH_LIMIT` — recent cursor count used for queue priority and watchers
- `SCOUT_PROVIDER` — `openai | anthropic | …` (any supported `ai-sdk` provider)
- `SCOUT_MODEL_NAME` — model id within the provider
- `SCOUT_API_KEY` — credential; falls back to provider-specific env var if unset
- `SCOUT_BASE_URL` — optional override for self-hosted endpoints

## External Integrations
- LLM provider selected by `SCOUT_PROVIDER` (routed through `AiPort` of the `messages` module)
- Local filesystem (via `filesystem` module)

## Ports Used
- `AiPort` (from `messages` module, `@Global`) — for Scout LLM calls
- `FilesystemContract` (module-local) wraps exported use-cases from `filesystem`
