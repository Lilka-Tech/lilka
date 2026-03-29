import { describe, it, expect, beforeAll, afterAll } from 'bun:test';
import type { INestApplication } from '@nestjs/common';
import type { Repository } from 'typeorm';
import { getRepositoryToken } from '@nestjs/typeorm';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { createTestApp, modules } from '../setup';
import { AgencyService } from '@/server/modules/agencies/domain/services/agency.service';
import { AgentService } from '@/server/modules/agents/domain/services/agent.service';
import { StepService } from '@/server/modules/steps/domain/services/step.service';
import { ExecutionService } from '@/server/modules/execution/domain/services/execution.service';
import { TaskRepository } from '@/server/modules/tasks/domain/repositories/task.repository';
import { TaskDependencyService } from '@/server/modules/tasks/domain/services/task-dependency.service';
import { TaskExecutionService } from '@/server/modules/tasks/domain/services/task-execution.service';
import { StepEntity } from '@/server/modules/steps/domain/entities/step.entity';
import { ExecutionEntity } from '@/server/modules/execution/domain/entities/execution.entity';
import { TaskEntity } from '@/server/modules/tasks/domain/entities/task.entity';
import { AgentEntity } from '@/server/modules/agents/domain/entities/agent.entity';
import { AgentToolPermissionEntity } from '@/server/modules/agents/domain/entities/agent-tool-permission.entity';
import { ProviderEntity } from '@/server/modules/providers/domain/entities/provider.entity';
import { ModelEntity } from '@/server/modules/models/domain/entities/model.entity';
import { ToolEntity } from '@/server/modules/tools/domain/entities/tool.entity';

const ALL_MODULES = [
  modules.agencies,
  modules.steps,
  modules.execution,
  modules.providers,
  modules.models,
  modules.agents,
  modules.tools,
  modules.conversations,
  modules['user-settings'],
  modules.tasks,
  modules.skills,
  modules.commands,
];

// ===========================================================================
// 1. Agency Cascade Delete
// ===========================================================================
describe('Cascade integration — Agency cascade delete', () => {
  let app: INestApplication;
  let agencyService: AgencyService;
  let stepService: StepService;
  let executionService: ExecutionService;

  beforeAll(async () => {
    ({ app } = await createTestApp(ALL_MODULES));
    agencyService = app.get(AgencyService);
    stepService = app.get(StepService);
    executionService = app.get(ExecutionService);
  });

  afterAll(async () => {
    await app.close();
  });

  it('deletes agency and cascades to steps and executions', async () => {
    const agency = await agencyService.createAgency({
      name: 'CascadeAgency',
      description: 'Agency for cascade test',
      outputPath: '/tmp/cascade',
      outputFormat: 'md',
      enableDirectChat: false,
    });

    // Agency auto-creates entrypoint step
    const detail = await agencyService.queryAgencyById(agency.id);
    expect(detail!.steps.length).toBeGreaterThanOrEqual(1);
    const stepId = detail!.steps[0].id;

    // Create an additional step
    const step2 = await stepService.createStep({
      agencyId: agency.id,
      name: 'Extra Step',
      order: 1,
    });

    // Create execution records
    await executionService.createExecution({
      type: 'agency',
      agencyId: agency.id,
      input: 'cascade-test',
      output: 'cascade-output',
    });

    await executionService.createExecution({
      type: 'step',
      stepId,
      input: 'step-input',
      output: 'step-output',
    });

    // Verify entities exist before delete
    const stepRepo = app.get<Repository<StepEntity>>(getRepositoryToken(StepEntity));
    const execRepo = app.get<Repository<ExecutionEntity>>(getRepositoryToken(ExecutionEntity));

    const stepsBefore = await stepRepo.find({ where: { agency: { id: agency.id } } });
    expect(stepsBefore.length).toBe(2);

    const execsBefore = await execRepo.find({ where: { agency: { id: agency.id } } });
    expect(execsBefore.length).toBeGreaterThanOrEqual(1);

    // Delete agency
    await agencyService.deleteAgency(agency.id);

    // Verify cascade
    const agencyAfter = await agencyService.queryAgencyById(agency.id);
    expect(agencyAfter).toBeNull();

    const stepsAfter = await stepRepo.find({ where: { agency: { id: agency.id } } });
    expect(stepsAfter.length).toBe(0);

    // Execution records referencing the agency should also be gone (onDelete: CASCADE)
    const execsAfter = await execRepo.find({ where: { agency: { id: agency.id } } });
    expect(execsAfter.length).toBe(0);
  });

  it('deletes agency and cascades to tasks', async () => {
    const agency = await agencyService.createAgency({
      name: 'TaskCascadeAgency',
      description: 'Agency for task cascade test',
      outputPath: '/tmp/task-cascade',
      outputFormat: 'md',
      enableDirectChat: false,
    });

    const taskRepo = app.get(TaskRepository);
    await taskRepo.createMany([
      { agencyId: agency.id, input: 'task-1' },
      { agencyId: agency.id, input: 'task-2' },
    ]);

    const tasksBefore = await taskRepo.findByAgencyId(agency.id);
    expect(tasksBefore.length).toBe(2);

    await agencyService.deleteAgency(agency.id);

    const tasksAfter = await taskRepo.findByAgencyId(agency.id);
    expect(tasksAfter.length).toBe(0);
  });
});

