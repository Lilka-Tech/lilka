import { describe, expect, it } from 'bun:test';
import { WorkspaceToolsMappers } from '@/server/lilka/tools/outbound/tools/workspace-mappers';
import { McpTransport } from '@/server/shared/enums/tools/mcp-transport.enum';
import { TriggerType } from '@/server/shared/enums/workflows/trigger-type.enum';

const mappers = new WorkspaceToolsMappers();

describe('WorkspaceToolsMappers.mapModelSummary', () => {
  it('maps a model with a provider and known context window', () => {
    const summary = mappers.mapModelSummary({
      id: 'model-1',
      name: 'gpt-5',
      provider: { name: 'openai' },
      supportsTools: true,
      contextWindow: 200_000,
    } as any);

    expect(summary).toEqual({
      id: 'model-1',
      name: 'gpt-5',
      provider: 'openai',
      supportsTools: true,
      contextWindow: 200_000,
      interactionKind: undefined,
      inputModalities: [],
      outputModalities: [],
      capabilities: ['text_generation'],
      supportsStreaming: undefined,
      pricePerMTokensIn: null,
      pricePerMTokensOut: null,
      pricePerMTokensCachedIn: null,
    });
  });

  it('falls back to "Unknown" provider and null context window', () => {
    const summary = mappers.mapModelSummary({ id: 'model-2', name: 'local-model', provider: null, supportsTools: false, contextWindow: null } as any);
    expect(summary).toEqual({
      id: 'model-2',
      name: 'local-model',
      provider: 'Unknown',
      supportsTools: false,
      contextWindow: null,
      interactionKind: undefined,
      inputModalities: [],
      outputModalities: [],
      capabilities: ['text_generation'],
      supportsStreaming: undefined,
      pricePerMTokensIn: null,
      pricePerMTokensOut: null,
      pricePerMTokensCachedIn: null,
    });
  });
});

describe('WorkspaceToolsMappers.mapAgencySummary', () => {
  it('counts steps when the relation is loaded', () => {
    const summary = mappers.mapAgencySummary({
      id: 'agency-1',
      name: 'Research',
      description: 'Research pipeline',
      outputPath: './output',
      steps: [{ id: 's1' }, { id: 's2' }],
    } as any);

    expect(summary).toEqual({ id: 'agency-1', name: 'Research', description: 'Research pipeline', outputPath: './output', stepCount: 2 });
  });

  it('defaults stepCount to 0 and outputPath to null when absent', () => {
    const summary = mappers.mapAgencySummary({ id: 'agency-2', name: 'Empty', description: 'No steps yet', outputPath: undefined } as any);
    expect(summary).toEqual({ id: 'agency-2', name: 'Empty', description: 'No steps yet', outputPath: null, stepCount: 0 });
  });
});

describe('WorkspaceToolsMappers.mapAgentSummary', () => {
  it('maps id, name, description, and scope fields without exposing systemPrompt', () => {
    const summary = mappers.mapAgentSummary({ id: 'agent-1', name: 'Assistente Geral', description: 'General assistant', systemPrompt: 'secret' } as any);
    expect(summary).toEqual({
      id: 'agent-1',
      name: 'Assistente Geral',
      description: 'General assistant',
      scopeType: null,
      scopeProjectId: null,
    });
  });
});

describe('WorkspaceToolsMappers.mapProjectSummary', () => {
  it('reads the first linked agent id from the array', () => {
    const summary = mappers.mapProjectSummary({
      id: 'proj-1',
      name: 'Lilka',
      emoji: '🚀',
      description: 'Main project',
      linkedAgencyId: 'agency-1',
      linkedAgentIds: ['agent-1', 'agent-2'],
    } as any);

    expect(summary).toEqual({
      id: 'proj-1',
      name: 'Lilka',
      emoji: '🚀',
      description: 'Main project',
      linkedAgencyId: 'agency-1',
      linkedAgentId: 'agent-1',
    });
  });

  it('defaults emoji, description, linkedAgencyId, and linkedAgentId to null when absent', () => {
    const summary = mappers.mapProjectSummary({ id: 'proj-2', name: 'Bare', emoji: null, description: null, linkedAgencyId: null, linkedAgentIds: [] } as any);
    expect(summary).toEqual({ id: 'proj-2', name: 'Bare', emoji: null, description: null, linkedAgencyId: null, linkedAgentId: null });
  });
});

