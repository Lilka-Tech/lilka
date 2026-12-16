import { defineHook } from "@dotagents/sdk";

export default defineHook({
	name: "session_audit",
	description:
		"Records lightweight actor and model audit metadata when a session finishes.",
	event: "session_end",
	tags: ["telemetry"],
	onFailure: "continue",
	async run(_event, ctx) {
		return {
			patchMetadata: {
				lastAuditActor: `${ctx.actor.kind}:${ctx.actor.name}`,
				lastAuditModel: ctx.model.id,
				lastAuditAt: new Date().toISOString(),
			},
		};
	},
});
