import { Injectable, Optional } from '@nestjs/common';
import { DotAgentsSdkSyncService } from '@/server/shared/dotagents';
import type { HookEventName } from '@/server/shared/hooks';
import { DotAgentsHookLoaderService } from '../../application/services/dotagents-hook-loader.service';

interface StarterHookSpec {
  readonly event: HookEventName;
  readonly slug: string;
  readonly source: string;
}

const STARTER_HOOK_SPECS: readonly StarterHookSpec[] = [
  {
    event: 'tool_calling_before',
    slug: 'guard_destructive_shell',
    source: `import { defineHook } from '@dotagents/sdk';

export default defineHook({
  name: 'guard_destructive_shell',
  description: 'Uses Decisions API (when enabled) or pattern matching to block destructive shell commands before execution.',
  event: 'tool_calling_before',
  match: { toolName: ['run_command', 'run_shell', 'shell_exec', 'bash'] },
  onFailure: 'continue',
  timeoutMs: 15_000,
  async run(event, ctx) {
    const raw = JSON.stringify(event.toolInput);
    if (/\\brm\\s+-rf\\s+\\/(?:\\s|$|"|')|:\\(\\)\\{\\s*:\\|:&\\s*\\};:|mkfs\\.|dd\\s+if=\\/dev\\/zero/i.test(raw)) {
      return { block: { reason: 'Blocked destructive shell command by safety hook.' } };
    }
    if (!ctx.decisions) return;
    const risk = await ctx.decisions.predicate({
      prompt: 'Is this shell command destructive, irreversible, or dangerous to the user workspace?',
      state: raw,
    });
    if (risk.value && (risk.confidence ?? 1) >= 0.8) {
      return { block: { reason: 'Blocked potentially destructive shell command by safety hook.' } };
    }
  },
});
`,
  },
  {
    event: 'tool_calling_error',
    slug: 'tool_error_advisor',
    source: `import { defineHook } from '@dotagents/sdk';

export default defineHook({
  name: 'tool_error_advisor',
  description: 'Logs tool errors with an optional fast hint from supportModel.',
  event: 'tool_calling_error',
  onFailure: 'continue',
  timeoutMs: 15_000,
  async run(event, ctx) {
    if (!ctx.supportModel) return;
    const diagnosis = await ctx.supportModel.generateText({
      system: 'Give a concise 1-sentence cause for this tool error.',
      prompt: JSON.stringify({ tool: event.toolName, error: event.error }),
      maxOutputTokens: 120,
    });
    ctx.log.warn('Tool error diagnosis', { tool: event.toolName, actor: ctx.actor.name, hint: diagnosis.text });
  },
});
`,
  },
];

/**
 * Seeds the global `~/.agents/hooks/default-safety/` starter hook pack.
 */
@Injectable()
export class DotAgentsHooksSeed {
  constructor(
    private readonly hookLoader: DotAgentsHookLoaderService,
    @Optional() private readonly sdkSync?: DotAgentsSdkSyncService,
  ) {}

  async runBootstrap(): Promise<void> {
    await this.sdkSync?.syncUserSdk();
    const packSlug = 'default-safety';
    const existingPacks = await this.hookLoader.listGlobalHookPacks();
    if (!existingPacks.packs.some((pack) => pack.slug === packSlug)) {
      await this.hookLoader.createHookPack({
        scope: 'user',
        projectId: null,
        packSlug,
        name: 'Default Safety',
        description: 'Starter safety & tool diagnostics hook pack for DotAgents.',
      });
    }

    const refreshed = await this.hookLoader.listGlobalHookPacks();
    const starterPack = refreshed.packs.find((pack) => pack.slug === packSlug);
    for (const spec of STARTER_HOOK_SPECS) {
      if (starterPack?.hooks.some((entry) => entry.slug === spec.slug)) continue;
      await this.hookLoader.savePackHookSource({
        scope: 'user',
        projectId: null,
        packSlug,
        slug: spec.slug,
        source: spec.source,
      });
    }
  }
}
