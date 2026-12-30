import { afterEach, beforeEach, describe, expect, it, mock } from 'bun:test';
import { existsSync } from 'node:fs';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { LILKA_STATION_IMPLEMENTER_SKILL_NAME, LILKA_STATION_QUALITY_REVIEWER_SKILL_NAME } from '@/server/lilka/skills/outbound/seed/station-skills.seed';
import { DotAgentsCapabilityService } from '@/server/lilka/tools/application/services/dotagents-capability.service';
import { AGENCY_TOOL_SPECS } from '@/server/lilka/tools/outbound/seed/dotagents-agency-tools.data';
import { SKILL_ADMIN_TOOL_SPECS } from '@/server/lilka/tools/outbound/seed/dotagents-skill-admin-tools.data';
import { STEP_TOOL_SPECS } from '@/server/lilka/tools/outbound/seed/dotagents-step-tools.data';
import { WorkspaceToolsMappers } from '@/server/lilka/tools/outbound/tools/workspace-mappers';
import { PortableAgencyCodec } from '@/server/shared/portable/portable-resource.codecs';

describe('DotAgentsCapabilityService stations & skills_admin fixes', () => {
  it('normalizes returnStationId and reworkStationId aliases to returnStepId', () => {
    const service = Object.create(DotAgentsCapabilityService.prototype) as any;
    expect(service.normalizeStationInput({ lineId: 'l1', returnStationId: 's1', stationKind: 'quality_gate' })).toEqual({
      agencyId: 'l1',
      returnStepId: 's1',
      stepKind: 'quality_gate',
    });
    expect(service.normalizeStationInput({ lineId: 'l1', reworkStationId: 's2' })).toEqual({
      agencyId: 'l1',
      returnStepId: 's2',
    });
  });

  it('validates parallel branch agents before creating a parent container (no orphan parent on invalid agentId)', async () => {
    let parentCreated = false;
    const service = Object.assign(Object.create(DotAgentsCapabilityService.prototype), {
      queryAgency: { execute: async () => ({ id: 'line-1', projectId: 'proj-1' }) },
      queryAgentById: {
        execute: async (id: string) => {
          if (id === 'agent-good') return { id, scopeProjectId: 'proj-1' };
          throw new Error(`Agent ${id} not found`);
        },
      },
      createStep: {
        execute: async () => {
          parentCreated = true;
          return { id: 'parent-1', name: 'ParallelReview' };
        },
      },
      updateStep: { execute: async () => null },
      deleteStep: { execute: async () => ({ affected: 1 }) },
      queryStep: { execute: async () => null },
    }) as any;

    await expect(
      service.createParallelStep({
        agencyId: 'line-1',
        name: 'ParallelReview',
        parallelTasks: [
          { name: 'Correctness', description: 'Check tests', agentId: 'agent-good' },
          { name: 'Contracts', description: 'Check types', agentId: 'agent-missing' },
        ],
      }),
    ).rejects.toThrow(/Agent agent-missing not found/);

    expect(parentCreated).toBe(false);
  });

  it('returns created parallelChildIds from createParallelStep on success', async () => {
    const service = Object.assign(Object.create(DotAgentsCapabilityService.prototype), {
      queryAgency: { execute: async () => ({ id: 'line-1', projectId: 'proj-1' }) },
      queryAgentById: { execute: async (id: string) => ({ id, scopeProjectId: 'proj-1' }) },
      createStep: { execute: async () => ({ id: 'parent-1', name: 'ParallelReview' }) },
      updateStep: { execute: async () => ({ id: 'parent-1' }) },
      queryStep: {
        execute: async () => ({
          id: 'parent-1',
          name: 'ParallelReview',
          parallelChildren: [{ id: 'branch-1' }, { id: 'branch-2' }],
        }),
      },
    }) as any;

    const result = await service.createParallelStep({
      agencyId: 'line-1',
      name: 'ParallelReview',
      parallelTasks: [
        { name: 'Correctness', description: 'Check tests', agentId: 'agent-1' },
        { name: 'Contracts', description: 'Check types', agentId: 'agent-2' },
      ],
    });

    expect(result).toMatchObject({
      success: true,
      id: 'parent-1',
      parallelChildIds: ['branch-1', 'branch-2'],
    });
  });

  it('enforces project scope in skills_admin.attach and propagates non-not-found errors in attach_skill_to_agent tool', async () => {
    const service = Object.assign(Object.create(DotAgentsCapabilityService.prototype), {
      queryAgentById: {
        execute: async (id: string) => ({ id, name: 'ForeignAgent', scopeProjectId: 'other-project' }),
      },
      querySkillById: { execute: async () => [{ id: 'skill-1', name: 'MySkill' }, null] },
      givePermission: { execute: async () => ({ id: 'perm-1' }) },
    }) as any;

    const api = service.build(['skills_admin'], { projectId: 'active-project' });
    await expect(api.skills_admin.attach('agent-1', 'skill-1')).rejects.toThrow(/does not belong to the active project/i);

    const attachSpec = SKILL_ADMIN_TOOL_SPECS.find((spec) => spec.slug === 'attach_skill_to_agent');
    expect(attachSpec).toBeDefined();
    const jsBody = new Bun.Transpiler({ loader: 'ts' }).transformSync(`async function run(input: any, context: any) {\n${attachSpec!.body}\n}`);
    const executeAttach = new Function('input', 'context', `${jsBody}\nreturn run(input, context);`) as (
      input: Record<string, unknown>,
      context: { lilka: { skills_admin: { attach: (agentId: string, skillId: string) => Promise<unknown> } } },
    ) => Promise<unknown>;

    await expect(
      executeAttach(
        { agentId: 'agent-1', skillId: 'skill-1' },
        { lilka: { skills_admin: { attach: async () => Promise.reject(new Error('Agent does not belong to the active project')) } } },
      ),
    ).rejects.toThrow(/does not belong to the active project/i);

    const skillNotFound = await executeAttach(
      { agentId: 'agent-1', skillId: 'skill-missing' },
      { lilka: { skills_admin: { attach: async () => Promise.reject(new Error('ATTACH_SKILL_SKILL_NOT_FOUND')) } } },
    );
    expect(skillNotFound).toMatchObject({ success: false, code: 'ATTACH_SKILL_SKILL_NOT_FOUND' });
  });

  it('exposes returnStationId in station tool schemas and scope/includeAll in list_skills schema', () => {
    const createStation = STEP_TOOL_SPECS.find((spec) => spec.slug === 'create_station');
    const updateStation = STEP_TOOL_SPECS.find((spec) => spec.slug === 'update_station');
    const listSkills = SKILL_ADMIN_TOOL_SPECS.find((spec) => spec.slug === 'list_skills');

    expect((createStation?.parameters.properties as Record<string, unknown>).returnStationId).toBeDefined();
    expect((updateStation?.parameters.properties as Record<string, unknown>).returnStationId).toBeDefined();
    expect((listSkills?.parameters.properties as Record<string, unknown>).scope).toBeDefined();
    expect((listSkills?.parameters.properties as Record<string, unknown>).includeAll).toBeDefined();
  });

  it('returns completedStationId and failedStationId from create_line (agencies.create)', async () => {
    const service = Object.assign(Object.create(DotAgentsCapabilityService.prototype), {
      createAgency: {
        execute: async (input: { name: string }) => ({ id: 'line-1', name: input.name }),
      },
      queryStepsByAgency: {
        execute: async () => [
          { id: 'station-completed', name: 'Completed', stepKind: 'final' },
          { id: 'station-failed', name: 'Failed', stepKind: 'fail' },
        ],
      },
    }) as any;

    const api = service.build(['agencies']);
    const result = await api.agencies.create('proj-1', { name: 'FeatureDeliveryLine', description: 'Delivers features' });

    expect(result).toEqual({
      success: true,
      entity: 'line',
      action: 'created',
      id: 'line-1',
      name: 'FeatureDeliveryLine',
      scope: 'project',
      completedStationId: 'station-completed',
      failedStationId: 'station-failed',
    });
  });

  it('includes subLineId and subLineName alongside subAgencyId and subAgencyName in list_stations', async () => {
    const service = Object.assign(Object.create(DotAgentsCapabilityService.prototype), {
      queryAgency: { execute: async () => ({ id: 'line-1', projectId: 'proj-1' }) },
      queryStepsByAgency: {
        execute: async () => [
          {
            id: 'station-sub',
            name: 'RunQA',
            stepKind: 'normal',
            subAgency: { id: 'sub-line-1', name: 'SecurityQA' },
            allowedNextStepIds: [],
            maxRetries: 1,
          },
        ],
      },
      workspaceMappers: {
        mapStepSummary: (step: any) => ({
          id: step.id,
          name: step.name,
          stationKind: step.stepKind,
          stepKind: step.stepKind,
          subAgencyId: step.subAgency?.id ?? null,
          subAgencyName: step.subAgency?.name ?? null,
        }),
      },
    }) as any;

    const api = service.build(['steps']);
    const stations = (await api.steps.execute('list_stations', { lineId: 'line-1' }, 'proj-1')) as Array<Record<string, unknown>>;

    expect(stations).toHaveLength(1);
    expect(stations[0]).toMatchObject({
      id: 'station-sub',
      subAgencyId: 'sub-line-1',
      subAgencyName: 'SecurityQA',
      subLineId: 'sub-line-1',
      subLineName: 'SecurityQA',
    });
  });
});

