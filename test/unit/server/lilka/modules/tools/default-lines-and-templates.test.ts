import { afterEach, beforeEach, describe, expect, it, mock } from 'bun:test';
import { existsSync } from 'node:fs';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  LILKA_STATION_IMPLEMENTER_SKILL_NAME,
  LILKA_STATION_PLANNER_SKILL_NAME,
  LILKA_STATION_QUALITY_REVIEWER_SKILL_NAME,
  LILKA_STATION_VALIDATOR_SKILL_NAME,
} from '@/server/lilka/skills/outbound/seed/station-skills.seed';
import { DotAgentsCapabilityService } from '@/server/lilka/tools/application/services/dotagents-capability.service';
import {
  applyStationAgentDefaults,
  buildDefaultDeliveryLineInput,
  createLineWorkflow,
  DEFAULT_DELIVERY_LINE_NAME,
  type LineWorkflowDeps,
  projectGlobalLineToDisk,
} from '@/server/lilka/tools/application/services/dotagents-line-workflow.helper';
import { DefaultLinesSeed } from '@/server/lilka/tools/outbound/bootstrap/default-lines.seed';
import { AGENCY_TOOL_SPECS } from '@/server/lilka/tools/outbound/seed/dotagents-agency-tools.data';
import { WorkspaceToolsMappers } from '@/server/lilka/tools/outbound/tools/workspace-mappers';
import { PortableAgencyCodec } from '@/server/shared/portable/portable-resource.codecs';

const FORBIDDEN_REVIEWER_WRITE_TOOLS = ['file_write', 'file_replace_text', 'file_edit_range', 'ast_edit', 'file_delete'] as const;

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