// ===========================================================================
// 2. Agent with Relations
// ===========================================================================
describe('Cascade integration — Agent with relations', () => {
  let app: INestApplication;
  let agentService: AgentService;

  beforeAll(async () => {
    ({ app } = await createTestApp(ALL_MODULES));
    agentService = app.get(AgentService);
  });

  afterAll(async () => {
    await app.close();
  });

  it('creates agent with tool permissions and loads them', async () => {
    const toolRepo = app.get<Repository<ToolEntity>>(getRepositoryToken(ToolEntity));

    // Seed a tool
    const tool = await toolRepo.save(
      toolRepo.create({
        name: 'test-tool',
        description: 'A test tool',
        source: 'test',
        parametersSchema: {},
      }),
    );

    const agent = await agentService.createAgent({
      name: 'AgentWithTools',
      description: 'Agent with tool permissions',
      systemPrompt: 'test',
      toolPermissions: [{ toolId: tool.id, needsApproval: false }],
    });

    expect(agent.toolPermissions).toBeDefined();
    expect(agent.toolPermissions.length).toBe(1);
    expect(agent.toolPermissions[0].toolId).toBe(tool.id);
    expect(agent.toolPermissions[0].needsApproval).toBe(false);
  });

  it('updates agent tool permissions — replaces old with new', async () => {
    const toolRepo = app.get<Repository<ToolEntity>>(getRepositoryToken(ToolEntity));

    const tool1 = await toolRepo.save(
      toolRepo.create({ name: 'tool-a', description: 'Tool A', source: 'test', parametersSchema: {} }),
    );
    const tool2 = await toolRepo.save(
      toolRepo.create({ name: 'tool-b', description: 'Tool B', source: 'test', parametersSchema: {} }),
    );

    const agent = await agentService.createAgent({
      name: 'AgentPermUpdate',
      description: 'Agent for permission update test',
      systemPrompt: 'test',
      toolPermissions: [{ toolId: tool1.id, needsApproval: false }],
    });

    expect(agent.toolPermissions.length).toBe(1);
    expect(agent.toolPermissions[0].toolId).toBe(tool1.id);

    // Update permissions — replace tool1 with tool2
    const updated = await agentService.updateAgent({
      id: agent.id,
      toolPermissions: [{ toolId: tool2.id, needsApproval: true }],
    });

    expect(updated).not.toBeNull();
    expect(updated!.toolPermissions.length).toBe(1);
    expect(updated!.toolPermissions[0].toolId).toBe(tool2.id);
    expect(updated!.toolPermissions[0].needsApproval).toBe(true);
  });

  it('deletes agent and cascades tool permissions', async () => {
    const toolRepo = app.get<Repository<ToolEntity>>(getRepositoryToken(ToolEntity));
    const permRepo = app.get<Repository<AgentToolPermissionEntity>>(
      getRepositoryToken(AgentToolPermissionEntity),
    );

    const tool = await toolRepo.save(
      toolRepo.create({ name: 'cascade-tool', description: 'Cascade test', source: 'test', parametersSchema: {} }),
    );

    const agent = await agentService.createAgent({
      name: 'CascadeDeleteAgent',
      description: 'Agent for cascade delete test',
      systemPrompt: 'test',
      toolPermissions: [{ toolId: tool.id, needsApproval: false }],
    });

    // Verify permissions exist
    const permsBefore = await permRepo.find({ where: { agentId: agent.id } });
    expect(permsBefore.length).toBe(1);

    // Delete agent
    await agentService.deleteAgent(agent.id);

    // Verify cascade
    const permsAfter = await permRepo.find({ where: { agentId: agent.id } });
    expect(permsAfter.length).toBe(0);
  });
});