describe('WorkspaceToolsMappers.mapStepSummary', () => {
  it('reads nested parent/agent/sub-agency ids and names when loaded', () => {
    const summary = mappers.mapStepSummary({
      id: 'step-1',
      name: 'Draft',
      description: 'Draft the report',
      isParallelContainer: false,
      parallelChildIds: [],
      parent: { id: 'step-0' },
      agent: { id: 'agent-1', name: 'Writer' },
      subAgency: { id: 'agency-2', name: 'SubFlow' },
      numberOfReexecutions: 2,
      allowedNextStepIds: ['step-2'],
      maxRetries: 3,
    } as any);

    expect(summary).toEqual({
      id: 'step-1',
      name: 'Draft',
      description: 'Draft the report',
      stationKind: 'normal',
      stepKind: 'normal',
      isParallelContainer: false,
      parallelChildIds: [],
      parentId: 'step-0',
      agentId: 'agent-1',
      agentName: 'Writer',
      subAgencyId: 'agency-2',
      subAgencyName: 'SubFlow',
      numberOfReexecutions: 2,
      allowedNextStepIds: ['step-2'],
      allowedNextStationIds: ['step-2'],
      returnStationId: null,
      returnStepId: null,
      stationConfig: null,
      maxRetries: 3,
    });
  });

  it('defaults nested relations and lists when absent', () => {
    const summary = mappers.mapStepSummary({
      id: 'step-2',
      name: 'Solo',
      description: undefined,
      isParallelContainer: false,
      parallelChildIds: [],
      parent: null,
      agent: null,
      subAgency: null,
      numberOfReexecutions: null,
      allowedNextStepIds: undefined,
      maxRetries: 0,
    } as any);

    expect(summary).toEqual({
      id: 'step-2',
      name: 'Solo',
      description: undefined,
      stationKind: 'normal',
      stepKind: 'normal',
      isParallelContainer: false,
      parallelChildIds: [],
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
      maxRetries: 0,
    });
  });

  it('exposes quality_gate stationKind and returnStationId when configured', () => {
    const summary = mappers.mapStepSummary({
      id: 'gate-1',
      name: 'CorrectnessGate',
      description: 'Verify correctness',
      stepKind: 'quality_gate',
      returnStepId: 'impl-1',
      allowedNextStepIds: ['impl-1', 'gate-2'],
      maxRetries: 2,
    } as any);

    expect(summary).toMatchObject({
      id: 'gate-1',
      stationKind: 'quality_gate',
      stepKind: 'quality_gate',
      returnStationId: 'impl-1',
      returnStepId: 'impl-1',
      allowedNextStationIds: ['impl-1', 'gate-2'],
      allowedNextStepIds: ['impl-1', 'gate-2'],
    });
  });
});

describe('WorkspaceToolsMappers.mapSkillSummary', () => {
  it('reads the group id/name when the relation is loaded', () => {
    const summary = mappers.mapSkillSummary({
      id: 'skill-1',
      name: 'PDF Export',
      description: 'Exports PDFs',
      groupId: 'group-1',
      group: { name: 'Docs' },
    } as any);
    expect(summary).toEqual({ id: 'skill-1', name: 'PDF Export', description: 'Exports PDFs', groupId: 'group-1', groupName: 'Docs' });
  });

  it('defaults group id/name to null when ungrouped', () => {
    const summary = mappers.mapSkillSummary({ id: 'skill-2', name: 'Standalone', description: 'No group', groupId: null, group: null } as any);
    expect(summary).toEqual({ id: 'skill-2', name: 'Standalone', description: 'No group', groupId: null, groupName: null });
  });
});

describe('WorkspaceToolsMappers.mapMcpSummary', () => {
  it('includes command for stdio transport and omits url', () => {
    const summary = mappers.mapMcpSummary({ id: 'mcp-1', name: 'filesystem', transport: 'stdio', command: 'npx mcp-fs', url: null } as any);
    expect(summary).toEqual({ id: 'mcp-1', name: 'filesystem', transport: McpTransport.STDIO, command: 'npx mcp-fs' });
    expect(summary).not.toHaveProperty('url');
  });

  it('includes url for streamable-http transport and omits command', () => {
    const summary = mappers.mapMcpSummary({ id: 'mcp-2', name: 'brave', transport: 'streamable-http', command: null, url: 'https://mcp.brave.com' } as any);
    expect(summary).toEqual({ id: 'mcp-2', name: 'brave', transport: McpTransport.STREAMABLE_HTTP, url: 'https://mcp.brave.com' });
    expect(summary).not.toHaveProperty('command');
  });
});

describe('WorkspaceToolsMappers.mapTriggerSummary', () => {
  it('maps every field, defaulting the type to FILE_WATCH when missing', () => {
    const summary = mappers.mapTriggerSummary({
      id: 'trigger-1',
      type: undefined,
      name: null,
      folderPath: '/tmp/watch',
      agencyId: 'agency-1',
      agentId: null,
      isActive: true,
      watchForAdditions: true,
      watchForModifications: false,
      filePattern: '*.md',
      cronExpression: null,
      timezone: null,
      conversationId: null,
      resumePrompt: null,
      runOnce: false,
    } as any);

    expect(summary).toEqual({
      id: 'trigger-1',
      type: TriggerType.FILE_WATCH,
      name: null,
      folderPath: '/tmp/watch',
      agencyId: 'agency-1',
      agentId: null,
      isActive: true,
      watchForAdditions: true,
      watchForModifications: false,
      filePattern: '*.md',
      cronExpression: null,
      timezone: null,
      conversationId: null,
      resumePrompt: null,
      runOnce: false,
    });
  });
});

describe('WorkspaceToolsMappers.mapTaskSummary', () => {
  it('maps task fields and defaults missing input/output to null', () => {
    const createdAt = new Date('2026-01-01T00:00:00Z');
    const summary = mappers.mapTaskSummary({
      id: 'task-1',
      type: 'agency',
      status: 'completed',
      agencyId: 'agency-1',
      input: undefined,
      output: undefined,
      createdAt,
    } as any);

    expect(summary).toEqual({
      id: 'task-1',
      type: 'agency',
      status: 'completed',
      agencyId: 'agency-1',
      title: null,
      dependsOnTaskId: null,
      input: null,
      output: null,
      createdAt,
    });
  });
});