function createInMemoryWorkflowHarness() {
  const agencies = new Map<string, any>();
  const steps = new Map<string, any>();
  const agents = new Map<string, any>();
  let agencySeq = 0;
  let stepSeq = 0;
  let agentSeq = 0;

  const listAgencySteps = (agencyId: string) => [...steps.values()].filter((step) => step.agencyId === agencyId);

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
    const created = { id, name, scopeProjectId: targetProjectId, callerAgentId, spec };
    agents.set(id, created);
    return {
      id,
      name,
      action: 'created' as const,
      grantedToolCount: Array.isArray(spec.toolIds) ? spec.toolIds.length : 0,
    };
  });

  const deps: LineWorkflowDeps = {
    queryAgencies: {
      execute: mock(async (projectId?: string) => {
        const list = [...agencies.values()].map((agency) => ({ ...agency, steps: listAgencySteps(agency.id) }));
        return projectId ? list.filter((agency) => agency.projectId === projectId) : list;
      }),
    },
    createAgency: {
      execute: mock(async (data: Record<string, unknown>) => {
        agencySeq += 1;
        const id = `00000000-0000-4000-8000-${String(agencySeq).padStart(12, '0')}`;
        const agency = {
          id,
          name: String(data.name),
          description: String(data.description ?? ''),
          projectId: (data.projectId as string | null | undefined) ?? null,
          entryStepId: null,
          outputPath: (data.outputPath as string | undefined) ?? './output',
          outputFormat: (data.outputFormat as string | undefined) ?? 'md',
        };
        agencies.set(id, agency);
        stepSeq += 1;
        const finalId = `00000000-0000-4000-9000-${String(stepSeq).padStart(12, '0')}`;
        steps.set(finalId, { id: finalId, agencyId: id, name: 'Completed', stepKind: 'final', allowedNextStepIds: [], maxRetries: 1 });
        stepSeq += 1;
        const failId = `00000000-0000-4000-9000-${String(stepSeq).padStart(12, '0')}`;
        steps.set(failId, { id: failId, agencyId: id, name: 'Failed', stepKind: 'fail', allowedNextStepIds: [], maxRetries: 1 });
        return agency as any;
      }),
    },
    updateAgency: {
      execute: mock(async (id: string, patch: Record<string, unknown>) => {
        const updated = { ...agencies.get(id), ...patch };
        agencies.set(id, updated);
        return updated;
      }),
    },
    deleteAgency: {
      execute: mock(async (id: string) => {
        agencies.delete(id);
        for (const [stepId, step] of steps.entries()) {
          if (step.agencyId === id) steps.delete(stepId);
        }
        return { affected: 1 };
      }),
    },
    queryStepsByAgency: {
      execute: mock(async (agencyId: string) => listAgencySteps(agencyId)),
    },
    queryStep: {
      execute: mock(async (id: string) => steps.get(id) ?? null),
    },
    createStep: {
      execute: mock(async (data: Record<string, unknown>) => {
        stepSeq += 1;
        const id = `00000000-0000-4000-9000-${String(stepSeq).padStart(12, '0')}`;
        const step = buildInMemoryStep(id, data);
        steps.set(id, step);
        return step as any;
      }),
    },
    updateStep: {
      execute: mock(async (data: Record<string, unknown>) => {
        const existing = steps.get(String(data.id));
        if (!existing) return null;
        const updated = { ...existing, ...data };
        steps.set(String(data.id), updated);
        return updated;
      }),
    },
    queryAgents: { execute: mock(async () => [...agents.values()]) },
    queryAgentById: { execute: mock(async (id: string) => agents.get(id) ?? null) },
    ensureAgent,
    syncGlobalLine: mock(async (agency: any, explicitSteps?: any[]) => {
      await projectGlobalLineToDisk(agency, explicitSteps ?? listAgencySteps(agency.id));
    }),
  };

  const capabilityService = Object.assign(Object.create(DotAgentsCapabilityService.prototype), {
    workspaceMappers: new WorkspaceToolsMappers(),
    queryAgencies: deps.queryAgencies,
    queryAgency: {
      execute: mock(async (id: string) => {
        const agency = agencies.get(id);
        return agency ? { ...agency, steps: listAgencySteps(id) } : null;
      }),
    },
    createAgency: deps.createAgency,
    updateAgency: deps.updateAgency,
    deleteAgency: deps.deleteAgency,
    queryStepsByAgency: deps.queryStepsByAgency,
    queryStep: deps.queryStep,
    createStep: deps.createStep,
    updateStep: deps.updateStep,
    queryAgents: deps.queryAgents,
    queryAgentById: deps.queryAgentById,
    agentCapability: { ensureAgent },
  }) as DotAgentsCapabilityService;

  return { deps, capabilityService, agencies, steps, agents, ensureAgent };
}

