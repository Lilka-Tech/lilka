import 'reflect-metadata';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'bun:test';
import { randomUUID } from 'node:crypto';
import { readFile, realpath } from 'node:fs/promises';
import { join } from 'node:path';
import { EntitySchema, type Repository } from 'typeorm';
import { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import { DeleteAgentUseCase } from '@/server/lilka/agents/domain/use-cases/delete-agent.use-case';
import { EffectiveHookPlanResolver } from '@/server/lilka/hooks/application/planning';
import { HookRuntimeCoordinator, type RuntimePlan } from '@/server/lilka/hooks/application/runtime';
import { HookDotAgentsService } from '@/server/lilka/hooks/application/services/hook-dotagents.service';
import {
  HookActionEntity,
  HookConfigurationRepository,
  HookDefinitionEntity,
  HookReactionDispatchEntity,
  HookRevisionConflictError,
} from '@/server/lilka/hooks/domain';
import { ProjectHookDefaultsService } from '@/server/lilka/hooks/domain/services/project-hook-defaults.service';
import { HookMutationInputSchema, HookPreviewResponseSchema } from '@/server/lilka/hooks/inbound/dtos/hook-configuration.dto';
import { HookConfigurationService } from '@/server/lilka/hooks/inbound/hook-configuration.service';
import { HookConfigurationRouter } from '@/server/lilka/hooks/inbound/routers/hook-configuration.router';
import { OperationalActionAdapters } from '@/server/lilka/hooks/outbound/actions';
import { RegisteredSkillScriptCatalog } from '@/server/lilka/hooks/outbound/actions/registered-skill-script.catalog';
import { ExecutionTraceEntity } from '@/server/lilka/messages/journal/domain/entities/execution-trace.entity';
import { TraceEventEntity } from '@/server/lilka/messages/journal/domain/entities/trace-event.entity';
import { ProjectEntity } from '@/server/lilka/projects/domain/entities/project.entity';
import type { ProjectRepository } from '@/server/lilka/projects/domain/repositories/project.repository';
import { cascadeDeleteProjectOwnedResources, deleteProjectLocalMetadata } from '@/server/lilka/projects/domain/services/project-deletion-policy';
import { CreateProjectUseCase } from '@/server/lilka/projects/domain/use-cases/create-project.use-case';
import { MutationCreateProjectInput } from '@/server/lilka/projects/inbound/dtos/project.dto';
import { ProjectRouter } from '@/server/lilka/projects/inbound/routers/project.router';
import { TypeOrmProjectSnapshotUnitOfWorkAdapter } from '@/server/lilka/projects/outbound/adapters/typeorm-project-snapshot-unit-of-work.adapter';
import { SkillEntity } from '@/server/lilka/skills/domain/entities/skill.entity';
import type { SkillFileSyncService } from '@/server/lilka/skills/domain/services/skill-file-sync.service';
import type { SkillScriptService } from '@/server/lilka/skills/domain/services/skill-script.service';
import { UserSettingsEntity } from '@/server/lilka/user-settings/domain/entities/user-settings.entity';
import { DesktopTrpcContext } from '@/server/lilka/user-settings/inbound/middlewares/desktop-trpc.context';
import { CONTEXT_COMPRESSOR_AGENT_ID } from '@/server/shared/constants/context-compressor.constants';
import { LILKAGENT_NAME } from '@/server/shared/constants/lilkagent.constants';
import { parseHookYaml, portableHookName } from '@/server/shared/dotagents';
import { AgentType } from '@/server/shared/enums/agents/agent-type.enum';
import { createLilkaDbHarness, type LilkaDbHarness } from '../../../../harnesses/lilka-server.harness';
import { createTempWorkspace, overrideProcessEnv, type TempWorkspace } from '../../../../harnesses/temp-workspace';
import { createPinoLoggerMock } from '../../../../utils/logger.mock';

describe('Hook configuration API', () => {
  let dbHarness: LilkaDbHarness;
  let router: HookConfigurationRouter;
  const userId = randomUUID();
  const otherUserId = randomUUID();
  const projectId = randomUUID();
  const agentId = randomUUID();
  const actor = { userId };
  const otherActor = { userId: otherUserId };
  const action = (order = 0) => ({
    config: {
      id: randomUUID(),
      kind: 'transform' as const,
      enabled: true,
      order,
      condition: null,
      transform: { type: 'transform' as const, id: 'rtk' },
      config: {},
    },
    failurePolicy: { kind: 'continue' as const },
  });
  const draft = (
    owner: { type: 'user' | 'project' | 'agent'; id: string } = {
      type: 'project',
      id: projectId,
    },
    resolution: 'override' | 'compose' = 'compose',
  ) => ({
    owner,
    event: 'tool_calling_after' as const,
    resolution,
    enabled: true,
    order: 0,
    condition: null,
    actions: [action()],
  });

  beforeAll(async () => {
    dbHarness = await createLilkaDbHarness();
    await dbHarness.dataSource.getRepository(ProjectEntity).save({ id: projectId, name: 'Owned', ownerId: userId });
    await dbHarness.dataSource.getRepository(AgentEntity).save({ id: agentId, name: 'Scoped', scopeProjectId: projectId });
    router = new HookConfigurationRouter(new HookConfigurationService(dbHarness.dataSource));
  });

  afterAll(() => dbHarness.close());

  it('creates and lists a Project Hook only for its owner', async () => {
    const created = await router.createHook(actor, { draft: draft() });
    expect(
      await router.listHooks(actor, {
        owner: { type: 'project', id: projectId },
      }),
    ).toEqual([expect.objectContaining({ id: created.id, ownerType: 'project' })]);
  });

  it('assigns a newly created desktop Project to the trusted actor before authorizing Hooks', async () => {
    const projects = dbHarness.dataSource.getRepository(ProjectEntity);
    const create = new CreateProjectUseCase(
      createPinoLoggerMock() as never,
      {
        findAll: () => projects.find(),
        findById: (id: string) => projects.findOneBy({ id }),
        create: (data: Partial<ProjectEntity>) => projects.save(projects.create(data)),
      } as ProjectRepository,
    );
    const projectRouter = Object.assign(Object.create(ProjectRouter.prototype), {
      logger: createPinoLoggerMock(),
      createProjectUseCase: create,
      toProjectDetail: async (project: ProjectEntity) => project,
    }) as ProjectRouter;
    const input = MutationCreateProjectInput.parse({ name: 'Created while signed in', ownerId: otherUserId });
    expect(input).not.toHaveProperty('ownerId');
    const created = await projectRouter.createProject(input, actor);
    expect(await projects.findOneByOrFail({ id: created.id })).toMatchObject({ ownerId: userId });
    const newDraft = draft({ type: 'project', id: created.id });
    expect(await router.createHook(actor, { draft: newDraft })).toMatchObject({ ownerId: created.id });
    expect(await router.listHooks(actor, { owner: newDraft.owner })).toHaveLength(1);
    await expect(router.createHook(otherActor, { draft: newDraft })).rejects.toMatchObject({ code: 'FORBIDDEN' });
    await expect(router.listHooks(otherActor, { owner: newDraft.owner })).rejects.toMatchObject({ code: 'FORBIDDEN' });
    await expect(projectRouter.createProject({ name: 'No trusted identity' }, { userId: null })).rejects.toMatchObject({ code: 'UNAUTHORIZED' });
    // Internal callers without a desktop account retain their existing ownerless contract.
    const [offline, error] = await create.execute({ name: 'Internal offline creation' });
    expect(error).toBeNull();
    expect(offline?.ownerId).toBeNull();
  });

  it('supports User-scoped Hooks', async () => {
    const created = await router.createHook(actor, {
      draft: draft({ type: 'user', id: userId }),
    });
    expect(created).toMatchObject({ ownerType: 'user', ownerId: userId });
  });

  it('supports Agent-scoped Hooks through its Project owner', async () => {
    const created = await router.createHook(actor, {
      draft: draft({ type: 'agent', id: agentId }),
    });
    expect(created).toMatchObject({ ownerType: 'agent', ownerId: agentId });
  });

  it('rejects ownership failures', async () => {
    await expect(
      router.listHooks(otherActor, {
        owner: { type: 'project', id: projectId },
      }),
    ).rejects.toMatchObject({ code: 'FORBIDDEN' });
  });

  it('denies legacy owner NULL even offline and allows explicitly local-owned projects', async () => {
    const db = dbHarness.dataSource;
    const localId = randomUUID();
    const localProjectId = randomUUID();
    await db.getRepository(UserSettingsEntity).save({ id: localId, activeAccountId: null });
    await db.getRepository(ProjectEntity).save({ id: localProjectId, name: 'Offline', ownerId: null });
    const localDraft = draft({ type: 'project', id: localProjectId });
    await expect(router.createHook({ userId: localId }, { draft: localDraft })).rejects.toMatchObject({ code: 'FORBIDDEN' });
    const ownedId = randomUUID();
    await db.getRepository(ProjectEntity).save({ id: ownedId, name: 'Local owned', ownerId: localId });
    expect(await router.createHook({ userId: localId }, { draft: draft({ type: 'project', id: ownedId }) })).toMatchObject({ ownerId: ownedId });
    await expect(router.createHook({ userId: otherUserId }, { draft: localDraft })).rejects.toMatchObject({ code: 'FORBIDDEN' });
    await db.getRepository(UserSettingsEntity).update(localId, { activeAccountId: userId });
    await expect(router.createHook({ userId: localId }, { draft: localDraft })).rejects.toMatchObject({ code: 'FORBIDDEN' });
  });

  it('keeps account-owned Project writes restricted to the matching active account', async () => {
    const accountProjectId = randomUUID();
    await dbHarness.dataSource.getRepository(ProjectEntity).save({ id: accountProjectId, name: 'Account', ownerId: userId });
    const accountDraft = draft({ type: 'project', id: accountProjectId });
    expect(await router.createHook(actor, { draft: accountDraft })).toMatchObject({ ownerId: accountProjectId });
    await expect(router.createHook(otherActor, { draft: accountDraft })).rejects.toMatchObject({ code: 'FORBIDDEN' });
  });

  it('uses active account identity when present and the installation identity only when offline', async () => {
    const settingsId = randomUUID();
    let activeAccountId: string | null = userId;
    const context = new DesktopTrpcContext(
      {
        findFirstIdentity: async () => ({ id: settingsId, activeAccountId }),
        findFirstWithPreferences: async () => ({ id: settingsId, activeAccountId }),
      } as never,
      {} as never,
    );
    expect(await context.create({} as never)).toEqual({ userId });
    activeAccountId = null;
    expect(await context.create({} as never)).toEqual({ userId: settingsId });
  });

  it('cannot spoof an owner through public request input', async () => {
    expect(HookMutationInputSchema.safeParse({ actor: { userId }, draft: draft() }).success).toBe(false);
    await expect(router.createHook(otherActor, { draft: draft() })).rejects.toMatchObject({ code: 'FORBIDDEN' });
  });

  it('requires an authenticated server context', async () => {
    expect(() => router.createHook({ userId: null }, { draft: draft() })).toThrow('AUTHENTICATION_REQUIRED');
  });

  it('returns field-level draft diagnostics', async () => {
    const invalid = draft();
    invalid.actions[0]!.failurePolicy = {
      kind: 'fallback',
      actionId: randomUUID(),
    } as never;
    expect(await router.validateHookDraft(actor, { draft: invalid })).toEqual({
      valid: false,
      diagnostics: [expect.objectContaining({ code: 'HOOK_FALLBACK_NOT_FOUND' })],
    });
  });

  it('reports a missing Project owner before checking executable references', async () => {
    const candidate = draft({ type: 'project', id: randomUUID() });
    expect(await router.validateHookDraft(actor, { draft: candidate })).toMatchObject({
      valid: false,
      diagnostics: [{ path: 'owner', code: 'HOOK_OWNER_FORBIDDEN' }],
    });
    await expect(router.createHook(actor, { draft: candidate })).rejects.toThrow('HOOK_OWNER_FORBIDDEN');
  });

  it('rejects direct agent self-reference before saving and preserves the recursion diagnostic', async () => {
    const candidate = {
      ...draft({ type: 'agent', id: agentId }),
      actions: [
        {
          config: {
            id: randomUUID(),
            kind: 'agent' as const,
            enabled: true,
            order: 0,
            condition: null,
            agent: { type: 'agent' as const, id: agentId },
            inputTemplate: 'x',
            timeoutMs: 1000,
          },
          failurePolicy: { kind: 'continue' as const },
        },
      ],
    };
    expect(await router.validateHookDraft(actor, { draft: candidate })).toMatchObject({
      valid: false,
      diagnostics: [expect.objectContaining({ code: 'HOOK_AGENT_RECURSION' })],
    });
    await expect(router.createHook(actor, { draft: candidate })).rejects.toThrow('HOOK_AGENT_RECURSION');
  });

  it('rejects an unavailable Agent reference', async () => {
    const missing = draft();
    missing.actions = [
      {
        config: {
          id: randomUUID(),
          kind: 'agent',
          enabled: true,
          order: 0,
          condition: null,
          agent: { type: 'agent', id: randomUUID() },
          inputTemplate: 'x',
          timeoutMs: 1000,
        },
        failurePolicy: { kind: 'continue' },
      },
    ] as never;
    expect(await router.validateHookDraft(actor, { draft: missing })).toMatchObject({
      valid: false,
      diagnostics: [{ path: '0.action.agent', code: 'HOOK_REFERENCE_UNAVAILABLE' }],
    });
    await expect(router.createHook(actor, { draft: missing })).rejects.toThrow('HOOK_REFERENCE_UNAVAILABLE');
  });

  it('rejects cross-project Agent actions while allowing same-project and global targets', async () => {
    const db = dbHarness.dataSource;
    const foreignProject = await db.getRepository(ProjectEntity).save({ id: randomUUID(), name: 'Other owned', ownerId: userId });
    const foreign = await db.getRepository(AgentEntity).save({ name: 'Foreign worker', scopeProjectId: foreignProject.id });
    const global = await db.getRepository(AgentEntity).save({ name: 'Global system worker', scopeProjectId: null });
    const candidate = (target: string) => ({
      ...draft(),
      actions: [
        {
          config: {
            id: randomUUID(),
            kind: 'agent' as const,
            enabled: true,
            order: 0,
            condition: null,
            agent: { type: 'agent' as const, id: target },
            inputTemplate: 'x',
            timeoutMs: 1000,
          },
          failurePolicy: { kind: 'continue' as const },
        },
      ],
    });
    expect(await router.validateHookDraft(actor, { draft: candidate(foreign.id) })).toMatchObject({ valid: false });
    await expect(router.createHook(actor, { draft: candidate(foreign.id) })).rejects.toThrow('HOOK_REFERENCE_UNAVAILABLE');
    expect(await router.validateHookDraft(actor, { draft: candidate(agentId) })).toMatchObject({ valid: true });
    expect(await router.validateHookDraft(actor, { draft: candidate(global.id) })).toMatchObject({ valid: true });
    expect(await router.validateHookDraft(actor, { draft: { ...candidate(agentId), owner: { type: 'user', id: userId } } })).toMatchObject({ valid: false });
  });

  it('does not save a Hook whose referenced Agent has a missing Engine with an alternate Engine', async () => {
    const targetId = randomUUID();
    await dbHarness.dataSource.getRepository(AgentEntity).save({
      id: targetId,
      name: 'Incomplete Engine plan',
      scopeProjectId: projectId,
      executionSequence: [
        { type: 'model', id: randomUUID() },
        { type: 'model', id: randomUUID() },
      ],
    });
    const candidate = draft();
    candidate.actions = [
      {
        config: {
          id: randomUUID(),
          kind: 'agent',
          enabled: true,
          order: 0,
          condition: null,
          agent: { type: 'agent', id: targetId },
          inputTemplate: 'do',
          timeoutMs: 1000,
        },
        failurePolicy: { kind: 'continue' },
      },
    ] as never;
    expect(await router.validateHookDraft(actor, { draft: candidate })).toMatchObject({
      valid: false,
      diagnostics: [{ path: '0.action.agent', code: 'HOOK_ENGINE_REFERENCE_UNAVAILABLE' }],
    });
    await expect(router.createHook(actor, { draft: candidate })).rejects.toThrow('HOOK_ENGINE_REFERENCE_UNAVAILABLE');
  });

  it('reports missing Tool and MCP targets without substituting another executable target', async () => {
    for (const kind of ['tool', 'mcp'] as const) {
      const candidate = draft();
      candidate.actions = [
        {
          config:
            kind === 'tool'
              ? { id: randomUUID(), kind, enabled: true, order: 0, condition: null, tool: { type: 'tool', id: randomUUID() }, inputTemplate: '{}' }
              : {
                  id: randomUUID(),
                  kind,
                  enabled: true,
                  order: 0,
                  condition: null,
                  server: { type: 'mcp', id: randomUUID() },
                  toolName: 'search',
                  inputTemplate: '{}',
                },
          failurePolicy: { kind: 'continue' },
        },
      ] as never;
      expect(await router.validateHookDraft(actor, { draft: candidate })).toMatchObject({
        valid: false,
        diagnostics: [{ path: `0.action.${kind}`, code: 'HOOK_REFERENCE_UNAVAILABLE' }],
      });
      await expect(router.createHook(actor, { draft: candidate })).rejects.toThrow('HOOK_REFERENCE_UNAVAILABLE');
    }
  });

  it('validates registered script references, arguments, and scope before save', async () => {
    const db = dbHarness.dataSource;
    const skillId = randomUUID();
    await db.getRepository(SkillEntity).save({ id: skillId, name: 'hook-skill', description: 'test', originProjectId: projectId });
    let registrations = [
      { name: 'cleanup', description: 'test', entrypoint: 'cleanup.sh', arguments: [{ name: 'mode', type: 'string', required: true, description: 'mode' }] },
    ];
    const scriptService = { getSkillScripts: async () => registrations } as unknown as SkillScriptService;
    const agentsWorkspace = createTempWorkspace('lilka-hook-catalog-');
    const restoreEnv = overrideProcessEnv({ LILKA_AGENTS_HOME: agentsWorkspace.root });
    const scriptRelPath = join('skills', 'projects', projectId, 'hook-skill', 'cleanup.sh');
    const scriptPath = agentsWorkspace.path(scriptRelPath);
    const fileSync = {
      syncToFilesystem: async () => {
        agentsWorkspace.writeFile(scriptRelPath, '#!/bin/sh\nprintf done\n', { mode: 0o600 });
      },
    } as unknown as SkillFileSyncService;
    try {
      const localRouter = new HookConfigurationRouter(new HookConfigurationService(db, scriptService, fileSync));
      const scriptAction = {
        config: {
          id: randomUUID(),
          kind: 'script' as const,
          enabled: true,
          order: 0,
          condition: null,
          script: { type: 'script' as const, id: `${skillId}:cleanup` },
          args: ['safe'],
          timeoutMs: 1000,
          outputLimit: 1000,
        },
        failurePolicy: { kind: 'continue' as const },
      };
      const valid = { ...draft(), actions: [scriptAction] };
      expect(await localRouter.validateHookDraft(actor, { draft: valid })).toEqual({ valid: true, diagnostics: [] });
      expect((await localRouter.createHook(actor, { draft: valid })).ownerId).toBe(projectId);
      const missing = {
        ...valid,
        actions: [{ ...scriptAction, config: { ...scriptAction.config, script: { type: 'script' as const, id: `${skillId}:missing` } } }],
      };
      expect(await localRouter.validateHookDraft(actor, { draft: missing })).toMatchObject({ valid: false, diagnostics: [{ code: 'HOOK_SCRIPT_NOT_FOUND' }] });
      const invalidArgs = { ...valid, actions: [{ ...scriptAction, config: { ...scriptAction.config, args: [] } }] };
      expect(await localRouter.validateHookDraft(actor, { draft: invalidArgs })).toMatchObject({
        valid: false,
        diagnostics: [{ code: 'HOOK_SCRIPT_INVALID_ARGUMENTS' }],
      });
      const userDraft = { ...valid, owner: { type: 'user' as const, id: userId } };
      expect(await localRouter.validateHookDraft(actor, { draft: userDraft })).toMatchObject({
        valid: false,
        diagnostics: [{ code: 'HOOK_SCRIPT_SCOPE_FORBIDDEN' }],
      });
      const globalSkillId = randomUUID();
      await db.getRepository(SkillEntity).save({ id: globalSkillId, name: 'global-hook-skill', description: 'test', originProjectId: null });
      const globalAction = { ...scriptAction, config: { ...scriptAction.config, script: { type: 'script' as const, id: `${globalSkillId}:cleanup` } } };
      expect(await localRouter.validateHookDraft(actor, { draft: { ...userDraft, actions: [globalAction] } })).toEqual({ valid: true, diagnostics: [] });
      const agentDraft = { ...valid, owner: { type: 'agent' as const, id: agentId } };
      expect(await localRouter.validateHookDraft(actor, { draft: agentDraft })).toEqual({ valid: true, diagnostics: [] });
      const catalog = new RegisteredSkillScriptCatalog(db, scriptService, fileSync);
      expect((await catalog.resolve(`${skillId}:cleanup`))?.argv).toEqual(['/bin/sh', await realpath(scriptPath)]);
      const invocations: Array<{ argv: string[]; timeoutMs: number; outputLimit: number }> = [];
      const adapters = new OperationalActionAdapters(
        {
          execute: async (input) => {
            invocations.push(input);
            return { stdout: 'done', exitCode: 0 };
          },
        },
        catalog,
        { execute: async () => null },
        { execute: async () => null },
        { assertAllowed: async () => undefined },
      );
      expect(await adapters.script({ scriptId: `${skillId}:cleanup`, args: ['safe'], projectCwd: '/project', timeoutMs: 1000, outputLimit: 1000 })).toEqual({
        stdout: 'done',
        exitCode: 0,
      });
      expect(invocations[0]).toMatchObject({ argv: ['/bin/sh', await realpath(scriptPath), 'safe'], timeoutMs: 1000, outputLimit: 1000 });
      registrations = [];
      expect(await catalog.resolve(`${skillId}:cleanup`)).toBeNull();
      await expect(
        adapters.script({ scriptId: `${skillId}:cleanup`, args: ['safe'], projectCwd: '/project', timeoutMs: 1000, outputLimit: 1000 }),
      ).rejects.toThrow('HOOK_SCRIPT_NOT_FOUND');
      expect(await localRouter.validateHookDraft(actor, { draft: valid })).toMatchObject({ valid: false, diagnostics: [{ code: 'HOOK_SCRIPT_NOT_FOUND' }] });
    } finally {
      restoreEnv();
      agentsWorkspace.cleanup();
    }
  });

  it('updates only with the current revision', async () => {
    const created = await router.createHook(actor, { draft: draft() });
    const updated = await router.updateHook(actor, {
      id: created.id,
      expectedRevision: 1,
      draft: { ...draft(), enabled: false },
    });
    expect(updated).toMatchObject({ enabled: false, revision: 2 });
    await expect(
      router.updateHook(actor, {
        id: created.id,
        expectedRevision: 1,
        draft: draft(),
      }),
    ).rejects.toMatchObject({ code: 'CONFLICT' });
  });

  it('deletes only with the current revision', async () => {
    const created = await router.createHook(actor, { draft: draft() });
    expect(await router.deleteHook(actor, { id: created.id, expectedRevision: 1 })).toEqual({ success: true });
  });

  it('previews a terminal disabled override', async () => {
    await router.createHook(actor, {
      draft: {
        ...draft({ type: 'project', id: projectId }, 'override'),
        enabled: false,
      },
    });
    const plan = await router.previewEffectiveHooks(actor, {
      owners: { user: userId, project: projectId, agent: agentId },
      event: 'tool_calling_after',
      metadata: {},
    });
    expect(plan.resolution).toMatchObject({ mode: 'compose', disabled: true });
  });

  it('previews User defaults without requiring a Project context', async () => {
    const plan = await router.previewEffectiveHooks(actor, {
      owners: { user: userId, project: '00000000-0000-0000-0000-000000000000', agent: '00000000-0000-0000-0000-000000000000' },
      event: 'tool_calling_after',
      metadata: {},
    });
    expect((plan.definitions as Array<{ ownerType: string }>).every((definition) => definition.ownerType === 'user')).toBe(true);
  });

  it('previews composed definitions in scope order', async () => {
    const db = dbHarness.dataSource;
    const composeProject = randomUUID();
    await db.getRepository(ProjectEntity).save({ id: composeProject, name: 'Compose', ownerId: userId });
    const composeAgent = randomUUID();
    await db.getRepository(AgentEntity).save({
      id: composeAgent,
      name: 'Compose agent',
      scopeProjectId: composeProject,
    });
    await router.createHook(actor, {
      draft: draft({ type: 'user', id: userId }),
    });
    await router.createHook(actor, {
      draft: draft({ type: 'project', id: composeProject }),
    });
    const plan = await router.previewEffectiveHooks(actor, {
      owners: { user: userId, project: composeProject, agent: composeAgent },
      event: 'tool_calling_after',
      metadata: {},
    });
    const scopes = plan.definitions.map((item: { ownerType: string }) => item.ownerType);
    expect(scopes.at(-1)).toBe('project');
    expect(scopes.slice(0, -1).every((scope: string) => scope === 'user')).toBe(true);
  });

  it('uses the same mixed ordered plan for preview and execution while retaining the disabled override reason', async () => {
    const db = dbHarness.dataSource;
    const mixedProject = randomUUID();
    const mixedAgent = randomUUID();
    await db.getRepository(ProjectEntity).save({ id: mixedProject, name: 'Mixed', ownerId: userId });
    await db.getRepository(AgentEntity).save({ id: mixedAgent, name: 'Mixed Agent', scopeProjectId: mixedProject });
    const event = 'agent_message_before' as const;
    const user = await router.createHook(actor, { draft: { ...draft({ type: 'user', id: userId }, 'compose'), event } });
    const project = await router.createHook(actor, { draft: { ...draft({ type: 'project', id: mixedProject }, 'compose'), event } });
    const disabled = await router.createHook(actor, { draft: { ...draft({ type: 'agent', id: mixedAgent }, 'override'), event, enabled: false } });
    const preview = await router.previewEffectiveHooks(actor, { owners: { user: userId, project: mixedProject, agent: mixedAgent }, event, metadata: {} });
    expect(preview.resolution).toMatchObject({ mode: 'compose', winnerId: disabled.id, disabled: true });
    expect((preview.definitions as Array<{ id: string }>).map((item) => item.id)).toEqual([user.id, project.id]);
    const executed: string[] = [];
    await new HookRuntimeCoordinator().execute({
      plan: preview as unknown as RuntimePlan,
      state: {},
      executeAction: async (selectedAction) => {
        executed.push(selectedAction.id);
        return {};
      },
    });
    expect(executed).toEqual(
      (preview.definitions as Array<{ actions: Array<{ id: string }> }>).flatMap((item) => item.actions.map((selectedAction) => selectedAction.id)),
    );
  });

  it('reports mixed provenance when enabled override and compose definitions both contribute', async () => {
    const db = dbHarness.dataSource;
    const mixedProject = randomUUID();
    const mixedAgent = randomUUID();
    await db.getRepository(ProjectEntity).save({ id: mixedProject, name: 'Mixed enabled', ownerId: userId });
    await db.getRepository(AgentEntity).save({ id: mixedAgent, name: 'Mixed enabled Agent', scopeProjectId: mixedProject });
    const event = 'session_start' as const;
    const composed = await router.createHook(actor, { draft: { ...draft({ type: 'project', id: mixedProject }, 'compose'), event } });
    const override = await router.createHook(actor, { draft: { ...draft({ type: 'agent', id: mixedAgent }, 'override'), event } });
    const preview = await router.previewEffectiveHooks(actor, { owners: { user: userId, project: mixedProject, agent: mixedAgent }, event, metadata: {} });
    expect(preview.resolution).toEqual({ mode: 'mixed', winnerId: override.id, disabled: false });
    expect(HookPreviewResponseSchema.parse(preview).resolution.mode).toBe('mixed');
    expect((preview.definitions as Array<{ id: string }>).map((item) => item.id)).toEqual([composed.id, override.id]);
  });

  it('paginates and redacts Hook execution payloads', async () => {
    const db = dbHarness.dataSource;
    const trace = await db.getRepository(ExecutionTraceEntity).save({
      projectId,
      principalId: userId,
      kind: 'conversation',
      status: 'completed',
    });
    await db.getRepository(TraceEventEntity).save([
      {
        traceId: trace.id,
        sequence: 1,
        type: 'hook.action',
        payload: { token: 'secret', safe: 'visible' },
        occurredAt: new Date(),
      },
      {
        traceId: trace.id,
        sequence: 2,
        type: 'hook.action',
        payload: { password: 'secret' },
        occurredAt: new Date(),
      },
    ]);
    const first = await router.inspectHookExecutions(actor, {
      projectId,
      cursor: '0',
      limit: 1,
    });
    expect(first).toMatchObject({
      items: [{ payload: { password: '[REDACTED]' } }],
      nextCursor: '1',
    });
    expect(
      (
        await router.inspectHookExecutions(actor, {
          projectId,
          cursor: first.nextCursor,
          limit: 1,
        })
      ).items[0]?.payload,
    ).toEqual({ token: '[REDACTED]', safe: 'visible' });
  });

  it('scopes Work inspection to its trusted conversation/task and enforces project owner', async () => {
    const db = dbHarness.dataSource;
    const conversationId = randomUUID();
    const taskId = randomUUID();
    const ownTrace = await db
      .getRepository(ExecutionTraceEntity)
      .save({ projectId, conversationId, taskId, principalId: userId, kind: 'task', status: 'completed' });
    const otherTrace = await db
      .getRepository(ExecutionTraceEntity)
      .save({ projectId, conversationId: randomUUID(), principalId: userId, kind: 'conversation', status: 'completed' });
    for (const trace of [ownTrace, otherTrace]) {
      await db
        .getRepository(TraceEventEntity)
        .save({ traceId: trace.id, sequence: 1, type: 'hook.action', payload: { safe: trace.id }, occurredAt: new Date() });
    }
    const rows = await router.inspectHookExecutions(actor, { projectId, conversationId, taskId, limit: 50 });
    expect(rows.items.map((row) => row.traceId)).toEqual([ownTrace.id]);
    await expect(router.inspectHookExecutions(otherActor, { projectId, conversationId, limit: 50 })).rejects.toThrow();
  });

  it('reports migration provenance without secret state', async () => {
    const repository = dbHarness.dataSource.getRepository('HookDefinitionEntity');
    const row = (await router.createHook(actor, { draft: draft() })) as { id: string };
    await repository.update(row.id, {
      migrationSource: { kind: 'behavior', id: 'legacy-1' },
    });
    expect(
      await router.hookMigrationDiagnostics(actor, {
        owner: { type: 'project', id: projectId },
      }),
    ).toContainEqual({
      source: 'behavior:legacy-1',
      status: 'enabled',
      diagnostic: null,
    });
  });
});

describe('Hook configuration YAML sync', () => {
  let dbHarness: LilkaDbHarness;
  let workspace: TempWorkspace;
  let agentsHome: TempWorkspace;
  let restoreEnv: () => void;
  let projectId: string;
  let userId: string;
  let service: HookConfigurationService;

  const draft = () => ({
    owner: { type: 'project' as const, id: projectId },
    event: 'tool_calling_after' as const,
    resolution: 'compose' as const,
    enabled: true,
    order: 0,
    condition: null,
    actions: [
      {
        config: {
          id: randomUUID(),
          kind: 'command' as const,
          enabled: true,
          order: 0,
          condition: null,
          argv: ['true'],
          cwd: 'project' as const,
          timeoutMs: 1000,
          outputLimit: 1000,
          inputTemplate: '',
        },
        failurePolicy: { kind: 'continue' as const },
        parallel: false,
      },
    ],
  });

  beforeAll(async () => {
    dbHarness = await createLilkaDbHarness();
    workspace = createTempWorkspace('lilka-hook-yaml-sync-');
    agentsHome = createTempWorkspace('lilka-hook-yaml-home-');
    restoreEnv = overrideProcessEnv({ LILKA_AGENTS_HOME: agentsHome.root });
    projectId = randomUUID();
    userId = randomUUID();
    await dbHarness.dataSource.getRepository(ProjectEntity).save({ id: projectId, name: 'YAML sync', ownerId: userId, localFolderPath: workspace.root });
    service = new HookConfigurationService(dbHarness.dataSource, undefined, undefined, new HookDotAgentsService(dbHarness.dataSource));
  });

  afterAll(async () => {
    restoreEnv();
    await dbHarness.close();
    workspace.cleanup();
    agentsHome.cleanup();
  });

  it('keeps the owner YAML in sync on create, update and delete', async () => {
    const created = await service.create(userId, draft() as never);
    const path = workspace.path('.agents', 'hooks', `${portableHookName({ event: 'tool_calling_after', id: created.id, migrationSource: null })}.yaml`);
    expect(await readFile(path, 'utf8')).toContain('event: tool_calling_after');

    const updated = await service.update(userId, created.id, created.revision, { ...draft(), order: 7 } as never);
    expect(await readFile(path, 'utf8')).toContain('order: 7');
    // The YAML carries the same revision the API returns, so a file-backed read
    // can continue the optimistic-concurrency chain.
    expect((parseHookYaml(await readFile(path, 'utf8')) as { revision?: number }).revision).toBe(updated.revision);

    await service.delete(userId, created.id, updated.revision);
    await expect(readFile(path, 'utf8')).rejects.toThrow();

    // User-owned hooks live in the shared agents home, not in a project.
    const userHook = await service.create(userId, { ...draft(), owner: { type: 'user', id: userId } } as never);
    const userPath = agentsHome.path('hooks', `${portableHookName({ event: 'tool_calling_after', id: userHook.id, migrationSource: null })}.yaml`);
    expect(await readFile(userPath, 'utf8')).toContain('event: tool_calling_after');
    await service.delete(userId, userHook.id, userHook.revision);
    await expect(readFile(userPath, 'utf8')).rejects.toThrow();
  });
});

describe('Hook DotAgents owner writes', () => {
  const hookYaml = (name: string) => `schema: 1
name: ${name}
event: tool_calling_after
scope: project
steps:
  - name: audit
    action:
      kind: command
      argv: ['true']
      cwd: project
      timeout_ms: 1000
      output_limit: 1000
`;

  let dbHarness: LilkaDbHarness;
  let service: HookDotAgentsService;
  let workspace: TempWorkspace;
  let agentsHome: TempWorkspace;
  let restoreEnv: () => void;
  let projectId: string;
  let agentId: string;
  let userId: string;

  beforeAll(async () => {
    dbHarness = await createLilkaDbHarness();
    workspace = createTempWorkspace('lilka-hook-owner-write-');
    agentsHome = createTempWorkspace('lilka-hook-owner-home-');
    restoreEnv = overrideProcessEnv({ LILKA_AGENTS_HOME: agentsHome.root });
    userId = randomUUID();
    projectId = randomUUID();
    agentId = randomUUID();
    await dbHarness.dataSource.getRepository(ProjectEntity).save({ id: projectId, name: 'Write project', ownerId: userId, localFolderPath: workspace.root });
    await dbHarness.dataSource.getRepository(AgentEntity).save({ id: agentId, name: 'Scoped agent', scopeProjectId: projectId });
    service = new HookDotAgentsService(dbHarness.dataSource);
  });

  afterAll(async () => {
    restoreEnv();
    await dbHarness.close();
    workspace.cleanup();
    agentsHome.cleanup();
  });

  it('writes hook YAML to the root of every owner scope', async () => {
    const projectPath = await service.writeOwnerHook({ owner: { type: 'project', id: projectId }, name: 'project-hook.yaml', yaml: hookYaml('project-hook') });
    expect(projectPath).toBe(workspace.path('.agents', 'hooks', 'project-hook.yaml'));
    expect(await readFile(projectPath, 'utf8')).toContain('name: project-hook');

    const agentPath = await service.writeOwnerHook({ owner: { type: 'agent', id: agentId }, name: 'agent-hook.yaml', yaml: hookYaml('agent-hook') });
    expect(agentPath).toBe(workspace.path('.agents', 'hooks', 'agent-hook.yaml'));

    const userPath = await service.writeOwnerHook({ owner: { type: 'user', id: userId }, name: 'user-hook.yaml', yaml: hookYaml('user-hook') });
    expect(userPath).toBe(agentsHome.path('hooks', 'user-hook.yaml'));
    expect(await readFile(userPath, 'utf8')).toContain('name: user-hook');
  });

  it('rejects an invalid hook document and an unsafe file name', async () => {
    await expect(service.writeOwnerHook({ owner: { type: 'project', id: projectId }, name: 'bad.yaml', yaml: 'not: a hook' })).rejects.toThrow();
    await expect(service.writeOwnerHook({ owner: { type: 'project', id: projectId }, name: '../escape.yaml', yaml: hookYaml('escape') })).rejects.toThrow();
  });
});

const AgentScopeSchema = new EntitySchema<{ id: string; scopeProjectId: string | null }>({
  name: 'DeletionScopeAgent',
  tableName: 'agent_entity',
  columns: { id: { type: String, primary: true }, scopeProjectId: { type: String, nullable: true } },
});

describe('Hook persistence', () => {
  let dbHarness: LilkaDbHarness;
  let repository: HookConfigurationRepository;
  const ownerId = randomUUID();
  const definition = () => ({
    ownerType: 'project' as const,
    ownerId,
    event: 'tool_calling_after' as const,
    resolution: 'compose' as const,
    enabled: true,
    order: 0,
    condition: null,
    revision: 1,
    migrationSource: null,
  });
  const action = () => {
    const id = randomUUID();
    return {
      id,
      kind: 'transform' as const,
      enabled: true,
      order: 0,
      condition: null,
      revision: 1,
      config: { id, kind: 'transform' as const, enabled: true, order: 0, condition: null, transform: { type: 'transform' as const, id: 'rtk' }, config: {} },
      failurePolicy: { kind: 'continue' as const },
    };
  };

  beforeAll(async () => {
    dbHarness = await createLilkaDbHarness({
      entities: [HookDefinitionEntity, HookActionEntity, HookReactionDispatchEntity, ExecutionTraceEntity, AgentScopeSchema],
    });
    repository = new HookConfigurationRepository(dbHarness.dataSource);
  });

  beforeEach(async () => {
    await dbHarness.reset();
  });

  afterAll(() => dbHarness.close());

  it('persists a scoped definition with ordered Actions', async () => {
    const saved = await repository.createDefinition(definition(), [action(), { ...action(), order: 1, config: { ...action().config, order: 1 } }]);
    expect((await repository.listForOwner('project', ownerId))[0]).toMatchObject({ id: saved.id, ownerType: 'project', ownerId, revision: 1 });
    expect((await repository.listForOwner('project', ownerId))[0]?.actions.map((item) => item.order)).toEqual([0, 1]);
  });

  it('reloads customized and disabled Hooks and executes only the effective Actions', async () => {
    const configured = action();
    configured.config.config = { note: 'configured by user' };
    const disabledAction = action();
    disabledAction.enabled = false;
    disabledAction.config.enabled = false;
    const enabled = await repository.createDefinition({ ...definition(), resolution: 'compose', order: 7 }, [configured, disabledAction]);
    const disabledOverride = await repository.createDefinition({ ...definition(), resolution: 'override', enabled: false, order: 9 }, [action()]);

    // A new repository instance reads the persisted state, as application reload does.
    const reloaded = await new HookConfigurationRepository(dbHarness.dataSource).listForOwner('project', ownerId);
    expect(reloaded.find((hook) => hook.id === enabled.id)).toMatchObject({ order: 7, resolution: 'compose' });
    expect(reloaded.find((hook) => hook.id === disabledOverride.id)).toMatchObject({ enabled: false, resolution: 'override' });
    expect(reloaded.find((hook) => hook.id === enabled.id)?.actions).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: configured.id, enabled: true, config: expect.objectContaining({ config: { note: 'configured by user' } }) }),
        expect.objectContaining({ id: disabledAction.id, enabled: false }),
      ]),
    );

    const plan = new EffectiveHookPlanResolver().resolve({
      event: 'tool_calling_after',
      owners: { user: randomUUID(), project: ownerId, agent: randomUUID() },
      metadata: {},
      definitions: reloaded,
    });
    expect(plan.resolution).toMatchObject({ winnerId: disabledOverride.id, disabled: true });
    const executed: string[] = [];
    await new HookRuntimeCoordinator().execute({
      plan: plan as RuntimePlan,
      state: {},
      executeAction: async (selected) => {
        executed.push(selected.id);
        return {};
      },
    });
    expect(executed).toEqual([configured.id]);
  });

  it('does not leak definitions across owners', async () => {
    await repository.createDefinition(definition(), [action()]);
    expect(await repository.listForOwner('project', randomUUID())).toEqual([]);
  });

  it('advances the persisted revision on an expected update', async () => {
    const saved = await repository.createDefinition(definition(), []);
    expect(await repository.updateDefinition(saved.id, 1, { enabled: false })).toMatchObject({ enabled: false, revision: 2 });
  });

  it('rejects a stale revision without changing state', async () => {
    const saved = await repository.createDefinition(definition(), []);
    await repository.updateDefinition(saved.id, 1, { order: 2 });
    await expect(repository.updateDefinition(saved.id, 1, { order: 9 })).rejects.toBeInstanceOf(HookRevisionConflictError);
    expect(await dbHarness.dataSource.getRepository(HookDefinitionEntity).findOneByOrFail({ id: saved.id })).toMatchObject({ order: 2, revision: 2 });
  });

  it('cascades Actions when a definition is deleted', async () => {
    const db = dbHarness.dataSource;
    const saved = await repository.createDefinition(definition(), [action()]);
    await db.getRepository(HookDefinitionEntity).delete(saved.id);
    expect(await db.getRepository(HookActionEntity).countBy({ hookDefinitionId: saved.id })).toBe(0);
  });

  it('deletes all configuration owned by a Project', async () => {
    await repository.createDefinition(definition(), [action()]);
    await repository.createDefinition({ ...definition(), order: 1 }, []);
    await repository.deleteOwner('project', ownerId);
    expect(await repository.listForOwner('project', ownerId)).toEqual([]);
    expect(await dbHarness.dataSource.getRepository(HookActionEntity).count()).toBe(0);
  });

  it('removes Project Hook configuration and traces under Project deletion policy', async () => {
    const db = dbHarness.dataSource;
    const otherProjectId = randomUUID();
    const owned = await repository.createDefinition(definition(), [action()]);
    const agentId = randomUUID();
    await db.getRepository(AgentScopeSchema).save({ id: agentId, scopeProjectId: ownerId });
    const agentOwned = await repository.createDefinition({ ...definition(), ownerType: 'agent', ownerId: agentId }, [action()]);
    const unrelated = await repository.createDefinition({ ...definition(), ownerId: otherProjectId }, [action()]);
    const trace = await db.getRepository(ExecutionTraceEntity).save({ projectId: ownerId, kind: 'conversation', status: 'completed' });
    const otherTrace = await db.getRepository(ExecutionTraceEntity).save({ projectId: otherProjectId, kind: 'conversation', status: 'completed' });
    await db.transaction(async (manager) => {
      await cascadeDeleteProjectOwnedResources(manager, ownerId);
      await deleteProjectLocalMetadata(manager, ownerId);
    });
    expect(await repository.listForOwner('project', ownerId)).toEqual([]);
    expect(await db.getRepository(HookActionEntity).countBy({ hookDefinitionId: owned.id })).toBe(0);
    expect(await repository.listForOwner('agent', agentId)).toEqual([]);
    expect(await db.getRepository(HookActionEntity).countBy({ hookDefinitionId: agentOwned.id })).toBe(0);
    expect(await repository.listForOwner('project', otherProjectId)).toHaveLength(1);
    expect(await db.getRepository(HookActionEntity).countBy({ hookDefinitionId: unrelated.id })).toBe(1);
    expect(await db.getRepository(ExecutionTraceEntity).findOneBy({ id: trace.id })).toBeNull();
    expect(await db.getRepository(ExecutionTraceEntity).findOneBy({ id: otherTrace.id })).not.toBeNull();
  });

  it('rolls back a definition when Action persistence fails', async () => {
    const db = dbHarness.dataSource;
    const duplicate = action();
    await expect(repository.createDefinition(definition(), [duplicate, duplicate])).rejects.toThrow();
    expect(await db.getRepository(HookDefinitionEntity).count()).toBe(0);
    expect(await db.getRepository(HookActionEntity).count()).toBe(0);
  });

  it('rejects an invalid Action graph before writing', async () => {
    const db = dbHarness.dataSource;
    const invalid = action();
    invalid.failurePolicy = { kind: 'fallback', actionId: randomUUID() } as never;
    await expect(repository.createDefinition(definition(), [invalid])).rejects.toThrow('HOOK_FALLBACK_NOT_FOUND');
    expect(await db.getRepository(HookDefinitionEntity).count()).toBe(0);
  });

  it('enforces one dispatch identity', async () => {
    const input = { hookExecutionId: randomUUID(), actionId: randomUUID() };
    await repository.enqueueReaction(input);
    await expect(repository.enqueueReaction(input)).rejects.toThrow();
    expect(await dbHarness.dataSource.getRepository(HookReactionDispatchEntity).count()).toBe(1);
  });

  it('allows exactly one worker to claim a pending dispatch', async () => {
    const dispatch = await repository.enqueueReaction({ hookExecutionId: randomUUID(), actionId: randomUUID() });
    const [first, second] = await Promise.all([repository.claimReaction(dispatch.id, 'worker-a'), repository.claimReaction(dispatch.id, 'worker-b')]);
    expect([first, second].filter(Boolean)).toHaveLength(1);
    expect([first, second].find(Boolean)).toMatchObject({ status: 'running', attempt: 1 });
  });

  it('does not claim a terminal dispatch', async () => {
    const dispatch = await repository.enqueueReaction({ hookExecutionId: randomUUID(), actionId: randomUUID() });
    await dbHarness.dataSource.getRepository(HookReactionDispatchEntity).update(dispatch.id, { status: 'completed' });
    expect(await repository.claimReaction(dispatch.id, 'worker')).toBeNull();
  });
});

