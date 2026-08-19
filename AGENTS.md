# Lilka Guidance

## Performance Safety

Run potentially long or newly-authored tests through `bun run test:bounded -- <command> [args...]`. The external watchdog terminates the complete process group after `LILKA_TEST_TIMEOUT_MS` (default 10 minutes) or `LILKA_TEST_MAX_RSS_MIB` (default 2048 MiB). Do not leave direct test runners detached or running after an agent turn; check for orphaned `bun test`, Electron, Vite, and Lilka server processes after performance/E2E work.

Read the local guides in [`docs/agent-guides/`](docs/agent-guides/) before Lilka work: one covers Memory Manager, Improvement Manager, scoped post-chat memory extraction, persisted prompts and ACP boundaries; the other covers project workspace, Code/Files, recordings, Apple Intelligence/apfel, and project-folder work. Treat a project's configured local folder as a hard product boundary: Code/Files should only expose that folder, not sibling paths.

Keep ownership boundaries explicit. Memory extraction is scope-aware (`user`, `project`, `agency`, `agent`) and post-chat. Improvement Manager changes are prompt/skill/proposal work. ACP is an execution backend for a Lilka-owned agent, not an owner of its own — prompt/tools/skills/memory are always the Lilka agent's, and Lilka injects memory context into ACP execution the same as internal agents. The Lilka model selector (`ModelEntity`/`ProviderEntity`) never applies to ACP agents; when the underlying ACP exposes its own model/mode choice, it is a dynamic ACP-native option configured on the agent edit screen and never surfaced at chat/use time.

When runtime prompts matter, check `~/.lilka/lilka.db` in addition to source seed files. Verify both client roots and server filesystem/search/write validation; metadata wiring alone is not enough.

Do not satisfy requests to make the local model or runtime "like ChatGPT" by adding ChatGPT/Gemini API fallback unless the user explicitly asks for hosted-model integration. Preserve the local-model direction when that is the stated project goal.
