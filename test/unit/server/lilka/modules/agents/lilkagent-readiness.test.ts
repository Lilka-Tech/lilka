import { describe, expect, it, mock } from 'bun:test';
import { displayChatAgentName } from '@/client/lilka/components/molecules/AgentAgencyPicker/AgentAgencyPicker.helpers';
import { parseDelegationRenderMarker } from '@/client/lilka/components/molecules/AgentMsg/DelegationCardPreview';
import { parseConfigRenderMarker } from '@/client/lilka/features/chat/components/ConfigCardPreview';
import { en as EN_CATALOG } from '@/client/lilka/i18n/en';
import { es as ES_CATALOG } from '@/client/lilka/i18n/es';
import { pt as PT_CATALOG } from '@/client/lilka/i18n/pt';
import { GlobalDefaultAgentSeed } from '@/server/lilka/agents/outbound/seed/global-default-agent.seed';
import { DotAgentsAgentCapabilityService } from '@/server/lilka/tools/application/services/dotagents-agent-capability.service';
import { WorkspaceToolsPermissionsSeed } from '@/server/lilka/tools/outbound/bootstrap/workspace-tools-permissions.seed';
import { WorkspaceToolsMappers } from '@/server/lilka/tools/outbound/tools/workspace-mappers';
import {
  GLOBAL_LILKAGENT_DESCRIPTION,
  GLOBAL_LILKAGENT_PROMPT,
  LEGACY_GLOBAL_LILKAGENT_PROMPT,
  LILKAGENT_DESCRIPTION,
} from '@/server/shared/constants/lilkagent.constants';
import { AgentType } from '@/server/shared/enums/agents/agent-type.enum';
import { hasNativeAgentName } from '@/server/shared/types/native-agent-identity';