type AgentRow = { id: string; name: string; type: string };
const HookDeletionAgentSchema = new EntitySchema<AgentRow>({
  name: 'HookDeletionAgent',
  columns: { id: { type: String, primary: true }, name: { type: String }, type: { type: String } },
});

class AgentRepositoryFixture {
  constructor(private readonly repository: Repository<AgentRow>) {}
  findAgentById(id: string) {
    return this.repository.findOneByOrFail({ id });
  }
  async deleteAgent(id: string) {
    const row = await this.repository.findOneByOrFail({ id });
    await this.repository.delete(id);
    return row;
  }
}

describe('Agent owned Hook lifecycle', () => {
  it('deletes Agent Hook configuration and Actions while retaining execution trace history', async () => {
    const dbHarness = await createLilkaDbHarness({
      entities: [HookDeletionAgentSchema, HookDefinitionEntity, HookActionEntity, ExecutionTraceEntity],
    });
    const db = dbHarness.dataSource;
    try {
      const agentId = randomUUID();
      const projectId = randomUUID();
      await db.getRepository(HookDeletionAgentSchema).save({ id: agentId, name: 'Deletable Agent', type: AgentType.INTERNAL });
      const definition = await db.getRepository(HookDefinitionEntity).save({
        ownerType: 'agent',
        ownerId: agentId,
        event: 'session_start',
        resolution: 'compose',
        enabled: true,
        order: 0,
        condition: null,
        revision: 1,
        migrationSource: null,
      });
      await db.getRepository(HookActionEntity).save({
        hookDefinitionId: definition.id,
        kind: 'command',
        enabled: true,
        order: 0,
        condition: null,
        config: { kind: 'command', argv: ['/bin/echo', 'done'] } as never,
        failurePolicy: { kind: 'continue' },
        revision: 1,
      });
      const trace = await db.getRepository(ExecutionTraceEntity).save({ projectId, status: 'completed', kind: 'conversation' });
      const logger = { info: () => undefined, setContext: () => undefined, debug: () => undefined } as never;
      const noReferences = { find: async () => [] } as never;
      const useCase = new DeleteAgentUseCase(
        logger,
        new AgentRepositoryFixture(db.getRepository(HookDeletionAgentSchema)) as never,
        noReferences,
        noReferences,
        undefined,
        new TypeOrmProjectSnapshotUnitOfWorkAdapter(db),
        db.getRepository(HookDefinitionEntity),
      );

      await useCase.execute(agentId as never);
      expect(await db.getRepository(HookDefinitionEntity).countBy({ ownerType: 'agent', ownerId: agentId })).toBe(0);
      expect(await db.getRepository(HookActionEntity).countBy({ hookDefinitionId: definition.id })).toBe(0);
      expect(await db.getRepository(ExecutionTraceEntity).findOneBy({ id: trace.id })).toMatchObject({ id: trace.id, status: 'completed' });
    } finally {
      await dbHarness.close();
    }
  });
});

