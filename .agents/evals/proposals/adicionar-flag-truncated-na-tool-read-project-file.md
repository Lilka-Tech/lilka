---
id: a1111111-1111-4111-8111-111111111107
title: Adicionar flag truncated na tool read_project_file
target_type: tool
status: pending
proposed_change:
  packSlug: workspace
  slug: read_project_file
  path: .agents/tools/workspace/read_project_file.ts
  source: |
    import { readFile } from "node:fs/promises";
    import { resolve } from "node:path";
    import { defineTool, z } from "@dotagents/sdk";

    export default defineTool({
    	name: "read_project_file",
    	description:
    		"Reads a line range from a file inside the active project workspace.",
    	pack: "workspace",
    	tags: ["workspace", "filesystem"],
    	readOnly: true,
    	runtime: "in-process",
    	capabilities: ["workspace"] as const,
    	input: z.object({
    		path: z
    			.string()
    			.min(1)
    			.describe("Absolute or workspace-relative file path."),
    		startLine: z
    			.number()
    			.int()
    			.positive()
    			.default(1)
    			.describe("1-based starting line."),
    		maxLines: z
    			.number()
    			.int()
    			.positive()
    			.max(400)
    			.default(100)
    			.describe("Maximum lines to return."),
    	}),
    	async execute(input, ctx) {
    		const validated = ctx.host.workspace
    			? await ctx.host.workspace.validateRead(input.path)
    			: resolve(ctx.workspace.projectRoot ?? process.cwd(), input.path);
    		const raw = await readFile(validated, "utf8");
    		const allLines = raw.split(/\r?\n/);
    		const startIdx = Math.max(0, input.startLine - 1);
    		const slice = allLines.slice(startIdx, startIdx + input.maxLines);
    		return {
    			path: validated,
    			actor: ctx.actor.kind,
    			totalLines: allLines.length,
    			startLine: input.startLine,
    			truncated: startIdx + slice.length < allLines.length,
    			content: slice.join("\n"),
    		};
    	},
    });
created_at: 2026-12-30T11:59:44.000Z
updated_at: 2026-12-30T12:00:18.000Z
---

## Rationale

Retornar `truncated` indica explicitamente ao agente quando ainda existem linhas após a fatia lida, evitando que ele assuma ter visto o arquivo inteiro.

## Validation Plan

1. Executar comparação A/B na suite `.agents/evals/suites/read-project-file/`.
2. Confirmar que `reads-package-json-slice` retorna `totalLines`, `content` e `truncated: true`, e que `blocks-path-escape` continua bloqueado.

## Risk Assessment

Risco mínimo: alteração estritamente aditiva no objeto JSON de retorno.