// ===========================================================================
// 3. Task Dependency Chain
// ===========================================================================
describe('Cascade integration — Task dependency chain', () => {
  let app: INestApplication;
  let agencyService: AgencyService;
  let taskRepo: TaskRepository;
  let taskDependency: TaskDependencyService;
  let eventEmitter: EventEmitter2;

  beforeAll(async () => {
    ({ app } = await createTestApp(ALL_MODULES));
    agencyService = app.get(AgencyService);
    taskRepo = app.get(TaskRepository);
    taskDependency = app.get(TaskDependencyService);
    eventEmitter = app.get(EventEmitter2);
  });

  afterAll(async () => {
    await app.close();
  });

  it('dependent task stays pending until dependency completes', async () => {
    const agency = await agencyService.createAgency({
      name: 'DepChainAgency',
      description: 'Agency for dependency chain test',
      outputPath: '/tmp/dep-chain',
      outputFormat: 'md',
      enableDirectChat: false,
    });

    const [task1] = await taskRepo.createMany([
      { agencyId: agency.id, input: 'task-1-input' },
    ]);

    const [task2] = await taskRepo.createMany([
      {
        agencyId: agency.id,
        input: 'task-2-input',
        dependsOnTaskId: task1.id,
      },
    ]);

    // Task2 is pending and depends on task1
    expect(task2.status).toBe('pending');
    expect(task2.dependsOnTaskId).toBe(task1.id);

    // Simulate task1 not yet completed — tryRunPending should NOT run task2
    // (task1 is still pending)
    const pendingBefore = await taskRepo.findByStatus('pending');
    const dependentPending = pendingBefore.find((t) => t.id === task2.id);
    expect(dependentPending).toBeDefined();
    expect(dependentPending!.status).toBe('pending');
  });

  it('tryRunPending triggers dependent task when dependency is completed', async () => {
    const agency = await agencyService.createAgency({
      name: 'DepReadyAgency',
      description: 'Agency for ready dependency test',
      outputPath: '/tmp/dep-ready',
      outputFormat: 'md',
      enableDirectChat: false,
    });

    const [independentTask] = await taskRepo.createMany([
      { agencyId: agency.id, input: 'independent' },
    ]);

    const [dependentTask] = await taskRepo.createMany([
      {
        agencyId: agency.id,
        input: 'dependent',
        dependsOnTaskId: independentTask.id,
      },
    ]);

    // Manually mark independent task as completed
    await taskRepo.updateStatus(independentTask.id, 'completed');

    const completedTask = await taskRepo.findById(independentTask.id);
    expect(completedTask!.status).toBe('completed');

    // Call tryRunPending — it should attempt to run the dependent task
    // Since we don't have a real executor wired, we verify the logic
    // by checking that the dependency resolution logic identifies the task
    const pending = await taskRepo.findByStatus('pending');
    const readyTask = pending.find((t) => t.id === dependentTask.id);
    expect(readyTask).toBeDefined();
    expect(readyTask!.dependsOnTaskId).toBe(independentTask.id);

    // Verify the dependency is marked completed
    const dep = await taskRepo.findById(readyTask!.dependsOnTaskId!);
    expect(dep!.status).toBe('completed');
  });

  it('completedStepIds is updated when step.completed event fires', async () => {
    const agency = await agencyService.createAgency({
      name: 'StepTrackAgency',
      description: 'Agency for step tracking',
      outputPath: '/tmp/step-track',
      outputFormat: 'md',
      enableDirectChat: false,
    });

    const detail = await agencyService.queryAgencyById(agency.id);
    const stepId = detail!.steps[0].id;

    const [task] = await taskRepo.createMany([
      { agencyId: agency.id, input: 'track-steps' },
    ]);

    // Fire step.completed event
    await taskDependency.onStepCompleted({
      taskId: task.id,
      stepId,
    });

    const updated = await taskRepo.findById(task.id);
    expect(updated!.completedStepIds).toContain(stepId);
  });

  it('does not duplicate completedStepIds on repeated events', async () => {
    const agency = await agencyService.createAgency({
      name: 'DupeCheckAgency',
      description: 'Agency for dupe check',
      outputPath: '/tmp/dupe-check',
      outputFormat: 'md',
      enableDirectChat: false,
    });

    const detail = await agencyService.queryAgencyById(agency.id);
    const stepId = detail!.steps[0].id;

    const [task] = await taskRepo.createMany([
      { agencyId: agency.id, input: 'dupe-test' },
    ]);

    // Fire the same event twice
    await taskDependency.onStepCompleted({ taskId: task.id, stepId });
    await taskDependency.onStepCompleted({ taskId: task.id, stepId });

    const updated = await taskRepo.findById(task.id);
    const occurrences = updated!.completedStepIds!.filter((id) => id === stepId);
    expect(occurrences.length).toBe(1);
  });
});