function buildInMemoryStep(id: string, data: Record<string, unknown>) {
  const nonNullish = Object.fromEntries(Object.entries(data).filter(([, value]) => value !== undefined && value !== null));
  return {
    description: null,
    agentId: null,
    subAgencyId: null,
    parentId: null,
    stepKind: 'normal',
    allowedNextStepIds: [],
    returnStepId: null,
    maxRetries: 3,
    stationConfig: null,
    ...nonNullish,
    id,
    agencyId: data.agencyId,
    name: data.name,
    parallelChildren: [],
  };
}

function createInMemoryLineHarness() {
  const agencies = new Map<string, any>();
  const steps = new Map<string, any>();
  const agents = new Map<string, any>();
  let agencySeq = 0;
  let stepSeq = 0;
  let agentSeq = 0;

  const listAgencySteps = (agencyId: string) => [...steps.values()].filter((step) => step.agencyId === agencyId);

  const deleteAgencyExecute = mock(async (id: string) => {
    agencies.delete(id);
    for (const [stepId, step] of steps.entries()) {
      if (step.agencyId === id) steps.delete(stepId);
    }
    return { affected: 1 };
  });

  const createAgencyExecute = mock(async (data: any) => {
    agencySeq += 1;
    const id = `00000000-0000-4000-8000-${String(agencySeq).padStart(12, '0')}`;
    const agency = {
      id,
      name: data.name,
      description: data.description,
      projectId: data.projectId ?? null,
      entryStepId: null,
      outputPath: data.outputPath ?? './output',
      outputFormat: data.outputFormat ?? 'md',
    };
    agencies.set(id, agency);
    stepSeq += 1;
    const finalId = `00000000-0000-4000-9000-${String(stepSeq).padStart(12, '0')}`;
    steps.set(finalId, { id: finalId, agencyId: id, name: 'Completed', stepKind: 'final', allowedNextStepIds: [], maxRetries: 1 });
    stepSeq += 1;
    const failId = `00000000-0000-4000-9000-${String(stepSeq).padStart(12, '0')}`;
    steps.set(failId, { id: failId, agencyId: id, name: 'Failed', stepKind: 'fail', allowedNextStepIds: [], maxRetries: 1 });
    return agency;
  });

  const updateAgencyExecute = mock(async (id: string, patch: any) => {
    const existing = agencies.get(id);
    const updated = { ...existing, ...patch };
    agencies.set(id, updated);
    return updated;
  });

  const createStepExecute = mock(async (data: any) => {
    stepSeq += 1;
    const id = `00000000-0000-4000-9000-${String(stepSeq).padStart(12, '0')}`;
    const step = buildInMemoryStep(id, data);
    steps.set(id, step);
    return step;
  });

  const updateStepExecute = mock(async (data: any) => {
    const existing = steps.get(data.id);
    if (!existing) return null;
    const { parallelTasks, ...rest } = data;
    const updated = { ...existing, ...rest };
    if (Array.isArray(parallelTasks)) {
      const children = [];
      for (const task of parallelTasks) {
        stepSeq += 1;
        const childId = `00000000-0000-4000-9000-${String(stepSeq).padStart(12, '0')}`;
        const child = {
          id: childId,
          agencyId: existing.agencyId,
          parentId: existing.id,
          name: task.name,
          description: task.description,
          agentId: task.agentId,
          stepKind: 'normal',
          allowedNextStepIds: [],
          maxRetries: task.maxRetries ?? 3,
        };
        steps.set(childId, child);
        children.push(child);
      }
      updated.parallelChildren = children;
    }
    steps.set(data.id, updated);
    return updated;
  });

  const deleteStepExecute = mock(async (id: string) => {
    steps.delete(id);
    return { affected: 1 };
  });

  const ensureAgent = mock(async (spec: Record<string, unknown>, targetProjectId: string | null, callerAgentId: string | null) => {
    const name = String(spec.name ?? '').trim();
    const existing =
      spec.reuseExisting !== false
        ? [...agents.values()].find(
            (candidate) =>
              (targetProjectId !== null ? candidate.scopeProjectId === targetProjectId : !candidate.scopeProjectId) &&
              candidate.name.toLowerCase() === name.toLowerCase(),
          )
        : undefined;
    if (existing) return { id: existing.id, name: existing.name, action: 'reused' as const };
    agentSeq += 1;
    const id = `00000000-0000-4000-a000-${String(agentSeq).padStart(12, '0')}`;
    const created = { id, name, scopeProjectId: targetProjectId, inheritedFromCallerId: callerAgentId };
    agents.set(id, created);
    return { id, name, action: 'created' as const, grantedToolCount: Array.isArray(spec.toolIds) ? spec.toolIds.length : 0 };
  });

  const service = Object.assign(Object.create(DotAgentsCapabilityService.prototype), {
    workspaceMappers: new WorkspaceToolsMappers(),
    queryAgencies: {
      execute: mock(async (projectId?: string) => {
        const list = [...agencies.values()].map((agency) => ({ ...agency, steps: listAgencySteps(agency.id) }));
        return projectId ? list.filter((agency) => agency.projectId === projectId) : list;
      }),
    },
    queryAgency: {
      execute: mock(async (id: string) => {
        const agency = agencies.get(id);
        return agency ? { ...agency, steps: listAgencySteps(id) } : null;
      }),
    },
    createAgency: { execute: createAgencyExecute },
    updateAgency: { execute: updateAgencyExecute },
    deleteAgency: { execute: deleteAgencyExecute },
    queryStepsByAgency: { execute: mock(async (agencyId: string) => listAgencySteps(agencyId)) },
    queryStep: {
      execute: mock(async (id: string) => {
        const step = steps.get(id);
        return step ? { ...step, agency: agencies.get(step.agencyId) } : null;
      }),
    },
    createStep: { execute: createStepExecute },
    updateStep: { execute: updateStepExecute },
    deleteStep: { execute: deleteStepExecute },
    queryAgents: { execute: mock(async () => [...agents.values()]) },
    queryAgentById: { execute: mock(async (id: string) => agents.get(id) ?? null) },
    agentCapability: { ensureAgent },
  }) as any;

  return {
    service,
    agencies,
    steps,
    agents,
    createAgencyExecute,
    deleteAgencyExecute,
    createStepExecute,
    updateStepExecute,
    ensureAgent,
  };
}

