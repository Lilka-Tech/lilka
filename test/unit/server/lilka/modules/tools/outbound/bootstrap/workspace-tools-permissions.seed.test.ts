import { describe, expect, it } from 'bun:test';
import { WorkspaceToolsPermissionsSeed } from '@/server/lilka/tools/outbound/bootstrap/workspace-tools-permissions.seed';
import { AgentType } from '@/server/shared/enums/agents/agent-type.enum';

const tools = [
  { id: 'tool-file-read', name: 'file_read', group: 'filesystem' },
  { id: 'tool-file-write', name: 'file_write', group: 'filesystem' },
  { id: 'tool-grep-search', name: 'grep_search', group: 'code' },
  { id: 'tool-file-edit-range', name: 'file_edit_range', group: 'code' },
  { id: 'tool-ast-edit', name: 'ast_edit', group: 'code' },
  { id: 'tool-run-shell', name: 'run_shell', group: 'system' },
  { id: 'tool-remote-read', name: 'read_file', group: 'git_workspace' },
  { id: 'tool-remote-edit', name: 'edit_file', group: 'git_workspace' },
  { id: 'tool-memory-write', name: 'publish_memory_candidates', group: 'workspace' },
];

function setup(
  agents: { id: string; name: string; type?: AgentType; scopeProjectId?: string | null }[],
  options?: {
    existingPermissions?: Array<{ agentId: string; toolId: string }>;
    projects?: Array<{ id: string; localFolderPath?: string | null; gitOrigins?: Array<{ url: string }> | null }>;
  },
) {
  const grants: { agentId: string; toolId: string }[] = [];
  const deletions: Array<Record<string, unknown>> = [];
  const existing = options?.existingPermissions ?? [];
  const seed = new WorkspaceToolsPermissionsSeed(
    { execute: async () => agents } as never,
    {
      find: options?.existingPermissions ? async () => existing : undefined,
      findOne: async ({ where }: { where: { agentId: string; toolId: string } }) =>
        existing.find((row) => row.agentId === where.agentId && row.toolId === where.toolId) ?? null,
      delete: async (criteria: Record<string, unknown>) => {
        deletions.push(criteria);
      },
    } as never,
    {
      execute: async (input: { agentId: string; toolId: string }) => {
        grants.push(input);
        return input;
      },
    } as never,
    { execute: async (filter?: { name?: string }) => (filter?.name ? tools.filter((tool) => tool.name === filter.name) : tools) } as never,
    { values: () => tools } as never,
    options?.projects ? ({ find: async () => options.projects } as never) : undefined,
  );
  return { seed, grants, deletions };
}

