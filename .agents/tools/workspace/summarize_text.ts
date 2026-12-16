import { defineTool, z } from "@dotagents/sdk";

export default defineTool({
	name: "summarize_text",
	description:
		"Produces a concise summary using supportModel (when configured) or falls back to the active model.",
	pack: "workspace",
	tags: ["workspace", "llm"],
	readOnly: true,
	runtime: "in-process",
	input: z.object({
		text: z.string().min(1).describe("Text to summarize."),
		maxBullets: z
			.number()
			.int()
			.min(1)
			.max(10)
			.default(3)
			.describe("Maximum bullet points."),
	}),
	async execute(input, ctx) {
		const llm = ctx.supportModel ?? ctx.model;
		const response = await llm.generateText({
			system: `Summarize the input in at most ${input.maxBullets} concise bullet points.`,
			prompt: input.text,
			maxOutputTokens: 300,
		});
		return {
			summary: response.text,
			usedModel: llm.id,
			usedSupportModel: Boolean(ctx.supportModel),
			actor: ctx.actor,
		};
	},
});
