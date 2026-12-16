import { defineHook } from "@dotagents/sdk";

export default defineHook({
	name: "tool_error_hint",
	description:
		"Produces a concise recovery hint via supportModel (or active model) when a tool fails.",
	event: "tool_calling_error",
	tags: ["recovery"],
	onFailure: "continue",
	timeoutMs: 15_000,
	async run(event, ctx) {
		const llm = ctx.supportModel ?? ctx.model;
		const response = await llm.generateText({
			system:
				"Give a 1-sentence actionable recovery suggestion for this failed tool call.",
			prompt: JSON.stringify({
				tool: event.toolName,
				input: event.toolInput,
				error: event.error,
			}),
			maxOutputTokens: 120,
		});
		ctx.log.warn("Tool failure hint generated", {
			tool: event.toolName,
			actor: ctx.actor.name,
			usedSupportModel: Boolean(ctx.supportModel),
			hint: response.text,
		});
	},
});
