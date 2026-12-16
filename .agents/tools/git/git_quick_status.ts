import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { defineTool, z } from "@dotagents/sdk";

const execFileAsync = promisify(execFile);

export default defineTool({
	name: "git_quick_status",
	description:
		"Returns branch and short working tree status for the active project repository.",
	pack: "git",
	tags: ["git"],
	readOnly: true,
	runtime: "sandbox",
	timeoutMs: 15_000,
	input: z.object({
		includeBranch: z
			.boolean()
			.default(true)
			.describe("Include current branch header."),
	}),
	async execute(input, ctx) {
		const cwd = ctx.workspace.projectRoot ?? ctx.workspace.cwd;
		if (!cwd)
			throw new Error("No active project workspace root for git_quick_status");
		const args = input.includeBranch
			? ["status", "--short", "--branch"]
			: ["status", "--short"];
		const { stdout } = await execFileAsync("git", args, { cwd });
		const lines = stdout.trim().split(/\r?\n/).filter(Boolean);
		return {
			cwd,
			actor: ctx.actor.kind,
			model: ctx.model.id,
			clean: lines.length <= (input.includeBranch ? 1 : 0),
			entries: lines,
		};
	},
});