describe('lilkagent Hook defaults (v0)', () => {
  let dbHarness: LilkaDbHarness;
  let seed: ProjectHookDefaultsService;
  const projectId = randomUUID();
  const agentId = randomUUID();

  beforeEach(async () => {
    dbHarness = await createLilkaDbHarness({
      entities: [ProjectEntity, HookDefinitionEntity, HookActionEntity, HookReactionDispatchEntity],
    });
    seed = new ProjectHookDefaultsService(dbHarness.dataSource);
  });

  afterEach(async () => {
    await dbHarness.close();
  });

  async function insertLilkagent() {
    await dbHarness.dataSource.query(
      `CREATE TABLE IF NOT EXISTS agent_entity (id varchar PRIMARY KEY, name varchar NOT NULL, description varchar NOT NULL DEFAULT '', scopeProjectId varchar)`,
    );
    await dbHarness.dataSource.query('INSERT INTO agent_entity (id, name, description, scopeProjectId) VALUES (?, ?, ?, ?)', [
      agentId,
      LILKAGENT_NAME,
      '',
      projectId,
    ]);
  }

  it('seeds agent-scoped defaults and stays idempotent', async () => {
    const db = dbHarness.dataSource;
    await db.getRepository(ProjectEntity).save({ id: projectId, name: 'Project' });
    await insertLilkagent();
    await seed.ensureForLilkagent(agentId, projectId);
    const rows = await new HookConfigurationRepository(db).listForOwner('agent', agentId);
    expect(rows.length).toBeGreaterThanOrEqual(6);
    expect(rows.every((row) => row.ownerType === 'agent' && row.ownerId === agentId)).toBe(true);
    expect(rows.find((row) => row.migrationSource?.kind === 'lilkagent-memory-extraction-project-v2')).toMatchObject({
      enabled: true,
      event: 'agent_message_after',
    });
    expect(rows.find((row) => row.migrationSource?.kind === 'lilkagent-memory-extraction-user-v2')).toBeTruthy();
    const countBefore = rows.length;
    await seed.ensureForLilkagent(agentId, projectId);
    expect(await new HookConfigurationRepository(db).listForOwner('agent', agentId)).toHaveLength(countBefore);
  });

  it('resolves lilkagent via ensureProjectDefaults', async () => {
    const db = dbHarness.dataSource;
    await db.getRepository(ProjectEntity).save({ id: projectId, name: 'Project' });
    await insertLilkagent();
    await seed.ensureProjectDefaults(projectId);
    expect(await new HookConfigurationRepository(db).listForOwner('agent', agentId)).not.toHaveLength(0);
  });

  it('uses the context compressor agent on compression boundaries', async () => {
    await seed.ensureForLilkagent(agentId, projectId);
    const hooks = await new HookConfigurationRepository(dbHarness.dataSource).listForOwner('agent', agentId);
    for (const event of ['context_compression_before', 'context_limit_reached']) {
      const hook = hooks.find((row) => row.event === event)!;
      expect(hook.actions[0]?.config).toMatchObject({
        kind: 'agent',
        agent: { type: 'agent', id: CONTEXT_COMPRESSOR_AGENT_ID },
      });
      expect(hook.actions[0]?.config).toMatchObject({ engineSource: 'conversation' });
    }
  });
});