describe('Lil K-agent readiness & Home -> Lil K-agent rename (Onda 4)', () => {
  it('protects lilkagent as a native agent identity', () => {
    expect(hasNativeAgentName('lilkagent')).toBe(true);
    expect(hasNativeAgentName('Lilkagent')).toBe(true);
  });

  it('upgrades legacy global lilkagent prompt, description, Core Skills, and global hooks idempotently', async () => {
    const updateAgent = mock(async () => ({}));
    const givePermission = mock(async () => ({}));
    const ensureForGlobalLilkagent = mock(async () => {});

    const seed = new GlobalDefaultAgentSeed(
      {
        execute: async () => [
          {
            id: 'global-lilkagent-id',
            name: 'lilkagent',
            scopeProjectId: null,
            description: LILKAGENT_DESCRIPTION,
            systemPrompt: LEGACY_GLOBAL_LILKAGENT_PROMPT,
          },
        ],
      } as never,
      { execute: mock(async () => ({})) } as never,
      undefined,
      { execute: updateAgent } as never,
      { execute: async (name: string) => ({ id: `skill-${name}`, name, installationOrigin: 'system', originCapabilityId: null }) } as never,
      { execute: givePermission } as never,
      { find: async () => [], findOne: async () => null } as never,
      { ensureForGlobalLilkagent } as never,
    );

    await seed.runBootstrap();

    expect(updateAgent).toHaveBeenCalledWith(
      'global-lilkagent-id',
      expect.objectContaining({
        description: GLOBAL_LILKAGENT_DESCRIPTION,
        systemPrompt: GLOBAL_LILKAGENT_PROMPT,
        injectSkillMarkdown: true,
      }),
      { nativeIdentityMigration: true },
    );
    expect(givePermission).toHaveBeenCalledTimes(1);
    expect(givePermission).toHaveBeenCalledWith(expect.objectContaining({ skillId: 'skill-Lilka Harness Engineer' }));
    expect(ensureForGlobalLilkagent).toHaveBeenCalledWith('global-lilkagent-id');
  });

  it('preserves user-customized global lilkagent prompts during bootstrap', async () => {
    const updateAgent = mock(async () => ({}));
    const seed = new GlobalDefaultAgentSeed(
      {
        execute: async () => [
          {
            id: 'global-lilkagent-id',
            name: 'lilkagent',
            scopeProjectId: null,
            description: GLOBAL_LILKAGENT_DESCRIPTION,
            systemPrompt: 'My custom user prompt for Lil K-agent.',
          },
        ],
      } as never,
      { execute: mock(async () => ({})) } as never,
      undefined,
      { execute: updateAgent } as never,
    );

    await seed.runBootstrap();
    expect(updateAgent).not.toHaveBeenCalled();
  });

  it('grants curated tools (shell, settings, tasks) to global lilkagent while withholding non-allowlisted built-in tools', async () => {
    const tools = [
      { id: 't-shell', name: 'run_shell', group: 'shell' },
      { id: 't-settings', name: 'get_user_settings', group: 'workspace' },
      { id: 't-create-task', name: 'create_task', group: 'harness-control' },
      { id: 't-user-hooks', name: 'manage_user_hooks', group: 'user_hooks' },
      { id: 't-mem-write', name: 'publish_memory_candidates', group: 'workspace' },
      { id: 't-run-line', name: 'run_line', group: 'harness-control' },
    ];
    const grants: Array<{ agentId: string; toolId: string }> = [];
    const seed = new WorkspaceToolsPermissionsSeed(
      { execute: async () => [{ id: 'global-1', name: 'lilkagent', type: AgentType.INTERNAL, scopeProjectId: null }] } as never,
      { findOne: async () => null, delete: async () => undefined } as never,
      { execute: async (input: { agentId: string; toolId: string }) => grants.push(input) } as never,
      { execute: async ({ name }: { name?: string }) => (name ? tools.filter((t) => t.name === name) : tools) } as never,
      { values: () => tools } as never,
    );

    await seed.seedPermissions();
    const grantedIds = grants.map((grant) => grant.toolId);
    expect(grantedIds).toContain('t-shell');
    expect(grantedIds).toContain('t-settings');
    expect(grantedIds).toContain('t-create-task');
    expect(grantedIds).not.toContain('t-user-hooks');
    expect(grantedIds).not.toContain('t-mem-write');
    expect(grantedIds).not.toContain('t-run-line');
  });

  it('allows global get_agent inspection while enforcing project boundary when projectId is set', async () => {
    const agents = new Map([
      ['global-1', { id: 'global-1', name: 'lilkagent', description: 'Global', scopeType: 'global', scopeProjectId: null, systemPrompt: 'hi' }],
      ['proj-b-1', { id: 'proj-b-1', name: 'Builder', description: 'B', scopeType: 'project', scopeProjectId: 'project-b', systemPrompt: 'b' }],
    ]);
    const cap = new DotAgentsAgentCapabilityService(
      { get: () => undefined } as never,
      { execute: async () => [...agents.values()] } as never,
      { execute: async (id: string) => agents.get(id) ?? null } as never,
      { execute: async () => [] } as never,
      {} as never,
      {} as never,
      {} as never,
      new WorkspaceToolsMappers(),
    ).build() as { get: (projectId: string | null, id: string) => Promise<{ id: string; scopeType: string | null }> };

    const globalResult = await cap.get(null, 'global-1');
    expect(globalResult.id).toBe('global-1');
    expect(globalResult.scopeType).toBe('global');

    await expect(cap.get('project-a', 'proj-b-1')).rejects.toThrow(/does not belong to the active project/);
  });

  it('renames Home -> Lil K-agent consistently across en/pt/es, picker display name, and config/delegation markers', () => {
    expect(EN_CATALOG['home.title']).toBe('Lil K-agent');
    expect(PT_CATALOG['home.title']).toBe('Lil K-agent');
    expect(ES_CATALOG['home.title']).toBe('Lil K-agent');
    expect(EN_CATALOG['settings.lilkagent.nav']).toBe('Lil K-agent');
    expect(PT_CATALOG['settings.lilkagent.nav']).toBe('Lil K-agent');
    expect(ES_CATALOG['settings.lilkagent.nav']).toBe('Lil K-agent');
    expect(EN_CATALOG['commandPalette.nav.home']).toContain('Lil K-agent');
    expect(PT_CATALOG['commandPalette.nav.home']).toContain('Lil K-agent');
    expect(ES_CATALOG['commandPalette.nav.home']).toContain('Lil K-agent');
    expect(displayChatAgentName('lilkagent')).toBe('Lil K-agent');

    for (const section of ['provider', 'tier', 'lilka_free', 'acp', 'profile', 'lilkagent'] as const) {
      expect(parseConfigRenderMarker(JSON.stringify({ __lilka_render: 'config', section }))).toEqual({ section });
    }
    expect(parseDelegationRenderMarker(JSON.stringify({ __lilka_render: 'delegation', projectId: 'p1', conversationId: 'c1' }))).toEqual({
      projectId: 'p1',
      conversationId: 'c1',
    });
  });
});