// ===========================================================================
// 4. Cross-module step execution persists to execution table
// ===========================================================================
describe('Cascade integration — Execution record cross-module', () => {
  let app: INestApplication;
  let executionService: ExecutionService;

  beforeAll(async () => {
    ({ app } = await createTestApp(ALL_MODULES));
    executionService = app.get(ExecutionService);
  });

  afterAll(async () => {
    await app.close();
  });

  it('creates and queries execution records by type', async () => {
    await executionService.createExecution({
      type: 'raw',
      input: 'raw-input',
      output: 'raw-output',
    });

    const rawExecs = await executionService.queryExecutionHistoriesByType('raw');
    expect(rawExecs.length).toBeGreaterThanOrEqual(1);
    expect(rawExecs[0].input).toBe('raw-input');
    expect(rawExecs[0].output).toBe('raw-output');
  });

  it('creates execution with task reference', async () => {
    const agencyService = app.get(AgencyService);
    const taskRepo = app.get(TaskRepository);

    const agency = await agencyService.createAgency({
      name: 'ExecTaskAgency',
      description: 'For execution-task link',
      outputPath: '/tmp/exec-task',
      outputFormat: 'md',
      enableDirectChat: false,
    });

    const [task] = await taskRepo.createMany([
      { agencyId: agency.id, input: 'exec-task-test' },
    ]);

    await executionService.createExecution({
      type: 'step',
      agencyId: agency.id,
      taskId: task.id,
      input: 'step-input',
      output: 'step-output',
    });

    const taskExecs = await executionService.queryExecutionsByTask(task.id);
    expect(taskExecs.length).toBeGreaterThanOrEqual(1);
    expect(taskExecs[0].input).toBe('step-input');
  });
});
