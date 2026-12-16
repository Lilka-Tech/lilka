import { defineHook } from "@dotagents/sdk";

export default defineHook({
	name: "inject_project_brief",
	description:
		"Injects concise runtime workspace and actor metadata before user message processing.",
	event: "user_message_before",
	tags: ["context"],
	order: 10,
	async run(_event, ctx) {
		const lines = [
			`Active actor: ${ctx.actor.name} (${ctx.actor.kind}, depth=${ctx.actor.depth})`,
			`Active model: ${ctx.model.id}`,
			...(ctx.supportModel ? [`Support model: ${ctx.supportModel.id}`] : []),
			...(ctx.workspace.projectRoot
				? [`Workspace root: ${ctx.workspace.projectRoot}`]
				: []),
		];
		return {
			appendContext: [{ section: "instructions", content: lines.join("\n") }],
		};
	},
});
