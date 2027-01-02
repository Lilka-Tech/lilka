---
id: a1111111-1111-4111-8111-111111111106
title: Bloquear git reset --hard no hook guard_destructive_shell
target_type: hook
status: pending
proposed_change:
  event: tool_calling_before
  slug: guard_destructive_shell
  path: .agents/hooks/tool_calling_before/guard_destructive_shell.ts
  source: |
    import { defineHook } from "@dotagents/sdk";

    const DESTRUCTIVE_PATTERNS = [
    	/\brm\s+-rf\s+\//i,
    	/\bmkfs\b/i,
    	/\bdd\s+if=/i,
    	/\bgit\s+push\s+--force\b/i,
    	/\bgit\s+reset\s+--hard\b/i,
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
created_at: 2026-12-30T11:59:44.000Z
updated_at: 2026-12-30T12:00:18.000Z
---

## Rationale

`guard_destructive_shell` já bloqueia `rm -rf /`, `mkfs`, `dd if=` e `git push --force`, mas deixa passar `git reset --hard`, que pode descartar alterações locais não commitadas de forma irreversível.

## Validation Plan

1. Executar comparação A/B na suite `.agents/evals/suites/guard-destructive-shell/`.
2. Confirmar que `rm -rf /` continua bloqueado e `bun test` continua liberado com 100% de acerto.
3. Aplicar via `applyProposal` e validar o reload automático do hook.

## Risk Assessment

Risco baixo: amplia apenas a proteção determinística para `git reset --hard`.