describe('Global ~/.agents/lines/ support & atomic create_line_workflow', () => {
  let agentsHome: string;
  let previousAgentsHome: string | undefined;

  beforeEach(async () => {
    agentsHome = await mkdtemp(join(tmpdir(), 'lilka-global-lines-'));
    previousAgentsHome = process.env.LILKA_AGENTS_HOME;
    process.env.LILKA_AGENTS_HOME = agentsHome;
  });

  afterEach(async () => {
    if (previousAgentsHome === undefined) delete process.env.LILKA_AGENTS_HOME;
    else process.env.LILKA_AGENTS_HOME = previousAgentsHome;
    await rm(agentsHome, { recursive: true, force: true });
  });

  it('supports global Line CRUD at ~/ (projectId=null) with ~/.agents/lines/<slug>/line.md projection and station re-projection', async () => {
    const harness = createInMemoryLineHarness();
    const api = harness.service.build(['agencies', 'steps']);

    const created = await api.agencies.create(null, { name: 'Global Review Line', description: 'Reusable review pipeline' });
    expect(created).toMatchObject({ success: true, entity: 'line', action: 'created', scope: 'global', name: 'Global Review Line' });

    const originalFile = join(agentsHome, 'lines', 'global-review-line', 'line.md');
    expect(existsSync(originalFile)).toBe(true);
    const parsedInitial = PortableAgencyCodec.parse(await readFile(originalFile, 'utf8'));
    expect(parsedInitial.metadata.name).toBe('Global Review Line');
    expect(parsedInitial.metadata.description).toBe('Reusable review pipeline');

    // Add a station to the global Line when projectId === null and verify line.md is re-projected
    const createdStation = await api.steps.execute('create_station', { lineId: created.id, name: 'Audit', description: 'Run audit' }, null);
    expect(createdStation).toMatchObject({ success: true, name: 'Audit' });
    const parsedWithStation = PortableAgencyCodec.parse(await readFile(originalFile, 'utf8'));
    expect(parsedWithStation.config.steps.some((step) => step.name === 'Audit')).toBe(true);

    // Rename the global Line and verify old slug folder is cleaned up and new slug folder is projected
    await api.agencies.update(null, { id: created.id, name: 'Global QA Line', entryStationId: createdStation.id });
    const renamedFile = join(agentsHome, 'lines', 'global-qa-line', 'line.md');
    expect(existsSync(originalFile)).toBe(false);
    expect(existsSync(renamedFile)).toBe(true);
    const parsedRenamed = PortableAgencyCodec.parse(await readFile(renamedFile, 'utf8'));
    expect(parsedRenamed.metadata.name).toBe('Global QA Line');
    expect(parsedRenamed.config.entryStepId).toBe(`step:${createdStation.id}`);

    // Global scope strictly blocks accessing a project-owned Line or its stations when projectId === null
    const projLine = await api.agencies.create('proj-1', { name: 'LocalOnly', description: 'Project only' });
    await expect(api.agencies.get(null, projLine.id)).rejects.toThrow(/cannot be accessed outside that project/i);
    await expect(api.steps.execute('list_stations', { lineId: projLine.id }, null)).rejects.toThrow(/does not belong to the global profile/i);

    // Delete global Line removes ~/.agents/lines/<slug>/line.md
    await api.agencies.delete(null, created.id);
    expect(existsSync(renamedFile)).toBe(false);
  });

  it('lists project + global Lines with scope filter and allows global read while forbidding cross-project access', async () => {
    const harness = createInMemoryLineHarness();
    const api = harness.service.build(['agencies', 'steps']);

    const proj1Line = await api.agencies.create('proj-1', { name: 'Proj1Line', description: 'Project 1' });
    const proj2Line = await api.agencies.create('proj-2', { name: 'Proj2Line', description: 'Project 2' });
    const globalLine = await api.agencies.create('proj-1', { name: 'SharedGlobalLine', description: 'Shared global', scope: 'global' });

    const allInProj1 = await api.agencies.list('proj-1');
    expect(allInProj1.map((item: any) => ({ name: item.name, scope: item.scope }))).toEqual([
      { name: 'Proj1Line', scope: 'project' },
      { name: 'SharedGlobalLine', scope: 'global' },
    ]);

    const projectOnly = await api.agencies.list('proj-1', 'project');
    expect(projectOnly.map((item: any) => item.name)).toEqual(['Proj1Line']);

    const globalOnly = await api.agencies.list('proj-1', 'global');
    expect(globalOnly.map((item: any) => item.name)).toEqual(['SharedGlobalLine']);

    const atHome = await api.agencies.list(null);
    expect(atHome.map((item: any) => ({ name: item.name, scope: item.scope }))).toEqual([{ name: 'SharedGlobalLine', scope: 'global' }]);

    // Project can read global Line and list its stations, but cannot read another project's Line
    const readGlobal = await api.agencies.get('proj-1', globalLine.id);
    expect(readGlobal).toMatchObject({ id: globalLine.id, scope: 'global' });
    const globalStations = await api.steps.execute('list_stations', { lineId: globalLine.id }, 'proj-1');
    expect(Array.isArray(globalStations)).toBe(true);

    await expect(api.agencies.get('proj-1', proj2Line.id)).rejects.toThrow(/does not belong to the active project/i);
    await expect(api.agencies.update('proj-1', { id: proj2Line.id, name: 'Hijack' })).rejects.toThrow(/does not belong to the active project/i);
    await expect(api.agencies.delete('proj-1', proj2Line.id)).rejects.toThrow(/does not belong to the active project/i);
    expect(proj1Line.scope).toBe('project');
  });

  it('create_line_workflow atomically creates agents, normal + quality_gate stations with auto-wiring, supports idempotent reuseExisting, and projects global lines', async () => {
    const harness = createInMemoryLineHarness();
    // Pre-seed one existing project agent to verify reuse + one new agent to verify creation inheriting callerAgentId
    harness.agents.set('00000000-0000-4000-a000-000000000099', {
      id: '00000000-0000-4000-a000-000000000099',
      name: 'Implementer',
      scopeProjectId: 'proj-1',
    });

    const api = harness.service.build(['agencies'], { projectId: 'proj-1', agentId: 'caller-lilkagent' });
    const created = await api.agencies.createWorkflow('proj-1', {
      name: 'FeatureDeliveryLine',
      description: 'Implements and adversarially reviews features',
      agents: [
        { name: 'Implementer', description: 'Implements features', systemPrompt: 'Write clean code' },
        { name: 'AdversarialReviewer', description: 'Reviews strictly', systemPrompt: 'Find bugs', toolIds: ['file_read'] },
      ],
      stations: [
        { name: 'Implement', description: 'Implement the requested change', agentName: 'Implementer' },
        {
          name: 'ReviewGate',
          stationKind: 'quality_gate',
          description: 'Verify tests and contracts',
          agentName: 'AdversarialReviewer',
          returnStation: 'Implement',
        },
      ],
    });

    expect(created).toMatchObject({
      success: true,
      entity: 'line_workflow',
      action: 'created',
      name: 'FeatureDeliveryLine',
      scope: 'project',
    });
    expect(created.lineId).toBe(created.id);
    expect(created.nextStep).toContain('Only if the user requested execution');
    expect(created.nextStep).toContain(`execute_tools({ name: "create_task", args: { lineId: "${created.id}"`);
    expect(created.nextStep).toContain('Configuration alone does not start a task.');
    expect(harness.ensureAgent.mock.calls[0][0].defaultSkills).toEqual([LILKA_STATION_IMPLEMENTER_SKILL_NAME]);
    expect(created.agents).toEqual([
      { id: '00000000-0000-4000-a000-000000000099', name: 'Implementer', action: 'reused' },
      expect.objectContaining({ name: 'AdversarialReviewer', action: 'created', grantedToolCount: 1 }),
    ]);
    // Verify callerAgentId was passed to ensureAgent so new agents inherit caller model
    expect(harness.ensureAgent.mock.calls[1][2]).toBe('caller-lilkagent');

    const [implStation, gateStation] = created.stations;
    expect(created.entryStationId).toBe(implStation.id);
    expect(implStation.allowedNextStepIds).toEqual([gateStation.id]);
    expect(gateStation.stationKind).toBe('quality_gate');
    expect(gateStation.maxRetries).toBe(3);
    expect(gateStation.returnStepId).toBe(implStation.id);
    expect(gateStation.allowedNextStepIds).toEqual([created.completedStationId]);

    // Calling again with reuseExisting (default true) returns the existing Line without recreating it
    const callsBeforeReuse = harness.createAgencyExecute.mock.calls.length;
    const reused = await api.agencies.createWorkflow('proj-1', {
      name: 'FeatureDeliveryLine',
      description: 'Implements and adversarially reviews features',
      stations: [{ name: 'Implement', agentName: 'Implementer' }],
    });
    expect(harness.createAgencyExecute.mock.calls.length).toBe(callsBeforeReuse);
    expect(reused).toMatchObject({
      success: true,
      entity: 'line_workflow',
      action: 'reused',
      id: created.id,
      lineId: created.id,
      entryStationId: implStation.id,
      completedStationId: created.completedStationId,
      failedStationId: created.failedStationId,
      nextStep: created.nextStep,
    });
    expect(reused.stations).toHaveLength(2);

    // Creating a global workflow at ~/ projects ~/.agents/lines/<slug>/line.md
    const globalWorkflow = await api.agencies.createWorkflow(null, {
      name: 'GlobalDeliveryLine',
      description: 'Global reusable workflow',
      agents: [{ name: 'GlobalDev', description: 'Dev', systemPrompt: 'Build' }],
      stations: [
        { name: 'Build', agentName: 'GlobalDev' },
        {
          name: 'ParallelChecks',
          parallelTasks: [
            { name: 'Lint', description: 'Check lint', agentName: 'GlobalDev' },
            { name: 'Tests', description: 'Check tests', agentName: 'GlobalDev' },
          ],
        },
      ],
    });
    expect(globalWorkflow).toMatchObject({ success: true, action: 'created', scope: 'global' });
    expect(globalWorkflow.stations[1].parallelChildIds).toHaveLength(2);
    expect(globalWorkflow.stations[1].allowedNextStepIds).toEqual([globalWorkflow.completedStationId]);

    const globalLineMdPath = join(agentsHome, 'lines', 'globaldeliveryline', 'line.md');
    expect(existsSync(globalLineMdPath)).toBe(true);
    const parsedGlobal = PortableAgencyCodec.parse(await readFile(globalLineMdPath, 'utf8'));
    expect(parsedGlobal.metadata.name).toBe('GlobalDeliveryLine');
    expect(parsedGlobal.config.entryStepId).toBe(`step:${globalWorkflow.entryStationId}`);
  });

  it('create_line_workflow rolls back and deletes the partially created Line on invalid station or agent', async () => {
    const harness = createInMemoryLineHarness();
    const api = harness.service.build(['agencies']);

    // 1. Unknown agentName on station 2 -> deletes created Line cleanly
    await expect(
      api.agencies.createWorkflow('proj-1', {
        name: 'BrokenAgentWorkflow',
        description: 'Should roll back on unknown agent',
        agents: [{ name: 'KnownDev', description: 'Dev', systemPrompt: 'Dev' }],
        stations: [
          { name: 'Step1', agentName: 'KnownDev' },
          { name: 'Step2', agentName: 'MissingAgent' },
        ],
      }),
    ).rejects.toThrow(/references unknown agent "MissingAgent"/);

    expect(harness.deleteAgencyExecute).toHaveBeenCalledTimes(1);
    expect(harness.agencies.size).toBe(0);

    // 2. Invalid returnStation reference during wiring -> deletes created Line cleanly
    await expect(
      api.agencies.createWorkflow('proj-1', {
        name: 'BrokenReturnWorkflow',
        description: 'Should roll back on bad returnStation',
        agents: [{ name: 'KnownDev', description: 'Dev', systemPrompt: 'Dev' }],
        stations: [
          { name: 'Step1', agentName: 'KnownDev' },
          { name: 'Gate', stationKind: 'quality_gate', agentName: 'KnownDev', returnStation: 'NonExistentStation' },
        ],
      }),
    ).rejects.toThrow(/Invalid returnStation reference "NonExistentStation"/);

    expect(harness.deleteAgencyExecute).toHaveBeenCalledTimes(2);
    expect(harness.agencies.size).toBe(0);
  });

  it('resolves Line names (case-insensitive, trimmed, project-first then global) across all Line and station tools', async () => {
    const harness = createInMemoryLineHarness();
    const api = harness.service.build(['agencies', 'steps']);

    const agentId = '00000000-0000-4000-a000-000000000011';
    const agent2Id = '00000000-0000-4000-a000-000000000012';
    harness.agents.set(agentId, { id: agentId, name: 'Dev', scopeProjectId: 'proj-1' });
    harness.agents.set(agent2Id, { id: agent2Id, name: 'Reviewer', scopeProjectId: 'proj-1' });

    const projLine = await api.agencies.create('proj-1', { name: 'FeatureDeliveryLine', description: 'Project delivery pipeline' });
    const projSubLine = await api.agencies.create('proj-1', { name: 'SecurityQA', description: 'Project security sub-line' });
    const otherProjLine = await api.agencies.create('proj-2', { name: 'OtherProjectOnly', description: 'Hidden from proj-1' });
    const shadowedGlobal = await api.agencies.create(null, { name: 'FeatureDeliveryLine', description: 'Global shadowed line' });
    const globalOnly = await api.agencies.create(null, { name: 'GlobalReviewLine', description: 'Shared global review line' });

    // Project scope wins over global when names collide; case-insensitive + trimmed + kebab normalization all work
    const fetchedProj = await api.agencies.get('proj-1', '  featuredeliveryline  ');
    expect(fetchedProj).toMatchObject({ id: projLine.id, name: 'FeatureDeliveryLine', scope: 'project' });
    const fetchedGlobalFromProj = await api.agencies.get('proj-1', 'global-review-line');
    expect(fetchedGlobalFromProj).toMatchObject({ id: globalOnly.id, name: 'GlobalReviewLine', scope: 'global' });
    const fetchedGlobalAtHome = await api.agencies.get(null, 'FeatureDeliveryLine');
    expect(fetchedGlobalAtHome).toMatchObject({ id: shadowedGlobal.id, scope: 'global' });

    // Station tools accept Line name for lineId and subLineId and resolve to UUIDs before Zod validation
    const initialStations = (await api.steps.execute('list_stations', { lineId: 'FeatureDeliveryLine' }, 'proj-1')) as Array<{ id: string }>;
    expect(initialStations.length).toBeGreaterThanOrEqual(2);
    const globalStationsFromProj = (await api.steps.execute('list_stations', { lineId: 'GlobalReviewLine' }, 'proj-1')) as Array<{ id: string }>;
    expect(globalStationsFromProj.length).toBeGreaterThanOrEqual(2);

    const createdStation = (await api.steps.execute(
      'create_station',
      { lineId: 'featuredeliveryline', name: 'Implement', agentId, subLineId: 'securityqa' },
      'proj-1',
    )) as { id: string; navigateTo: { agencyId: string } };
    expect(createdStation.navigateTo.agencyId).toBe(projLine.id);
    expect(harness.steps.get(createdStation.id)).toMatchObject({ agencyId: projLine.id, subAgencyId: projSubLine.id });

    await api.steps.execute('update_station', { id: createdStation.id, subLineId: 'GlobalReviewLine' }, 'proj-1');
    expect(harness.steps.get(createdStation.id).subAgencyId).toBe(globalOnly.id);

    await api.steps.execute('set_station_sub_line', { stationId: createdStation.id, subLineId: 'SecurityQA' }, 'proj-1');
    expect(harness.steps.get(createdStation.id).subAgencyId).toBe(projSubLine.id);

    const parallelParent = (await api.steps.execute(
      'create_parallel_station',
      {
        lineId: 'FeatureDeliveryLine',
        name: 'Checks',
        parallelTasks: [
          { name: 'Unit', description: 'Run unit tests', agentId },
          { name: 'Review', description: 'Review diff', agentId: agent2Id },
        ],
      },
      'proj-1',
    )) as { id: string; parallelChildIds: string[]; navigateTo: { agencyId: string } };
    expect(parallelParent.navigateTo.agencyId).toBe(projLine.id);
    expect(parallelParent.parallelChildIds).toHaveLength(2);

    const extraBranch = (await api.steps.execute(
      'add_parallel_station',
      { lineId: 'FeatureDeliveryLine', parentStationId: parallelParent.id, name: 'SubBranch', subLineId: 'GlobalReviewLine' },
      'proj-1',
    )) as { id: string; navigateTo: { agencyId: string } };
    expect(extraBranch.navigateTo.agencyId).toBe(projLine.id);
    expect(harness.steps.get(extraBranch.id)).toMatchObject({ agencyId: projLine.id, subAgencyId: globalOnly.id });

    // create_line_workflow also resolves subLineId by Line name
    const wfWithSub = await api.agencies.createWorkflow('proj-1', {
      name: 'WrapperLine',
      description: 'Calls SecurityQA sub-line',
      stations: [{ name: 'RunSecurity', subLineId: 'SecurityQA' }],
    });
    expect(wfWithSub.stations[0].subLineId).toBe(projSubLine.id);

    // Mutating a global Line by name from a project is still rejected, while mutating at ~/ succeeds
    await expect(api.agencies.update('proj-1', { id: 'GlobalReviewLine', description: 'Forbidden' })).rejects.toThrow(/does not belong to the active project/i);
    await expect(api.steps.execute('create_station', { lineId: 'GlobalReviewLine', name: 'Nope' }, 'proj-1')).rejects.toThrow(
      /does not belong to the active project/i,
    );

    // update_line and delete_line resolve Line names to real UUIDs
    const updated = await api.agencies.update('proj-1', { id: 'FeatureDeliveryLine', description: 'Updated via name' });
    expect(updated).toEqual({ id: projLine.id, name: 'FeatureDeliveryLine' });
    expect(harness.agencies.get(projLine.id).description).toBe('Updated via name');

    const deleted = await api.agencies.delete('proj-1', 'featuredeliveryline');
    expect(deleted).toEqual({ id: projLine.id, name: 'FeatureDeliveryLine' });
    expect(harness.agencies.has(projLine.id)).toBe(false);

    // Unknown or other-project Line names fail with available Line names and never leak cross-project Lines
    await expect(api.agencies.get('proj-1', 'OtherProjectOnly')).rejects.toThrow(/Available lines:.*GlobalReviewLine/);
    await expect(api.agencies.get('proj-1', 'OtherProjectOnly')).rejects.not.toThrow(new RegExp(`Available lines:.*${otherProjLine.name}`));

    // Global Line mutation by name at ~/ succeeds
    const updatedGlobal = await api.agencies.update(null, { id: 'GlobalReviewLine', description: 'Updated at home' });
    expect(updatedGlobal).toEqual({ id: globalOnly.id, name: 'GlobalReviewLine' });
    const deletedGlobal = await api.agencies.delete(null, 'GlobalReviewLine');
    expect(deletedGlobal).toEqual({ id: globalOnly.id, name: 'GlobalReviewLine' });

    // Agency tool schemas document UUID or line name support and expose optional id + lineId aliases
    for (const slug of ['get_line', 'update_line', 'delete_line']) {
      const spec = AGENCY_TOOL_SPECS.find((item) => item.slug === slug);
      const props = spec?.parameters.properties as Record<string, { description?: string }>;
      const idDesc = String((props?.id?.description ?? '').toLowerCase());
      expect(idDesc).toContain('uuid');
      expect(idDesc).toContain('name');
      expect(props?.lineId).toBeDefined();
      expect(spec?.parameters.required).toBeUndefined();
    }
  });

  it('normalizes quality_gate nextStations by stripping returnStation and fails fast with rollback on invalid forward counts', async () => {
    const harness = createInMemoryLineHarness();
    const api = harness.service.build(['agencies']);
    const agentSpec = [{ name: 'Dev', description: 'Dev', systemPrompt: 'Build and review' }];

    // 1. Explicit nextStations containing both returnStation and "completed" strips returnStation to 1 forward target
    const normalized = await api.agencies.createWorkflow('proj-1', {
      name: 'NormalizedGateLine',
      description: 'Normalizes returnStation out of quality_gate nextStations',
      agents: agentSpec,
      stations: [
        { name: 'Implementer', agentName: 'Dev' },
        {
          name: 'ReviewGate',
          stationKind: 'quality_gate',
          agentName: 'Dev',
          returnStation: 'Implementer',
          nextStations: ['Implementer', 'completed', 'completed'],
        },
      ],
    });
    const [normImpl, normGate] = normalized.stations;
    expect(normGate.returnStepId).toBe(normImpl.id);
    expect(normGate.allowedNextStepIds).toEqual([normalized.completedStationId]);

    // 2. Omitted returnStation defaults to previous station and still strips it from nextStations
    const implicitReturn = await api.agencies.createWorkflow('proj-1', {
      name: 'ImplicitReturnGateLine',
      description: 'Defaults returnStation to previous station before stripping',
      agents: agentSpec,
      stations: [
        { name: 'Implementer', agentName: 'Dev' },
        {
          name: 'ReviewGate',
          stationKind: 'quality_gate',
          agentName: 'Dev',
          nextStations: ['Implementer', 'completed'],
        },
      ],
    });
    expect(implicitReturn.stations[1].returnStepId).toBe(implicitReturn.stations[0].id);
    expect(implicitReturn.stations[1].allowedNextStepIds).toEqual([implicitReturn.completedStationId]);

    // 3. Multiple forward nextStations (2 after stripping returnStation) fail immediately and roll back
    const agencyCountBefore = harness.agencies.size;
    await expect(
      api.agencies.createWorkflow('proj-1', {
        name: 'TooManyForwardTargetsLine',
        description: 'Invalid two forward edges on quality_gate',
        agents: agentSpec,
        stations: [
          { name: 'Implementer', agentName: 'Dev' },
          {
            name: 'ReviewGate',
            stationKind: 'quality_gate',
            agentName: 'Dev',
            returnStation: 'Implementer',
            nextStations: ['Implementer', 'Deploy', 'completed'],
          },
          { name: 'Deploy', agentName: 'Dev' },
        ],
      }),
    ).rejects.toThrow(/Quality gate station "ReviewGate" must have exactly one forward nextStation.*received 2/);
    expect(harness.agencies.size).toBe(agencyCountBefore);

    // 4. Only returnStation in nextStations (0 forward targets after stripping) fails immediately and rolls back
    await expect(
      api.agencies.createWorkflow('proj-1', {
        name: 'ZeroForwardTargetsLine',
        description: 'Invalid zero forward edges on quality_gate',
        agents: agentSpec,
        stations: [
          { name: 'Implementer', agentName: 'Dev' },
          {
            name: 'ReviewGate',
            stationKind: 'quality_gate',
            agentName: 'Dev',
            returnStation: 'Implementer',
            nextStations: ['Implementer'],
          },
        ],
      }),
    ).rejects.toThrow(/Quality gate station "ReviewGate" must have exactly one forward nextStation.*received 0/);
    expect(harness.agencies.size).toBe(agencyCountBefore);

    // 5. Empty nextStations on quality_gate fails immediately and rolls back
    await expect(
      api.agencies.createWorkflow('proj-1', {
        name: 'EmptyNextStationsGateLine',
        description: 'Invalid empty nextStations on quality_gate',
        agents: agentSpec,
        stations: [
          { name: 'Implementer', agentName: 'Dev' },
          {
            name: 'ReviewGate',
            stationKind: 'quality_gate',
            agentName: 'Dev',
            returnStation: 'Implementer',
            nextStations: [],
          },
        ],
      }),
    ).rejects.toThrow(/Quality gate station "ReviewGate" must have exactly one forward nextStation.*received 0/);
    expect(harness.agencies.size).toBe(agencyCountBefore);

    // 6. Terminal station as returnStation or self-targeting nextStations fail immediately and roll back
    await expect(
      api.agencies.createWorkflow('proj-1', {
        name: 'TerminalReturnGateLine',
        description: 'Invalid terminal returnStation',
        agents: agentSpec,
        stations: [
          { name: 'Implementer', agentName: 'Dev' },
          {
            name: 'ReviewGate',
            stationKind: 'quality_gate',
            agentName: 'Dev',
            returnStation: 'completed',
            nextStations: ['completed'],
          },
        ],
      }),
    ).rejects.toThrow(/cannot use a terminal station as returnStation/);
    expect(harness.agencies.size).toBe(agencyCountBefore);

    await expect(
      api.agencies.createWorkflow('proj-1', {
        name: 'SelfNextGateLine',
        description: 'Invalid self-targeting nextStation',
        agents: agentSpec,
        stations: [
          { name: 'Implementer', agentName: 'Dev' },
          {
            name: 'ReviewGate',
            stationKind: 'quality_gate',
            agentName: 'Dev',
            nextStations: ['ReviewGate'],
          },
        ],
      }),
    ).rejects.toThrow(/cannot target itself in nextStations/);
    expect(harness.agencies.size).toBe(agencyCountBefore);
  });

  it('accepts lineId alias in agencies.update and requires id or lineId in get/update/delete', async () => {
    const harness = createInMemoryLineHarness();
    const api = harness.service.build(['agencies']);
    const line = await api.agencies.create('proj-1', { name: 'engineering-delivery', description: 'Original' });

    const updatedViaLineId = await api.agencies.update('proj-1', { lineId: 'engineering-delivery', description: 'Updated via lineId' });
    expect(updatedViaLineId).toEqual({ id: line.id, name: 'engineering-delivery' });
    expect(harness.agencies.get(line.id).description).toBe('Updated via lineId');

    await expect(api.agencies.get('proj-1', '   ')).rejects.toThrow(/Either id or lineId is required/);
    await expect(api.agencies.update('proj-1', { description: 'Missing id' })).rejects.toThrow(/Either id or lineId is required/);
    await expect(api.agencies.delete('proj-1', '')).rejects.toThrow(/Either id or lineId is required/);
  });

  it('create_line_workflow preserves explicit empty lists and false flags on creation, reuse and portable line.md round-trip', async () => {
    const harness = createInMemoryLineHarness();
    const api = harness.service.build(['agencies']);
    const restrictions = {
      toolNames: [],
      skillNames: [],
      mcpNames: [],
      userMemory: false,
      projectMemory: false,
      knowledge: false,
      skillMarkdown: false,
    };
    const input = {
      name: 'RestrictedLine',
      description: 'Keep explicit restrictions distinct from inherited defaults',
      agents: [{ name: 'Archivist', role: 'Curator', description: 'Catalogs records', systemPrompt: 'Catalog' }],
      stations: [
        { name: 'Collect', agentName: 'Archivist', harness: structuredClone(restrictions) },
        { name: 'Catalog', agentName: 'Archivist', stationConfig: { harness: structuredClone(restrictions), preCheck: { mode: 'auto' } } },
      ],
    };
    const created = await api.agencies.createWorkflow(null, input);
    const reused = await api.agencies.createWorkflow(null, input);
    expect(reused.action).toBe('reused');
    expect(harness.ensureAgent.mock.calls[0][0]).not.toHaveProperty('defaultSkills');
    const parsed = PortableAgencyCodec.parse(await readFile(join(agentsHome, 'lines', 'restrictedline', 'line.md'), 'utf8'));
    const configs = [{ harness: restrictions }, { harness: restrictions, preCheck: { mode: 'auto' } }];
    for (const [index, config] of configs.entries()) {
      const station = created.stations[index];
      expect(station.stationConfig).toEqual(config);
      expect(harness.steps.get(station.id).stationConfig).toEqual(config);
      expect(reused.stations[index].stationConfig).toEqual(config);
      expect(parsed.config.steps.find((step) => step.id === `step:${station.id}`)?.stationConfig).toEqual(config);
    }
  });

  it('persists stationConfig (onMaxRetriesExceeded + preCheck), defaults station agents to injectUserMemory=false and generativeUiEnabled=false, and exposes stationConfig schemas', async () => {
    const harness = createInMemoryLineHarness();
    const api = harness.service.build(['agencies', 'steps'], { projectId: 'proj-1', agentId: 'caller-1' });

    const created = await api.agencies.createWorkflow('proj-1', {
      name: 'PreCheckedLine',
      description: 'Runs deterministic prechecks and explicit fail policy',
      agents: [
        { name: 'Builder', description: 'Builds', systemPrompt: 'Build', tools: ['file_read'] },
        {
          name: 'AdvisoryReviewer',
          description: 'Reviews',
          systemPrompt: 'Review',
          injectUserMemory: true,
          generativeUiEnabled: true,
          reasoningEffort: 0.85,
        },
      ],
      stations: [
        {
          name: 'Build',
          agentName: 'Builder',
          preCheck: { command: 'bun run typecheck', timeoutMs: 30_000 },
        },
        {
          name: 'AdvisoryGate',
          stationKind: 'quality_gate',
          agentName: 'AdvisoryReviewer',
          onMaxRetriesExceeded: 'bypass',
          preCheck: { command: 'bun test', timeoutMs: 45_000 },
        },
      ],
    });

    // Agent 1 received station defaults without capping reasoningEffort; Agent 2 preserved explicit overrides
    expect(harness.ensureAgent.mock.calls[0][0]).toMatchObject({
      name: 'Builder',
      injectUserMemory: false,
      generativeUiEnabled: false,
    });
    expect(harness.ensureAgent.mock.calls[0][0]).not.toHaveProperty('defaultSkills');
    expect('reasoningEffort' in harness.ensureAgent.mock.calls[0][0]).toBe(false);
    expect(harness.ensureAgent.mock.calls[1][0]).toMatchObject({
      name: 'AdvisoryReviewer',
      injectUserMemory: true,
      generativeUiEnabled: true,
      reasoningEffort: 0.85,
      defaultSkills: [LILKA_STATION_QUALITY_REVIEWER_SKILL_NAME],
    });

    // Explicit skills: [] or skillIds opts out of automatic defaultSkills attachment
    await api.agencies.createWorkflow('proj-1', {
      name: 'ExplicitSkillsOptOutLine',
      description: 'Verifies skills opt-out suppresses defaultSkills',
      agents: [
        { name: 'OptOutBuilder', description: 'Builds without defaults', systemPrompt: 'Build', skills: [] },
        { name: 'CustomReviewer', description: 'Reviews with explicit skillIds', systemPrompt: 'Review', skillIds: ['custom-skill-1'] },
      ],
      stations: [
        { name: 'Execute', agentName: 'OptOutBuilder' },
        { name: 'Gate', stationKind: 'quality_gate', agentName: 'CustomReviewer', returnStation: 'Execute' },
      ],
    });
    expect(harness.ensureAgent.mock.calls[2][0]).toMatchObject({ name: 'OptOutBuilder', skills: [] });
    expect('defaultSkills' in harness.ensureAgent.mock.calls[2][0]).toBe(false);
    expect('reasoningEffort' in harness.ensureAgent.mock.calls[2][0]).toBe(false);
    expect(harness.ensureAgent.mock.calls[3][0]).toMatchObject({ name: 'CustomReviewer', skillIds: ['custom-skill-1'] });
    expect('defaultSkills' in harness.ensureAgent.mock.calls[3][0]).toBe(false);
    expect('reasoningEffort' in harness.ensureAgent.mock.calls[3][0]).toBe(false);

    const [buildStation, gateStation] = created.stations;
    expect(buildStation.stationConfig).toEqual({ preCheck: { command: 'bun run typecheck', timeoutMs: 30_000 } });
    expect(gateStation.maxRetries).toBe(3);
    expect(gateStation.stationConfig).toEqual({
      onMaxRetriesExceeded: 'bypass',
      preCheck: { command: 'bun test', timeoutMs: 45_000 },
    });

    // create_station and update_station validate stationConfig via CreateStepSchema / UpdateStepSchema
    const directStation = (await api.steps.execute(
      'create_station',
      {
        lineId: created.id,
        name: 'Verify',
        stationKind: 'quality_gate',
        stationConfig: { onMaxRetriesExceeded: 'fail', preCheck: { command: 'echo ok', timeoutMs: 5_000 } },
      },
      'proj-1',
    )) as { id: string };
    expect(harness.steps.get(directStation.id).stationConfig).toEqual({
      onMaxRetriesExceeded: 'fail',
      preCheck: { command: 'echo ok', timeoutMs: 5_000 },
    });

    await api.steps.execute('update_station', { id: directStation.id, stationConfig: { onMaxRetriesExceeded: 'bypass' } }, 'proj-1');
    expect(harness.steps.get(directStation.id).stationConfig).toEqual({ onMaxRetriesExceeded: 'bypass' });

    // Invalid onMaxRetriesExceeded fails cleanly before persisting
    await expect(
      api.agencies.createWorkflow('proj-1', {
        name: 'BadPolicyLine',
        description: 'Invalid policy',
        stations: [{ name: 'Gate', stationKind: 'quality_gate', onMaxRetriesExceeded: 'ignore' }],
      }),
    ).rejects.toThrow(/Invalid onMaxRetriesExceeded/);

    // Schemas expose onMaxRetriesExceeded, preCheck, tools, and stationConfig
    const workflowSpec = AGENCY_TOOL_SPECS.find((spec) => spec.slug === 'create_line_workflow');
    const agentProps = ((workflowSpec?.parameters.properties as any)?.agents?.items?.properties ?? {}) as Record<string, unknown>;
    const stationProps = ((workflowSpec?.parameters.properties as any)?.stations?.items?.properties ?? {}) as Record<string, unknown>;
    expect(agentProps.tools).toBeDefined();
    expect(agentProps.generativeUiEnabled).toBeDefined();
    expect(agentProps.topP).toBeDefined();
    expect(agentProps.reasoningEffort).toBeDefined();
    expect(stationProps.onMaxRetriesExceeded).toBeDefined();
    expect(stationProps.preCheck).toBeDefined();
    expect(stationProps.harness).toMatchObject({ properties: { toolNames: { type: 'array' }, userMemory: { type: 'boolean' } } });
    expect(stationProps.stationConfig).toMatchObject({ properties: { harness: stationProps.harness } });

    const createStationSpec = STEP_TOOL_SPECS.find((spec) => spec.slug === 'create_station');
    const updateStationSpec = STEP_TOOL_SPECS.find((spec) => spec.slug === 'update_station');
    expect((createStationSpec?.parameters.properties as Record<string, unknown>).stationConfig).toBeDefined();
    expect((updateStationSpec?.parameters.properties as Record<string, unknown>).stationConfig).toBeDefined();
  });
});
