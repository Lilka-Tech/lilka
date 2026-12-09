import { describe, expect, it } from 'bun:test';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { SubagentMessageDispatcherContract } from '@/server/lilka/messages/domain/contracts/subagent-message-dispatcher.contract';
import { DotAgentsScriptRunnerService } from '@/server/lilka/tools/application/services/dotagents-script-runner.service';
import { DotAgentsSubagentCapabilityService } from '@/server/lilka/tools/application/services/dotagents-subagent-capability.service';
import { DotAgentsToolLoaderService } from '@/server/lilka/tools/application/services/dotagents-tool-loader.service';
import type { ToolDefinition, ToolExecutionScope } from '@/server/lilka/tools/domain/types/tool.types';
import { DOTAGENTS_SCRIPT_TOOLS } from '@/server/lilka/tools/outbound/seed/dotagents-script-tools.seed';
import { SUBAGENT_TOOL_SPECS } from '@/server/lilka/tools/outbound/seed/dotagents-subagent-tools.data';

const logger = { info() {}, warn() {} } as never;

const subagentSeeds = DOTAGENTS_SCRIPT_TOOLS.filter((tool) => tool.packSlug === 'ai' && SUBAGENT_TOOL_SPECS.some((spec) => spec.slug === tool.slug));

async function loadSubagentTools(dispatcher: SubagentMessageDispatcherContract) {
  const directory = await mkdtemp(join(tmpdir(), 'lilka-subagent-bridge-'));
  await mkdir(join(directory, 'tools', 'ai'), { recursive: true });
  for (const tool of subagentSeeds) {
    await writeFile(join(directory, 'tools', 'ai', tool.entrypoint), tool.source);
  }
  const tools = subagentSeeds.map((tool) => ({
    slug: tool.slug,
    packSlug: 'ai',
    scope: 'user',
    projectId: null,
    scopeRoot: directory,
    relativePath: `.agents/tools/ai/${tool.slug}.yaml`,
    absolutePath: join(directory, 'tools', 'ai', `${tool.slug}.yaml`),
    overridesGlobal: false,
    overriddenByProject: false,
    yaml: '',
    definition: { kind: 'script', ...tool.definition },
    sourceFiles: { [tool.entrypoint]: tool.source },
  }));
  const registered = new Map<string, ToolDefinition>();
  const registry = {
    get: (name: string) => registered.get(name),
    register: (name: string, definition: ToolDefinition) => registered.set(name, definition),
  } as never;
  const files = { list: async () => ({ tools, packs: [] }), projectWorkspaceRoot: async () => directory } as never;
  const capability = new DotAgentsSubagentCapabilityService({
    get: (token: unknown) => {
      if (token === SubagentMessageDispatcherContract) return dispatcher;
      throw new Error('not found');
    },
  } as never);
  const capabilities = {
    build: (granted: string[], scope?: ToolExecutionScope) => (granted.includes('subagents') ? { subagents: capability.build(scope) } : {}),
  };

  const loaded = await new DotAgentsToolLoaderService(logger, files, new DotAgentsScriptRunnerService(), registry, capabilities as never).loadUserScriptTools();
  expect(loaded.loaded.sort()).toEqual(subagentSeeds.map((tool) => tool.slug).sort());
  return { directory, registered };
}

describe('DotAgents subagent bridge pack', () => {
  it('inspects a delivery receipt through the seeded TypeScript tool', async () => {
    const dispatcher = {
      inspectDelivery: async (input: Record<string, unknown>) => ({ status: 'completed', input }),
    } as unknown as SubagentMessageDispatcherContract;
    const { directory, registered } = await loadSubagentTools(dispatcher);
    try {
      const result = await registered.get('inspect_subagent_delivery')!.execute!({ subagentId: 'child-1', receiptId: 'receipt-1' }, undefined, {
        conversationId: 'parent-1',
        memoryPrincipal: 'account-1',
      });

      expect(result).toEqual({
        status: 'completed',
        input: { callerConversationId: 'parent-1', subagentId: 'child-1', receiptId: 'receipt-1', accountUserId: 'account-1' },
      });
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });

  it('routes ask_parent and message_subagent through the seeded TypeScript tools', async () => {
    const dispatcher = {
      askParentFromChild: async (input: Record<string, unknown>) => ({ answer: `parent answered ${input.question}` }),
      dispatch: async (input: Record<string, unknown>) => ({ text: `delivered: ${input.message}`, input }),
    } as unknown as SubagentMessageDispatcherContract;
    const { directory, registered } = await loadSubagentTools(dispatcher);
    try {
      const scope: ToolExecutionScope = { conversationId: 'child-1', memoryPrincipal: 'account-1', subagent: { currentDepth: 0 } };

      expect(await registered.get('ask_parent')!.execute!({ question: 'proceed?' }, undefined, scope)).toEqual({ text: 'parent answered proceed?' });
      const delivered = (await registered.get('message_subagent')!.execute!({ subagentId: 'grandchild', message: 'go' }, undefined, scope)) as {
        text: string;
      };
      expect(delivered.text).toBe('delivered: go');
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });

  it('runs submit_result through the in-process delegation context', async () => {
    const dispatcher = {} as SubagentMessageDispatcherContract;
    const { directory, registered } = await loadSubagentTools(dispatcher);
    try {
      const calls: Array<[string, Record<string, unknown>]> = [];
      const result = await registered.get('submit_result')!.execute!({ result: 'final answer' }, undefined, {
        conversationId: 'child-1',
        subagent: {
          discovery: {
            executeSubagent: async (name, args) => {
              calls.push([name, args]);
              return { accepted: true, result: args.result };
            },
          },
        },
      });

      expect(result).toEqual({ accepted: true, result: 'final answer', control: 'submit_result' });
      expect(calls).toEqual([['submit_result', { result: 'final answer' }]]);
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });
});