describe('WorkspaceToolsPermissionsSeed', () => {
  it('grants workspace tools to the global lilkagent without memory-write tools', async () => {
    const { seed, grants } = setup([{ id: 'global-agent', name: 'lilkagent', type: AgentType.INTERNAL, scopeProjectId: null }]);
    await seed.seedPermissions();

    const toolIds = grants.filter((grant) => grant.agentId === 'global-agent').map((grant) => grant.toolId);
    expect(toolIds).toContain('tool-file-read');
    expect(toolIds).toContain('tool-file-write');
    expect(toolIds).not.toContain('tool-memory-write');
  });

  it('grants code and system tools while excluding git_workspace on local project-scoped lilkagent', async () => {
    const { seed, grants } = setup([{ id: 'project-agent', name: 'lilkagent', type: AgentType.INTERNAL, scopeProjectId: 'project-1' }], {
      projects: [{ id: 'project-1', localFolderPath: '/tmp/local-repo', gitOrigins: [{ url: 'https://example.com/repo.git' }] }],
    });
    await seed.seedPermissions();

    const toolIds = grants.filter((grant) => grant.agentId === 'project-agent').map((grant) => grant.toolId);
    expect(toolIds).toContain('tool-file-read');
    expect(toolIds).toContain('tool-file-write');
    expect(toolIds).toContain('tool-grep-search');
    expect(toolIds).toContain('tool-file-edit-range');
    expect(toolIds).toContain('tool-ast-edit');
    expect(toolIds).toContain('tool-run-shell');
    expect(toolIds).not.toContain('tool-remote-read');
    expect(toolIds).not.toContain('tool-remote-edit');
    expect(toolIds).not.toContain('tool-memory-write');
  });

  it('revokes previously seeded git_workspace permissions and idempotently adds code tools on existing local projects', async () => {
    const { seed, grants, deletions } = setup([{ id: 'project-agent', name: 'lilkagent', type: AgentType.INTERNAL, scopeProjectId: 'project-1' }], {
      existingPermissions: [
        { agentId: 'project-agent', toolId: 'tool-file-read' },
        { agentId: 'project-agent', toolId: 'tool-remote-read' },
        { agentId: 'project-agent', toolId: 'tool-remote-edit' },
      ],
      projects: [{ id: 'project-1', localFolderPath: '/tmp/local-repo', gitOrigins: [] }],
    });
    await seed.seedPermissions();

    expect(deletions).toHaveLength(1);
    expect(deletions[0]).toMatchObject({ agentId: 'project-agent' });
    const grantedIds = grants.map((grant) => grant.toolId);
    expect(grantedIds).toContain('tool-grep-search');
    expect(grantedIds).toContain('tool-file-edit-range');
    expect(grantedIds).toContain('tool-ast-edit');
    expect(grantedIds).not.toContain('tool-file-read');
    expect(grantedIds).not.toContain('tool-remote-read');
  });

  it('grants git_workspace tools only to remote-branch-only projects without a localFolderPath', async () => {
    const { seed, grants, deletions } = setup([{ id: 'remote-agent', name: 'lilkagent', type: AgentType.INTERNAL, scopeProjectId: 'project-remote' }], {
      projects: [{ id: 'project-remote', localFolderPath: null, gitOrigins: [{ url: 'https://example.com/repo.git' }] }],
    });
    await seed.seedPermissions();

    const grantedIds = grants.map((grant) => grant.toolId);
    expect(grantedIds).toContain('tool-remote-read');
    expect(grantedIds).toContain('tool-remote-edit');
    expect(grantedIds).toContain('tool-grep-search');
    expect(deletions).toEqual([]);
  });

  it('scopes seedPermissionsForProject to the requested project lilkagent', async () => {
    const { seed, grants } = setup([
      { id: 'proj-a-agent', name: 'lilkagent', type: AgentType.INTERNAL, scopeProjectId: 'proj-a' },
      { id: 'proj-b-agent', name: 'lilkagent', type: AgentType.INTERNAL, scopeProjectId: 'proj-b' },
    ]);
    await seed.seedPermissionsForProject('proj-b');

    expect(grants.length).toBeGreaterThan(0);
    expect(grants.every((grant) => grant.agentId === 'proj-b-agent')).toBe(true);
  });

  it('does not grant tools to an unrelated agent', async () => {
    const { seed, grants } = setup([{ id: 'other-agent', name: 'Custom reviewer', type: AgentType.INTERNAL, scopeProjectId: null }]);
    await seed.seedPermissions();
    expect(grants).toEqual([]);
  });

  it('batch-loads tools and existing permissions in 2 queries and scopes to targetAgentId when provided', async () => {
    const grants: { agentId: string; toolId: string }[] = [];
    let toolQueries = 0;
    let permissionFindQueries = 0;
    let permissionFindOneQueries = 0;

    const seed = new WorkspaceToolsPermissionsSeed(
      {
        execute: async () => [
          { id: 'proj-a-lilkagent', name: 'lilkagent', type: AgentType.INTERNAL, scopeProjectId: 'proj-a' },
          { id: 'proj-b-lilkagent', name: 'lilkagent', type: AgentType.INTERNAL, scopeProjectId: 'proj-b' },
        ],
      } as never,
      {
        find: async () => {
          permissionFindQueries += 1;
          return [{ agentId: 'proj-a-lilkagent', toolId: 'tool-file-read' }];
        },
        findOne: async () => {
          permissionFindOneQueries += 1;
          return null;
        },
        delete: async () => undefined,
      } as never,
      {
        execute: async (input: { agentId: string; toolId: string }) => {
          grants.push(input);
          return input;
        },
      } as never,
      {
        execute: async (filter?: { name?: string }) => {
          toolQueries += 1;
          return filter?.name ? tools.filter((tool) => tool.name === filter.name) : tools;
        },
      } as never,
      { values: () => tools } as never,
    );

    await seed.seedPermissions('proj-a-lilkagent');

    expect(toolQueries).toBe(1);
    expect(permissionFindQueries).toBe(1);
    expect(permissionFindOneQueries).toBe(0);
    expect(grants.every((grant) => grant.agentId === 'proj-a-lilkagent')).toBe(true);
    expect(grants.map((grant) => grant.toolId).sort()).toEqual(
      ['tool-file-write', 'tool-grep-search', 'tool-file-edit-range', 'tool-ast-edit', 'tool-run-shell'].sort(),
    );
  });

  it('prunes and idempotently revokes global admin noise, legacy DB hooks, redundant shell/fs duplicates, run_line, and retired execute/list_tools from project lilkagent', async () => {
    const extendedTools = [
      ...tools,
      { id: 'tool-list-assignable', name: 'list_assignable_tools', group: 'harness-control' },
      { id: 'tool-create-line-workflow', name: 'create_line_workflow', group: 'harness-control' },
      { id: 'tool-create-task', name: 'create_task', group: 'harness-control' },
      { id: 'tool-run-line', name: 'run_line', group: 'harness-control' },
      { id: 'tool-git-commit', name: 'git_commit', group: 'git' },
      { id: 'tool-cloud-admin', name: 'cloud_admin', group: 'workspace' },
      { id: 'tool-create-project', name: 'create_project', group: 'workspace' },
      { id: 'tool-delegate-project', name: 'delegate_to_project', group: 'workspace' },
      { id: 'tool-update-user-settings', name: 'update_user_settings', group: 'workspace' },
      { id: 'tool-list-hooks', name: 'list_hooks', group: 'harness-control' },
      { id: 'tool-create-hook', name: 'create_hook', group: 'harness-control' },
      { id: 'tool-shell-ls', name: 'shell_ls', group: 'shell' },
      { id: 'tool-dir-list', name: 'dir_list', group: 'filesystem' },
      { id: 'tool-file-create', name: 'file_create', group: 'filesystem' },
      { id: 'tool-execute', name: 'execute', group: 'code_mode' },
      { id: 'tool-list-tools', name: 'list_tools', group: 'harness-control' },
    ];
    const grants: Array<{ agentId: string; toolId: string }> = [];
    const deletions: Array<Record<string, unknown>> = [];
    const existing = [
      { agentId: 'project-agent', toolId: 'tool-file-read' },
      { agentId: 'project-agent', toolId: 'tool-run-line' },
      { agentId: 'project-agent', toolId: 'tool-git-commit' },
      { agentId: 'project-agent', toolId: 'tool-cloud-admin' },
      { agentId: 'project-agent', toolId: 'tool-list-hooks' },
      { agentId: 'project-agent', toolId: 'tool-shell-ls' },
      { agentId: 'project-agent', toolId: 'tool-execute' },
      { agentId: 'project-agent', toolId: 'tool-list-tools' },
    ];
    const seed = new WorkspaceToolsPermissionsSeed(
      { execute: async () => [{ id: 'project-agent', name: 'lilkagent', type: AgentType.INTERNAL, scopeProjectId: 'project-1' }] } as never,
      {
        find: async () => existing,
        findOne: async () => null,
        delete: async (criteria: Record<string, unknown>) => {
          deletions.push(criteria);
        },
      } as never,
      {
        execute: async (input: { agentId: string; toolId: string }) => {
          grants.push(input);
          return input;
        },
      } as never,
      { execute: async () => extendedTools } as never,
      { values: () => extendedTools } as never,
      { find: async () => [{ id: 'project-1', localFolderPath: '/tmp/local-repo', gitOrigins: [] }] } as never,
    );

    await seed.seedPermissions('project-agent');

    const grantedIds = grants.map((grant) => grant.toolId);
    expect(grantedIds).toContain('tool-file-write');
    expect(grantedIds).toContain('tool-run-shell');
    expect(grantedIds).toContain('tool-list-assignable');
    expect(grantedIds).toContain('tool-create-line-workflow');
    expect(grantedIds).toContain('tool-create-task');
    for (const excludedId of [
      'tool-run-line',
      'tool-git-commit',
      'tool-cloud-admin',
      'tool-create-project',
      'tool-delegate-project',
      'tool-update-user-settings',
      'tool-list-hooks',
      'tool-create-hook',
      'tool-shell-ls',
      'tool-dir-list',
      'tool-file-create',
      'tool-execute',
      'tool-list-tools',
    ]) {
      expect(grantedIds).not.toContain(excludedId);
    }

    expect(deletions).toHaveLength(1);
    const revokedValue = (deletions[0]?.toolId as { value?: string[] })?.value ?? [];
    expect(revokedValue.sort()).toEqual([
      'tool-cloud-admin',
      'tool-execute',
      'tool-git-commit',
      'tool-list-hooks',
      'tool-list-tools',
      'tool-run-line',
      'tool-shell-ls',
    ]);
  });

  it('keeps curated global tools on global lilkagent while excluding and revoking non-allowlisted built-in tools and preserving user custom tools', async () => {
    const extendedTools = [
      ...tools,
      { id: 'tool-create-project', name: 'create_project', group: 'workspace' },
      { id: 'tool-delegate-project', name: 'delegate_to_project', group: 'workspace' },
      { id: 'tool-get-setup', name: 'get_setup_status', group: 'workspace' },
      { id: 'tool-update-user-settings', name: 'update_user_settings', group: 'workspace' },
      { id: 'tool-list-acp', name: 'list_acp_providers', group: 'workspace' },
      { id: 'tool-create-task', name: 'create_task', group: 'harness-control' },
      { id: 'tool-post-task-comments', name: 'post_task_comments', group: 'harness-control' },
      { id: 'tool-run-line', name: 'run_line', group: 'harness-control' },
      { id: 'tool-git-push', name: 'git_push', group: 'git' },
      { id: 'tool-decide-score', name: 'decide_score', group: 'decisions' },
      { id: 'tool-run-js', name: 'run_js', group: 'code' },
      { id: 'tool-list-hooks', name: 'list_hooks', group: 'harness-control' },
      { id: 'tool-execute', name: 'execute', group: 'code_mode' },
      { id: 'tool-list-tools', name: 'list_tools', group: 'harness-control' },
      { id: 'tool-read-trigger', name: 'read_trigger_source', group: 'workspace' },
      { id: 'tool-custom-db', name: 'my_custom_http_tool', group: 'custom_tools', kind: 'custom' },
      { id: 'tool-custom-pack', name: 'add_pair', group: 'bench' },
    ];
    const grants: Array<{ agentId: string; toolId: string }> = [];
    const deletions: Array<Record<string, unknown>> = [];
    const existing = [
      { agentId: 'global-agent', toolId: 'tool-execute' },
      { agentId: 'global-agent', toolId: 'tool-list-tools' },
      { agentId: 'global-agent', toolId: 'tool-list-hooks' },
      { agentId: 'global-agent', toolId: 'tool-run-line' },
      { agentId: 'global-agent', toolId: 'tool-git-push' },
      { agentId: 'global-agent', toolId: 'tool-decide-score' },
      { agentId: 'global-agent', toolId: 'tool-remote-read' },
      { agentId: 'global-agent', toolId: 'tool-custom-db' },
      { agentId: 'global-agent', toolId: 'tool-custom-pack' },
    ];
    const seed = new WorkspaceToolsPermissionsSeed(
      { execute: async () => [{ id: 'global-agent', name: 'lilkagent', type: AgentType.INTERNAL, scopeProjectId: null }] } as never,
      {
        find: async () => existing,
        findOne: async () => null,
        delete: async (criteria: Record<string, unknown>) => {
          deletions.push(criteria);
        },
      } as never,
      {
        execute: async (input: { agentId: string; toolId: string }) => {
          grants.push(input);
          return input;
        },
      } as never,
      { execute: async () => extendedTools } as never,
      { values: () => extendedTools } as never,
    );

    await seed.seedPermissions('global-agent');

    const grantedIds = grants.map((grant) => grant.toolId);
    expect(grantedIds).toContain('tool-create-project');
    expect(grantedIds).toContain('tool-delegate-project');
    expect(grantedIds).toContain('tool-get-setup');
    expect(grantedIds).toContain('tool-update-user-settings');
    expect(grantedIds).toContain('tool-list-acp');
    expect(grantedIds).toContain('tool-create-task');
    expect(grantedIds).toContain('tool-post-task-comments');
    expect(grantedIds).not.toContain('tool-run-line');
    expect(grantedIds).not.toContain('tool-git-push');
    expect(grantedIds).not.toContain('tool-decide-score');
    expect(grantedIds).not.toContain('tool-run-js');
    expect(grantedIds).not.toContain('tool-remote-read');
    expect(grantedIds).not.toContain('tool-list-hooks');
    expect(grantedIds).not.toContain('tool-execute');
    expect(grantedIds).not.toContain('tool-list-tools');
    expect(grantedIds).not.toContain('tool-memory-write');
    expect(grantedIds).not.toContain('tool-read-trigger');

    expect(deletions).toHaveLength(1);
    const revokedValue = (deletions[0]?.toolId as { value?: string[] })?.value ?? [];
    expect(revokedValue.sort()).toEqual([
      'tool-decide-score',
      'tool-execute',
      'tool-git-push',
      'tool-list-hooks',
      'tool-list-tools',
      'tool-remote-read',
      'tool-run-line',
    ]);
    expect(revokedValue).not.toContain('tool-custom-db');
    expect(revokedValue).not.toContain('tool-custom-pack');
  });

  it('prunes non-allowlisted tools on both project and global lilkagent and gates work_browser to desktop (!LILKA_HEADLESS)', async () => {
    const noisyWrappers = [
      { id: 't-pwd', name: 'shell_print_work_directory', group: 'shell' },
      { id: 't-head', name: 'shell_head', group: 'shell' },
      { id: 't-tail', name: 'shell_tail', group: 'shell' },
      { id: 't-wc', name: 'shell_wc', group: 'shell' },
      { id: 't-which', name: 'shell_which', group: 'shell' },
      { id: 't-rename', name: 'file_rename', group: 'filesystem' },
      { id: 't-line-count', name: 'file_line_count', group: 'filesystem' },
      { id: 't-dir-list', name: 'dir_list', group: 'filesystem' },
      { id: 't-file-search', name: 'file_search', group: 'filesystem' },
      { id: 't-rtk', name: 'rtk_filter_text', group: 'shell' },
      { id: 't-proc-conv', name: 'process_conversation', group: 'workspace' },
      { id: 't-json-parse', name: 'json_parse', group: 'system' },
      { id: 't-rename-conv', name: 'rename_current_conversation', group: 'workspace' },
      { id: 't-class-diag', name: 'class_diagram', group: 'code' },
    ];
    const extendedTools = [
      ...tools,
      ...noisyWrappers,
      { id: 't-user-hooks', name: 'manage_user_hooks', group: 'user_hooks' },
      { id: 't-wb-snap', name: 'work_browser_snapshot', group: 'work_browser' },
    ];
    const previousHeadless = process.env.LILKA_HEADLESS;
    process.env.LILKA_HEADLESS = 'true';
    try {
      const grants: Array<{ agentId: string; toolId: string }> = [];
      const deletions: Array<Record<string, unknown>> = [];
      const existing = [
        { agentId: 'global-agent', toolId: 't-wb-snap' },
        { agentId: 'global-agent', toolId: 't-pwd' },
        { agentId: 'global-agent', toolId: 't-user-hooks' },
        { agentId: 'project-agent', toolId: 't-wb-snap' },
        { agentId: 'project-agent', toolId: 't-user-hooks' },
        { agentId: 'project-agent', toolId: 't-class-diag' },
      ];
      const seed = new WorkspaceToolsPermissionsSeed(
        {
          execute: async () => [
            { id: 'global-agent', name: 'lilkagent', type: AgentType.INTERNAL, scopeProjectId: null },
            { id: 'project-agent', name: 'lilkagent', type: AgentType.INTERNAL, scopeProjectId: 'proj-1' },
          ],
        } as never,
        {
          find: async () => existing,
          findOne: async () => null,
          delete: async (criteria: Record<string, unknown>) => {
            deletions.push(criteria);
          },
        } as never,
        {
          execute: async (input: { agentId: string; toolId: string }) => {
            grants.push(input);
            return input;
          },
        } as never,
        { execute: async () => extendedTools } as never,
        { values: () => extendedTools } as never,
        { find: async () => [{ id: 'proj-1', localFolderPath: '/tmp/local-repo', gitOrigins: [] }] } as never,
      );

      await seed.seedPermissions();

      const globalGranted = grants.filter((g) => g.agentId === 'global-agent').map((g) => g.toolId);
      const projectGranted = grants.filter((g) => g.agentId === 'project-agent').map((g) => g.toolId);

      for (const wrapper of noisyWrappers) {
        expect(globalGranted).not.toContain(wrapper.id);
        expect(projectGranted).not.toContain(wrapper.id);
      }
      expect(projectGranted).not.toContain('t-user-hooks');
      expect(globalGranted).not.toContain('t-user-hooks');
      expect(globalGranted).not.toContain('t-wb-snap');
      expect(projectGranted).not.toContain('t-wb-snap');

      const globalRevoked = deletions.filter((d) => d.agentId === 'global-agent').flatMap((d) => (d.toolId as { value?: string[] })?.value ?? []);
      expect(globalRevoked.sort()).toEqual(['t-pwd', 't-user-hooks', 't-wb-snap']);

      const projectRevoked = deletions.filter((d) => d.agentId === 'project-agent').flatMap((d) => (d.toolId as { value?: string[] })?.value ?? []);
      expect(projectRevoked.sort()).toEqual(['t-class-diag', 't-user-hooks', 't-wb-snap']);

      // Desktop mode (!LILKA_HEADLESS): work_browser group IS granted
      delete process.env.LILKA_HEADLESS;
      const desktopGrants: Array<{ agentId: string; toolId: string }> = [];
      const desktopSeed = new WorkspaceToolsPermissionsSeed(
        { execute: async () => [{ id: 'global-agent', name: 'lilkagent', type: AgentType.INTERNAL, scopeProjectId: null }] } as never,
        { find: async () => [], findOne: async () => null, delete: async () => undefined } as never,
        { execute: async (input: { agentId: string; toolId: string }) => desktopGrants.push(input) } as never,
        { execute: async () => extendedTools } as never,
        { values: () => extendedTools } as never,
      );
      await desktopSeed.seedPermissions();
      expect(desktopGrants.map((g) => g.toolId)).toContain('t-wb-snap');
    } finally {
      if (previousHeadless === undefined) delete process.env.LILKA_HEADLESS;
      else process.env.LILKA_HEADLESS = previousHeadless;
    }
  });
});
