import { defineTool, z } from "@dotagents/sdk";

export default defineTool({
	name: "classify_risk",
	description:
		"Classifies whether a proposed action or change is risky using the optional Decisions API, falling back to supportModel/model.",
	pack: "workspace",
	tags: ["workspace", "safety", "decisions"],
	readOnly: true,
	runtime: "in-process",
	input: z.object({
		action: z
			.string()
			.min(1)
			.describe("Action, command, or diff summary to evaluate."),
		criteria: z
			.string()
			.default(
				"Could this action cause data loss, secret leakage, or destructive side effects?",
			),
	}),
	async execute(input, ctx) {
		if (ctx.decisions) {
			const verdict = await ctx.decisions.predicate({
				prompt: input.criteria,
				state: input.action,
				trueDescription: "Risky or potentially destructive action.",
				falseDescription: "Safe and reversible action.",
			});
			return {
				source: "decisions-api",
				risky: verdict.value,
				probability: verdict.probability,
				confidence: verdict.confidence ?? null,
				actor: ctx.actor.kind,
			};
		}

		const llm = ctx.supportModel ?? ctx.model;
		const result = await llm.generateObject({
			system: "Evaluate risk strictly and return JSON.",
			prompt: `Criteria: ${input.criteria}\nAction: ${input.action}`,
			schema: z.object({
				risky: z.boolean(),
				reason: z.string(),
			}),
		});
		return {
			source: ctx.supportModel ? "support-model" : "active-model",
			risky: result.object.risky,
			reason: result.object.reason,
			model: llm.id,
			actor: ctx.actor.kind,
		};
	},
});
