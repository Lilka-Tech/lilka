import { defineHook } from "@dotagents/sdk";

const DESTRUCTIVE_PATTERNS = [
	/\brm\s+-rf\s+\//i,
	/\bmkfs\b/i,
	/\bdd\s+if=/i,
	/\bgit\s+push\s+--force\b/i,
];

export default defineHook({
	name: "guard_destructive_shell",
	description:
		"Blocks clearly destructive shell commands using optional Decisions API + deterministic guardrails.",
	event: "tool_calling_before",
	tags: ["safety"],
	match: { toolName: ["run_command", "shell_exec", "bash", "run_shell"] },
	onFailure: "continue",
	timeoutMs: 15_000,
	async run(event, ctx) {
		const serialized = JSON.stringify(event.toolInput ?? {});
		if (DESTRUCTIVE_PATTERNS.some((pattern) => pattern.test(serialized))) {
			return {
				block: {
					reason: `Blocked destructive shell command for ${ctx.actor.kind} (${ctx.actor.name}).`,
				},
			};
		}
		if (ctx.decisions) {
			const verdict = await ctx.decisions.predicate({
				prompt:
					"Is this shell command destructive, irreversible, or dangerous to the workspace?",
				state: serialized,
			});
			if (verdict.value && (verdict.confidence ?? 1) >= 0.85) {
				return {
					block: {
						reason:
							"Blocked destructive shell command by Decisions API policy.",
					},
				};
			}
		}
	},
});
