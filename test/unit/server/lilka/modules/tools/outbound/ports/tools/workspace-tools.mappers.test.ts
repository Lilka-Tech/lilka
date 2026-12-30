import { describe, expect, it } from 'bun:test';
import { WorkspaceToolsMappers } from '@/server/lilka/tools/outbound/tools/workspace-mappers';

const mapper = new WorkspaceToolsMappers();

describe('workspace-tools mappers', () => {
  it('maps agencies, agents, and steps into tool-safe summaries', () => {
    expect(
      mapper.mapAgencySummary({
        id: 'agency-1',
        name: 'Research',
        description: 'Does research',
        outputPath: '/tmp/out',
        steps: [{ id: 'step-1' }, { id: 'step-2' }],
      } as any),
    ).toEqual({
      id: 'agency-1',
      name: 'Research',
      description: 'Does research',
      outputPath: '/tmp/out',
      stepCount: 2,
    });

    expect(
      mapper.mapAgentSummary({
        id: 'agent-1',
        name: 'Writer',
        description: 'Writes content',
      } as any),
    ).toEqual({
      id: 'agent-1',
      name: 'Writer',
      description: 'Writes content',
      scopeType: null,
      scopeProjectId: null,
    });

    expect(
      mapper.mapStepSummary({
        id: 'step-1',
        name: 'Draft',
        description: 'Draft content',
        parent: { id: 'parent-1' },
        agent: { id: 'agent-1', name: 'Writer' },
        subAgency: { id: 'agency-2', name: 'Polisher' },
      } as any),
    ).toEqual({
      id: 'step-1',
      name: 'Draft',
      description: 'Draft content',
      stationKind: 'normal',
      stepKind: 'normal',
      parentId: 'parent-1',
      agentId: 'agent-1',
      agentName: 'Writer',
      subAgencyId: 'agency-2',
      subAgencyName: 'Polisher',
      numberOfReexecutions: null,
      allowedNextStepIds: [],
      allowedNextStationIds: [],
      returnStationId: null,
      returnStepId: null,
      stationConfig: null,
      maxRetries: undefined,
      isParallelContainer: false,
      parallelChildIds: [],
    });

    expect(
      mapper.mapStepSummary({
        id: 'parallel-1',
        name: 'Paralelo',
        parallelChildren: [{ id: 'branch-a' }, { id: 'branch-b' }],
      } as any),
    ).toEqual({
      id: 'parallel-1',
      name: 'Paralelo',
      description: undefined,
      stationKind: 'normal',
      stepKind: 'normal',
      parentId: null,
      agentId: null,
      agentName: null,
      subAgencyId: null,
      subAgencyName: null,
      numberOfReexecutions: null,
      allowedNextStepIds: [],
      allowedNextStationIds: [],
      returnStationId: null,
      returnStepId: null,
      stationConfig: null,
      maxRetries: undefined,
      isParallelContainer: true,
      parallelChildIds: ['branch-a', 'branch-b'],
    });

    expect(
      mapper.mapTriggerSummary({
        id: 'trigger-1',
        type: 'cron',
        name: 'Daily',
        agencyId: null,
        agentId: 'agent-1',
        cronExpression: '0 9 * * *',
        timezone: 'UTC',
        isActive: true,
        watchForAdditions: true,
        watchForModifications: false,
        filePattern: null,
        folderPath: null,
      } as any),
    ).toEqual({
      id: 'trigger-1',
      type: 'cron',
      name: 'Daily',
      folderPath: null,
      agencyId: null,
      agentId: 'agent-1',
      conversationId: null,
      resumePrompt: null,
      runOnce: undefined,
      isActive: true,
      watchForAdditions: true,
      watchForModifications: false,
      filePattern: null,
      cronExpression: '0 9 * * *',
      timezone: 'UTC',
    });
  });
});
