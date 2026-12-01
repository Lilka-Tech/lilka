import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import { randomUUID } from 'node:crypto';
import { chmod, mkdir, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DataSource } from 'typeorm';
import { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import { HookRuntimeCoordinator, type RuntimePlan } from '@/server/lilka/hooks/application/runtime';
import { HookMutationInputSchema, HookPreviewResponseSchema } from '@/server/lilka/hooks/inbound/dtos/hook-configuration.dto';
import { HookConfigurationService } from '@/server/lilka/hooks/inbound/hook-configuration.service';
import { HookConfigurationRouter } from '@/server/lilka/hooks/inbound/routers/hook-configuration.router';
import { OperationalActionAdapters } from '@/server/lilka/hooks/outbound/actions';
import { RegisteredSkillScriptCatalog } from '@/server/lilka/hooks/outbound/actions/registered-skill-script.catalog';
import { ExecutionTraceEntity } from '@/server/lilka/messages/journal/domain/entities/execution-trace.entity';
import { TraceEventEntity } from '@/server/lilka/messages/journal/domain/entities/trace-event.entity';
import { ProjectEntity } from '@/server/lilka/projects/domain/entities/project.entity';
import type { ProjectRepository } from '@/server/lilka/projects/domain/repositories/project.repository';
import { CreateProjectUseCase } from '@/server/lilka/projects/domain/use-cases/create-project.use-case';
import { MutationCreateProjectInput } from '@/server/lilka/projects/inbound/dtos/project.dto';
import { ProjectRouter } from '@/server/lilka/projects/inbound/routers/project.router';
import { SkillEntity } from '@/server/lilka/skills/domain/entities/skill.entity';
import type { SkillFileSyncService } from '@/server/lilka/skills/domain/services/skill-file-sync.service';
import type { SkillScriptService } from '@/server/lilka/skills/domain/services/skill-script.service';
import { UserSettingsEntity } from '@/server/lilka/user-settings/domain/entities/user-settings.entity';
import type { UserSettingsRepository } from '@/server/lilka/user-settings/domain/repositories/user-settings.repository';
import { DesktopTrpcContext } from '@/server/lilka/user-settings/inbound/middlewares/desktop-trpc.context';
import { LILKA_SQLITE_ENTITIES } from '../../../../shared/lilka-sqlite-test-db';
import { createPinoLoggerMock } from '../../../../utils/logger.mock';

describe('Hook configuration API', () => {
  let db: DataSource;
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
    db = await new DataSource({
      type: 'sqlite',
      database: ':memory:',
      synchronize: true,
      entities: [LILKA_SQLITE_ENTITIES],
    }).initialize();
    await db.getRepository(ProjectEntity).save({ id: projectId, name: 'Owned', ownerId: userId });
    await db.getRepository(AgentEntity).save({ id: agentId, name: 'Scoped', scopeProjectId: projectId });
    router = new HookConfigurationRouter(new HookConfigurationService(db));
  });
  afterAll(() => db.destroy());

  it('creates and lists a Project Hook only for its owner', async () => {
    const created = await router.createHook(actor, { draft: draft() });
    expect(
      await router.listHooks(actor, {
        owner: { type: 'project', id: projectId },
      }),
    ).toEqual([expect.objectContaining({ id: created.id, ownerType: 'project' })]);
  });
  it('assigns a newly created desktop Project to the trusted actor before authorizing Hooks', async () => {
    const projects = db.getRepository(ProjectEntity);
    const create = new CreateProjectUseCase(
      createPinoLoggerMock() as never,
      {
        findAll: () => projects.find(),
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
    await db.getRepository(ProjectEntity).save({ id: accountProjectId, name: 'Account', ownerId: userId });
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
    await db.getRepository(AgentEntity).save({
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
    const skillId = randomUUID();
    await db.getRepository(SkillEntity).save({ id: skillId, name: 'hook-skill', description: 'test', originProjectId: projectId });
    let registrations = [
      { name: 'cleanup', description: 'test', entrypoint: 'cleanup.sh', arguments: [{ name: 'mode', type: 'string', required: true, description: 'mode' }] },
    ];
    const scriptService = { getSkillScripts: async () => registrations } as unknown as SkillScriptService;
    const dataRoot = await mkdtemp(join(tmpdir(), 'lilka-hook-catalog-'));
    const priorDataRoot = process.env.LILKA_DATA_DIR;
    process.env.LILKA_DATA_DIR = dataRoot;
    const scriptPath = join(dataRoot, 'skills', 'projects', projectId, 'hook-skill', 'cleanup.sh');
    const fileSync = {
      syncToFilesystem: async () => {
        await mkdir(join(dataRoot, 'skills', 'projects', projectId, 'hook-skill'), { recursive: true });
        await writeFile(scriptPath, '#!/bin/sh\nprintf done\n');
        await chmod(scriptPath, 0o600);
      },
    } as unknown as SkillFileSyncService;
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
    if (priorDataRoot === undefined) delete process.env.LILKA_DATA_DIR;
    else process.env.LILKA_DATA_DIR = priorDataRoot;
    await rm(dataRoot, { recursive: true, force: true });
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
    const scopes = plan.definitions.map((item: any) => item.ownerType);
    expect(scopes.at(-1)).toBe('project');
    expect(scopes.slice(0, -1).every((scope: string) => scope === 'user')).toBe(true);
  });
  it('uses the same mixed ordered plan for preview and execution while retaining the disabled override reason', async () => {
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
      executeAction: async (action) => {
        executed.push(action.id);
        return {};
      },
    });
    expect(executed).toEqual((preview.definitions as Array<{ actions: Array<{ id: string }> }>).flatMap((item) => item.actions.map((action) => action.id)));
  });
  it('reports mixed provenance when enabled override and compose definitions both contribute', async () => {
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
    const conversationId = randomUUID();
    const taskId = randomUUID();
    const ownTrace = await db
      .getRepository(ExecutionTraceEntity)
      .save({ projectId, conversationId, taskId, principalId: userId, kind: 'task', status: 'completed' });
    const otherTrace = await db
      .getRepository(ExecutionTraceEntity)
      .save({ projectId, conversationId: randomUUID(), principalId: userId, kind: 'conversation', status: 'completed' });
    for (const trace of [ownTrace, otherTrace])
      await db
        .getRepository(TraceEventEntity)
        .save({ traceId: trace.id, sequence: 1, type: 'hook.action', payload: { safe: trace.id }, occurredAt: new Date() });
    const rows = await router.inspectHookExecutions(actor, { projectId, conversationId, taskId, limit: 50 });
    expect(rows.items.map((row) => row.traceId)).toEqual([ownTrace.id]);
    await expect(router.inspectHookExecutions(otherActor, { projectId, conversationId, limit: 50 })).rejects.toThrow();
  });
  it('reports migration provenance without secret state', async () => {
    const repository = db.getRepository('HookDefinitionEntity');
    const row = (await router.createHook(actor, { draft: draft() })) as any;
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