describe('4-Station Domain-Agnostic Default Line, Templates & Uniform Effort', () => {
  let agentsHome: string;
  let previousAgentsHome: string | undefined;

  beforeEach(async () => {
    agentsHome = await mkdtemp(join(tmpdir(), 'lilka-default-lines-'));
    previousAgentsHome = process.env.LILKA_AGENTS_HOME;
    process.env.LILKA_AGENTS_HOME = agentsHome;
  });

  afterEach(async () => {
    if (previousAgentsHome === undefined) delete process.env.LILKA_AGENTS_HOME;
    else process.env.LILKA_AGENTS_HOME = previousAgentsHome;
    await rm(agentsHome, { recursive: true, force: true });
  });

  it('applyStationAgentDefaults never injects a default reasoningEffort cap, honors explicit overrides, and selects role-appropriate station skills across all 4 roles', () => {
    const normalDefault = applyStationAgentDefaults({ name: 'Executor', description: 'Executes', systemPrompt: 'Execute' }, new Set());
    expect('reasoningEffort' in normalDefault).toBe(false);
    expect(normalDefault).toMatchObject({
      injectUserMemory: false,
      generativeUiEnabled: false,
      defaultSkills: [LILKA_STATION_IMPLEMENTER_SKILL_NAME],
    });

    const gateDefault = applyStationAgentDefaults({ name: 'QualityReviewer', description: 'Reviews', systemPrompt: 'Review' }, new Set(['qualityreviewer']));
    expect('reasoningEffort' in gateDefault).toBe(false);
    expect(gateDefault).toMatchObject({
      injectUserMemory: false,
      generativeUiEnabled: false,
      defaultSkills: [LILKA_STATION_QUALITY_REVIEWER_SKILL_NAME],
    });

    const plannerByName = applyStationAgentDefaults({ name: 'Planner', description: 'Plans work', systemPrompt: 'Plan' }, new Set());
    expect('reasoningEffort' in plannerByName).toBe(false);
    expect(plannerByName.defaultSkills).toEqual([LILKA_STATION_PLANNER_SKILL_NAME]);

    const analystByName = applyStationAgentDefaults({ name: 'SpecAnalyst', description: 'Reads spec', systemPrompt: 'Analyze' }, new Set());
    expect(analystByName.defaultSkills).toEqual([LILKA_STATION_PLANNER_SKILL_NAME]);

    const plannerByStation = applyStationAgentDefaults(
      { name: 'CustomReader', description: 'Reads requirements', systemPrompt: 'Analyze' },
      new Set(),
      new Set(['customreader']),
    );
    expect(plannerByStation.defaultSkills).toEqual([LILKA_STATION_PLANNER_SKILL_NAME]);

    const validatorByName = applyStationAgentDefaults({ name: 'Validator', description: 'Validates', systemPrompt: 'Validate' }, new Set());
    expect('reasoningEffort' in validatorByName).toBe(false);
    expect(validatorByName.defaultSkills).toEqual([LILKA_STATION_VALIDATOR_SKILL_NAME]);

    const qaByName = applyStationAgentDefaults({ name: 'QA Runner', description: 'Tests', systemPrompt: 'Test' }, new Set());
    expect(qaByName.defaultSkills).toEqual([LILKA_STATION_VALIDATOR_SKILL_NAME]);

    const validatorByStation = applyStationAgentDefaults(
      { name: 'CustomRunner', description: 'Checks outputs', systemPrompt: 'Check' },
      new Set(),
      new Set(),
      new Set(['customrunner']),
    );
    expect(validatorByStation.defaultSkills).toEqual([LILKA_STATION_VALIDATOR_SKILL_NAME]);

    // Quality-gate-only takes priority over planner/validator naming
    const plannerGate = applyStationAgentDefaults(
      { name: 'PlanGateVerifier', description: 'Gate', systemPrompt: 'Review' },
      new Set(['plangateverifier']),
      new Set(['plangateverifier']),
      new Set(['plangateverifier']),
    );
    expect(plannerGate.defaultSkills).toEqual([LILKA_STATION_QUALITY_REVIEWER_SKILL_NAME]);

    // Explicit reasoningEffort (number or null) passes through untouched
    const explicitNumeric = applyStationAgentDefaults({ name: 'DeepExecutor', description: 'Builds', systemPrompt: 'Build', reasoningEffort: 0.9 }, new Set());
    expect(explicitNumeric.reasoningEffort).toBe(0.9);

    const explicitNull = applyStationAgentDefaults(
      { name: 'UnboundedReviewer', description: 'Reviews', systemPrompt: 'Review', reasoningEffort: null },
      new Set(['unboundedreviewer']),
    );
    expect(explicitNull.reasoningEffort).toBeNull();
  });

  it('createLineWorkflow with template "plan-execute-validate-review" wires Planner -> Executor -> Validator -> QualityReviewer with all 4 distinct skills, least-privilege tools, auto preCheck, and maxRetries 3', async () => {
    const harness = createInMemoryWorkflowHarness();
    const created = (await createLineWorkflow(
      harness.deps,
      'proj-1',
      {
        name: 'CanonicalDelivery',
        description: 'End-to-end plan, execute, validate, and review workflow',
        template: 'plan-execute-validate-review',
      },
      'caller-lilkagent',
    )) as any;

    expect(created).toMatchObject({
      success: true,
      action: 'created',
      name: 'CanonicalDelivery',
      scope: 'project',
    });
    expect(created.stations.map((station: any) => station.name)).toEqual(['Planner', 'Executor', 'Validator', 'QualityReviewer']);

    const [plannerStation, executorStation, validatorStation, reviewerStation] = created.stations;
    expect(created.entryStationId).toBe(plannerStation.id);
    expect(plannerStation.stationKind).toBe('normal');
    expect(plannerStation.allowedNextStepIds).toEqual([executorStation.id, created.failedStationId]);
    expect(executorStation.stationKind).toBe('normal');
    expect(executorStation.allowedNextStepIds).toEqual([validatorStation.id, created.failedStationId]);
    expect(validatorStation.stationKind).toBe('normal');
    expect(validatorStation.allowedNextStepIds).toEqual([reviewerStation.id, executorStation.id, created.failedStationId]);

    expect(reviewerStation.stationKind).toBe('normal');
    expect(reviewerStation.returnStepId).toBeNull();
    expect(reviewerStation.allowedNextStepIds).toEqual([executorStation.id, created.completedStationId, created.failedStationId]);
    expect(reviewerStation.maxRetries).toBe(3);
    expect(reviewerStation.stationConfig).toEqual({
      preCheck: { mode: 'auto' },
    });

    const ensuredSpecs = harness.ensureAgent.mock.calls.map((call) => call[0]);
    expect(ensuredSpecs.map((spec) => spec.name)).toEqual(['Planner', 'Executor', 'Validator', 'QualityReviewer']);

    const [plannerAgent, executorAgent, validatorAgent, reviewerAgent] = ensuredSpecs;
    // None of the template agents should have a default reasoningEffort cap
    for (const agentSpec of ensuredSpecs) {
      expect('reasoningEffort' in agentSpec).toBe(false);
    }

    // All 4 distinct station skills attached
    expect(plannerAgent.defaultSkills).toEqual([LILKA_STATION_PLANNER_SKILL_NAME]);
    expect(executorAgent.defaultSkills).toEqual([LILKA_STATION_IMPLEMENTER_SKILL_NAME]);
    expect(validatorAgent.defaultSkills).toEqual([LILKA_STATION_VALIDATOR_SKILL_NAME]);
    expect(reviewerAgent.defaultSkills).toEqual([LILKA_STATION_QUALITY_REVIEWER_SKILL_NAME]);

    // Planner is strictly read-only (9 curated tools, no write tools, no run_shell)
    const plannerTools = plannerAgent.toolIds as string[];
    expect(plannerTools).toEqual([
      'file_list',
      'file_read',
      'file_read_range',
      'file_find',
      'file_stat',
      'grep_search',
      'project_structure',
      'git_status',
      'git_diff',
    ]);
    for (const forbidden of [...FORBIDDEN_REVIEWER_WRITE_TOOLS, 'run_shell']) {
      expect(plannerTools).not.toContain(forbidden);
    }

    // Executor has full execution toolset (15 curated tools)
    expect(executorAgent.toolIds).toEqual([
      'file_list',
      'file_read',
      'file_read_range',
      'file_find',
      'file_stat',
      'file_diff',
      'grep_search',
      'file_write',
      'file_replace_text',
      'file_edit_range',
      'file_delete',
      'ast_edit',
      'git_status',
      'git_diff',
      'run_shell',
    ]);

    // Validator has testing & validation toolset (14 curated tools)
    expect(validatorAgent.toolIds).toEqual([
      'file_list',
      'file_read',
      'file_read_range',
      'file_find',
      'file_stat',
      'file_diff',
      'grep_search',
      'file_write',
      'file_replace_text',
      'file_edit_range',
      'file_delete',
      'git_status',
      'git_diff',
      'run_shell',
    ]);

    // QualityReviewer has 10 strictly read-only tools (run_shell ok, ZERO file-write tools)
    const reviewerTools = reviewerAgent.toolIds as string[];
    expect(reviewerTools).toEqual([
      'file_list',
      'file_read',
      'file_read_range',
      'file_find',
      'file_stat',
      'file_diff',
      'grep_search',
      'git_status',
      'git_diff',
      'run_shell',
    ]);
    for (const forbidden of FORBIDDEN_REVIEWER_WRITE_TOOLS) {
      expect(reviewerTools).not.toContain(forbidden);
    }
    expect(created.nextStep).toContain('execute_tools({ name: "create_task"');
    expect(created.nextStep).not.toContain('run_line');
  });

  it('createLineWorkflow with template "execute-and-review" produces 2 stations and supports agent overrides, validation, and role-based auto-skills', async () => {
    const harness = createInMemoryWorkflowHarness();
    const created = (await createLineWorkflow(harness.deps, 'proj-1', {
      name: 'FastReviewLine',
      description: '2-station execute and review workflow',
      template: 'execute-and-review',
      agents: [{ name: 'Executor', reasoningEffort: 0.75 }],
    })) as any;

    expect(created.stations.map((station: any) => station.name)).toEqual(['Executor', 'QualityReviewer']);
    const [executorStation, reviewerStation] = created.stations;
    expect(created.entryStationId).toBe(executorStation.id);
    expect(executorStation.allowedNextStepIds).toEqual([reviewerStation.id, created.failedStationId]);
    expect(reviewerStation.stationKind).toBe('normal');
    expect(reviewerStation.returnStepId).toBeNull();
    expect(reviewerStation.allowedNextStepIds).toEqual([executorStation.id, created.completedStationId, created.failedStationId]);
    expect(reviewerStation.maxRetries).toBe(3);
    expect(reviewerStation.stationConfig).toEqual({
      preCheck: { mode: 'auto' },
    });

    // Caller override merged onto template Executor while keeping template tools and QualityReviewer
    const ensuredSpecs = harness.ensureAgent.mock.calls.map((call) => call[0]);
    expect(ensuredSpecs.map((spec) => spec.name)).toEqual(['Executor', 'QualityReviewer']);
    expect(ensuredSpecs[0].reasoningEffort).toBe(0.75);
    expect(Array.isArray(ensuredSpecs[0].toolIds) && (ensuredSpecs[0].toolIds as string[]).includes('file_write')).toBe(true);
    expect('reasoningEffort' in ensuredSpecs[1]).toBe(false);

    // Invalid template, invalid preCheck.mode, and omitted stations+template fail cleanly
    await expect(createLineWorkflow(harness.deps, 'proj-1', { name: 'BadTpl', description: 'Invalid template', template: 'unknown' })).rejects.toThrow(
      /Invalid template "unknown"/,
    );

    await expect(createLineWorkflow(harness.deps, 'proj-1', { name: 'NoStations', description: 'Missing both stations and template' })).rejects.toThrow(
      /Line workflow requires a non-empty stations array\./,
    );

    await expect(
      createLineWorkflow(harness.deps, 'proj-1', {
        name: 'BadPreCheckMode',
        description: 'Invalid preCheck.mode',
        stations: [{ name: 'Gate', stationKind: 'quality_gate', preCheck: { mode: 'manual' } }],
      }),
    ).rejects.toThrow(/Invalid preCheck\.mode "manual"/);

    // Auto-attaches Planner and Validator skills for custom stations matching planner/requirements and testing/QA patterns
    const customRoles = (await createLineWorkflow(harness.deps, 'proj-1', {
      name: 'CustomRoleStationsLine',
      description: 'Tests automatic planner and validator skill selection by station name',
      agents: [
        { name: 'Scout', description: 'Reads requirements', systemPrompt: 'Read' },
        { name: 'Probe', description: 'Checks outputs', systemPrompt: 'Check' },
      ],
      stations: [
        { name: 'RequirementsPlanning', agentName: 'Scout' },
        { name: 'VerificationSuite', agentName: 'Probe' },
      ],
    })) as any;
    expect(customRoles.success).toBe(true);
    const customCalls = harness.ensureAgent.mock.calls.slice(-2);
    expect(customCalls[0][0].defaultSkills).toEqual([LILKA_STATION_PLANNER_SKILL_NAME]);
    expect(customCalls[1][0].defaultSkills).toEqual([LILKA_STATION_VALIDATOR_SKILL_NAME]);
  });

  it('DefaultLinesSeed seeds 4-station delivery-and-verify once with model-agnostic agents, is idempotent, and does not resurrect after deletion', async () => {
    const harness = createInMemoryWorkflowHarness();
    const logger = { warn: mock(() => undefined) };
    const seed = new DefaultLinesSeed(harness.capabilityService, logger as any);

    // First run seeds delivery-and-verify globally + writes marker + projects line.md
    await seed.runBootstrap();

    expect(harness.agencies.size).toBe(1);
    const seededLine = [...harness.agencies.values()][0];
    expect(seededLine.name).toBe(DEFAULT_DELIVERY_LINE_NAME);
    expect(seededLine.projectId).toBeNull();

    // All 4 seeded agents have executionSequence: [] for dynamic model inheritance and no reasoningEffort cap
    expect(harness.ensureAgent).toHaveBeenCalledTimes(4);
    expect(harness.ensureAgent.mock.calls.map((call) => call[0].name)).toEqual(['Planner', 'Executor', 'Validator', 'QualityReviewer']);
    for (const call of harness.ensureAgent.mock.calls) {
      expect(call[0].executionSequence).toEqual([]);
      expect('reasoningEffort' in call[0]).toBe(false);
    }

    const lineMdPath = join(agentsHome, 'lines', DEFAULT_DELIVERY_LINE_NAME, 'line.md');
    expect(existsSync(lineMdPath)).toBe(true);
    const parsedLine = PortableAgencyCodec.parse(await readFile(lineMdPath, 'utf8'));
    expect(parsedLine.metadata.name).toBe(DEFAULT_DELIVERY_LINE_NAME);
    expect(parsedLine.config.steps.filter((step) => step.kind === 'normal' || step.kind === 'quality_gate').map((step) => step.name)).toEqual([
      'Planner',
      'Executor',
      'Validator',
      'QualityReviewer',
    ]);

    const markerPath = join(agentsHome, '.default-lines-seed.json');
    expect(existsSync(markerPath)).toBe(true);
    const marker = JSON.parse(await readFile(markerPath, 'utf8'));
    expect(marker).toEqual({ version: 2, seeded: [DEFAULT_DELIVERY_LINE_NAME] });

    // Second run is a no-op (idempotent)
    const createCountAfterFirstRun = (harness.deps.createAgency.execute as ReturnType<typeof mock>).mock.calls.length;
    await seed.runBootstrap();
    expect((harness.deps.createAgency.execute as ReturnType<typeof mock>).mock.calls.length).toBe(createCountAfterFirstRun);

    // Deleting the Line after seeding MUST NOT cause re-seeding on subsequent bootstrap
    const api = harness.capabilityService.build(['agencies']) as any;
    await api.agencies.delete(null, seededLine.id);
    expect(harness.agencies.size).toBe(0);
    expect(existsSync(lineMdPath)).toBe(false);

    await seed.runBootstrap();
    expect(harness.agencies.size).toBe(0);
    expect(existsSync(lineMdPath)).toBe(false);
    expect(logger.warn).not.toHaveBeenCalled();
  });

  it('DefaultLinesSeed records marker if delivery-and-verify already exists globally and handles non-fatal bootstrap errors without writing marker', async () => {
    const harness = createInMemoryWorkflowHarness();
    const api = harness.capabilityService.build(['agencies']) as any;
    await api.agencies.create(null, { name: DEFAULT_DELIVERY_LINE_NAME, description: 'User customized global line' });

    const seed = new DefaultLinesSeed(harness.capabilityService);
    await seed.runBootstrap();

    // Did not overwrite user's existing Line and wrote marker
    expect(harness.ensureAgent).not.toHaveBeenCalled();
    const markerPath = join(agentsHome, '.default-lines-seed.json');
    expect(JSON.parse(await readFile(markerPath, 'utf8'))).toEqual({ version: 2, seeded: [DEFAULT_DELIVERY_LINE_NAME] });

    // Simulate a partial test harness where createWorkflow fails (e.g. unseeded tools):
    // must log a warning, never throw, and NOT record the marker
    await rm(markerPath, { force: true });
    const failingLogger = { warn: mock(() => undefined) };
    const failingCapabilities = {
      build: () => ({
        agencies: {
          list: async () => [],
          createWorkflow: async () => {
            throw new Error('Tool(s) not found: "file_read"');
          },
        },
      }),
    } as unknown as DotAgentsCapabilityService;

    const failingSeed = new DefaultLinesSeed(failingCapabilities, failingLogger as any);
    await expect(failingSeed.runBootstrap()).resolves.toBeUndefined();
    expect(failingLogger.warn).toHaveBeenCalledTimes(1);
    expect(existsSync(markerPath)).toBe(false);
  });

  it('DefaultLinesSeed converges legacy v1 seeded delivery-and-verify in place to v2 curated stations & agents without resurrecting deleted lines', async () => {
    const updatedStations: Array<Record<string, unknown>> = [];
    const updatedAgents: Array<Record<string, unknown>> = [];
    const legacyDetail = {
      id: 'legacy-line-1',
      name: DEFAULT_DELIVERY_LINE_NAME,
      steps: [
        { id: 'st-planner', name: 'Planner', stepKind: 'normal', agentId: 'ag-planner', parentId: null },
        { id: 'st-executor', name: 'Executor', stepKind: 'normal', agentId: 'ag-executor', parentId: null },
        { id: 'st-validator', name: 'Validator', stepKind: 'normal', agentId: 'ag-validator', parentId: null },
        { id: 'st-reviewer', name: 'QualityReviewer', stepKind: 'quality_gate', agentId: 'ag-reviewer', parentId: null },
        { id: 'st-completed', name: 'Completed', stepKind: 'final', agentId: null, parentId: null },
        { id: 'st-failed', name: 'Failed', stepKind: 'fail', agentId: null, parentId: null },
      ],
    };

    const markerPath = join(agentsHome, '.default-lines-seed.json');
    await Bun.write(markerPath, JSON.stringify({ version: 1, seeded: [DEFAULT_DELIVERY_LINE_NAME] }));

    const stubCapabilities = {
      build: () => ({
        agencies: {
          list: async () => [{ id: legacyDetail.id, name: DEFAULT_DELIVERY_LINE_NAME }],
          get: async () => legacyDetail,
          createWorkflow: mock(async () => undefined),
        },
        steps: {
          execute: async (_name: string, payload: Record<string, unknown>) => {
            updatedStations.push(payload);
            return payload;
          },
        },
        agents: {
          update: async (_projectId: string | null, payload: Record<string, unknown>) => {
            updatedAgents.push(payload);
            return payload;
          },
        },
      }),
    } as unknown as DotAgentsCapabilityService;

    const seed = new DefaultLinesSeed(stubCapabilities);
    await seed.runBootstrap();

    expect(updatedStations).toEqual([
      { id: 'st-planner', allowedNextStationIds: ['st-executor', 'st-failed'] },
      { id: 'st-executor', allowedNextStationIds: ['st-validator', 'st-failed'] },
      { id: 'st-validator', allowedNextStationIds: ['st-reviewer', 'st-executor', 'st-failed'] },
      expect.objectContaining({
        id: 'st-reviewer',
        stationKind: 'normal',
        returnStationId: null,
        allowedNextStationIds: ['st-executor', 'st-completed', 'st-failed'],
        maxRetries: 3,
        stationConfig: { preCheck: { mode: 'auto' } },
      }),
    ]);
    expect(updatedAgents).toHaveLength(4);
    const updatedReviewerAgent = updatedAgents.find((agent) => agent.id === 'ag-reviewer');
    expect(updatedReviewerAgent?.toolIds).toEqual([
      'file_list',
      'file_read',
      'file_read_range',
      'file_find',
      'file_stat',
      'file_diff',
      'grep_search',
      'git_status',
      'git_diff',
      'run_shell',
    ]);
    expect(JSON.parse(await readFile(markerPath, 'utf8'))).toEqual({ version: 2, seeded: [DEFAULT_DELIVERY_LINE_NAME] });

    // If user deleted a v1 seeded Line, upgrading to v2 MUST NOT resurrect it
    await Bun.write(markerPath, JSON.stringify({ version: 1, seeded: [DEFAULT_DELIVERY_LINE_NAME] }));
    const createWorkflowSpy = mock(async () => undefined);
    const deletedCapabilities = {
      build: () => ({
        agencies: {
          list: async () => [],
          createWorkflow: createWorkflowSpy,
        },
      }),
    } as unknown as DotAgentsCapabilityService;
    await new DefaultLinesSeed(deletedCapabilities).runBootstrap();
    expect(createWorkflowSpy).not.toHaveBeenCalled();
    expect(JSON.parse(await readFile(markerPath, 'utf8'))).toEqual({ version: 2, seeded: [DEFAULT_DELIVERY_LINE_NAME] });
  });

  it('exposes 4-station & 2-station templates, preCheck.mode, relaxed required fields, and updated maxRetries docs in create_line_workflow schema with zero legacy agency wording', () => {
    const input = buildDefaultDeliveryLineInput({ modelAgnostic: true });
    expect(input.name).toBe(DEFAULT_DELIVERY_LINE_NAME);
    expect(input.template).toBe('plan-execute-validate-review');
    expect(input.scope).toBe('global');
    const defaultAgents = input.agents as Array<Record<string, unknown>>;
    expect(defaultAgents).toHaveLength(4);
    expect(defaultAgents.every((agent) => Array.isArray(agent.executionSequence) && agent.executionSequence.length === 0)).toBe(true);

    const workflowSpec = AGENCY_TOOL_SPECS.find((spec) => spec.slug === 'create_line_workflow');
    expect(workflowSpec).toBeDefined();
    expect(workflowSpec?.parameters.required).toEqual(['name', 'description']);

    const props = workflowSpec?.parameters.properties as Record<string, any>;
    expect(props.template).toMatchObject({
      type: 'string',
      enum: ['plan-execute-validate-review', 'execute-and-review'],
    });
    expect(props.stations.items.properties.maxRetries.description).toContain('Defaults to 3 for quality_gate stations.');
    expect(props.stations.items.properties.preCheck.properties.mode).toMatchObject({
      type: 'string',
      enum: ['auto'],
    });
    expect(props.stations.items.properties.stationConfig.properties.preCheck.properties.mode).toMatchObject({
      type: 'string',
      enum: ['auto'],
    });

    // Zero legacy agency/agencies wording across AGENCY_TOOL_SPECS descriptions
    const serialized = JSON.stringify(AGENCY_TOOL_SPECS.map(({ slug, description, parameters }) => ({ slug, description, parameters })));
    expect(serialized).not.toMatch(/\bagenc(?:y|ies)\b/i);
  });
});
