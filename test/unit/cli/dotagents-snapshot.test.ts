import { describe, expect, it } from 'bun:test';
import { buildSelfAuthoringSummary, type DotAgentsSnapshotDiff } from '@/cli/utils/dotagents-snapshot';
import type { TraceEventEntity } from '@/server/lilka/messages/journal/domain/entities/trace-event.entity';
import { normalizeInputPayload } from '../../benchmarks/analyze';

function makeEvent(overrides: Partial<TraceEventEntity>): TraceEventEntity {
  return {
    id: 'evt-1',
    traceId: 'trace-1',
    sequence: 1,
    type: 'tool.call.completed',
    occurredAt: new Date('2026-12-22T01:00:00Z'),
    payload: {},
    ...overrides,
  } as TraceEventEntity;
}

const EMPTY_DIFF: DotAgentsSnapshotDiff = {
  created: [],
  modified: [],
  createdEntries: [],
};

describe('buildSelfAuthoringSummary control-plane observability', () => {
  it('records agents, lines, stations, skills, and invoked line tasks from direct and execute_tool events', () => {
    const events: TraceEventEntity[] = [
      makeEvent({
        sequence: 1,
        type: 'tool.call.started',
        toolCallId: 'c1',
        payload: { toolName: 'execute_tool', input: { name: 'create_agent', args: { name: 'TaxImplementer' } } },
      }),
      makeEvent({
        sequence: 2,
        type: 'tool.call.completed',
        toolCallId: 'c1',
        payload: { toolName: 'execute_tool', output: { id: 'agent-1', name: 'TaxImplementer' } },
      }),
      makeEvent({
        sequence: 3,
        type: 'tool.call.completed',
        toolCallId: 'c2',
        payload: { toolName: 'update_agent', input: { id: 'agent-1', name: 'TaxImplementer' }, output: { id: 'agent-1', name: 'TaxImplementer' } },
      }),
      makeEvent({
        sequence: 4,
        type: 'tool.call.started',
        toolCallId: 'c3',
        payload: { toolName: 'execute_tool', input: { name: 'create_line', args: { name: 'TaxReviewLine' } } },
      }),
      makeEvent({
        sequence: 5,
        type: 'tool.call.completed',
        toolCallId: 'c3',
        payload: { toolName: 'execute_tool', output: { id: 'line-1', name: 'TaxReviewLine' } },
      }),
      makeEvent({
        sequence: 6,
        type: 'tool.call.completed',
        toolCallId: 'c4',
        payload: { toolName: 'create_station', input: { lineId: 'line-1', name: 'CorrectnessGate' }, output: { id: 'st-1', name: 'CorrectnessGate' } },
      }),
      makeEvent({
        sequence: 7,
        type: 'tool.call.completed',
        toolCallId: 'c5',
        payload: { toolName: 'create_skill', input: { name: 'tax-checklist' }, output: { id: 'sk-1', name: 'tax-checklist' } },
      }),
      makeEvent({
        sequence: 8,
        type: 'tool.call.started',
        toolCallId: 'c6',
        payload: { toolName: 'execute_tool', input: { name: 'create_task', args: { type: 'agency', lineId: 'line-1', input: 'Run tax line' } } },
      }),
      makeEvent({
        sequence: 9,
        type: 'tool.call.completed',
        toolCallId: 'c6',
        payload: { toolName: 'execute_tool', output: { taskId: 'task-1', lineId: 'line-1' } },
      }),
      // Failed tool call output must be ignored
      makeEvent({
        sequence: 10,
        type: 'tool.call.started',
        toolCallId: 'c7',
        payload: { toolName: 'execute_tool', input: { name: 'create_agent', args: { name: 'BrokenAgent' } } },
      }),
      makeEvent({
        sequence: 11,
        type: 'tool.call.completed',
        toolCallId: 'c7',
        payload: { toolName: 'execute_tool', output: { ok: false, error: 'Unknown tool permission' } },
      }),
    ];

    const summary = buildSelfAuthoringSummary(EMPTY_DIFF, events);
    expect(summary.created).toEqual([
      { kind: 'agent', path: 'db:agent/TaxImplementer' },
      { kind: 'line', path: 'db:line/TaxReviewLine' },
      { kind: 'skill', path: 'db:skill/tax-checklist' },
    ]);
    expect(summary.modified).toEqual([{ kind: 'line', path: 'db:line/TaxReviewLine/station/CorrectnessGate' }]);
    expect(summary.invokedCreatedTools).toContain('line:TaxReviewLine');
    expect(summary.created.some((item) => item.path.includes('BrokenAgent'))).toBe(false);

    // Verify 100% schema compatibility with test/benchmarks/analyze.ts
    const normalized = normalizeInputPayload({
      schemaVersion: 1,
      kind: 'chat',
      status: 'completed',
      exitCode: 0,
      summary: { inputTokens: 100, outputTokens: 20, durationMs: 500 },
      selfAuthoring: summary,
    });
    expect(normalized).toHaveLength(1);
    expect(normalized[0]?.artifactsCreated).toBe(3);
    expect(normalized[0]?.artifactsModified).toBe(1);
    expect(normalized[0]?.artifactsInvoked).toBe(1);
  });

  it('deduplicates control-plane creations when matching .agents/ files already exist in snapshot diff', () => {
    const diff: DotAgentsSnapshotDiff = {
      created: [{ kind: 'agent', path: '.agents/agents/tax-implementer/agent.md' }],
      modified: [],
      createdEntries: [{ kind: 'agent', path: '.agents/agents/tax-implementer/agent.md', hash: 'abc', content: null }],
    };
    const events: TraceEventEntity[] = [
      makeEvent({
        sequence: 1,
        type: 'tool.call.completed',
        payload: { toolName: 'create_agent', input: { name: 'Tax Implementer' }, output: { id: 'a1', name: 'Tax Implementer' } },
      }),
    ];

    const summary = buildSelfAuthoringSummary(diff, events);
    expect(summary.created).toEqual([{ kind: 'agent', path: '.agents/agents/tax-implementer/agent.md' }]);
  });

  it('extracts control-plane resources created inside successful Code Mode execute calls', () => {
    const code = `
      const impl = await tools.create_agent({ name: 'CodeModeImpl', description: 'Impl' });
      const line = await tools.create_line({ name: 'CodeModeLine', description: 'Line' });
      await tools.create_parallel_station({ lineId: line.id, name: 'Reviewers' });
      await tools.create_task({ type: 'agency', agencyId: line.id, input: 'go' });
      return { lineId: line.id };
    `;
    const events: TraceEventEntity[] = [
      makeEvent({
        sequence: 1,
        type: 'tool.call.started',
        toolCallId: 'exec-1',
        payload: { toolName: 'execute', input: { code } },
      }),
      makeEvent({
        sequence: 2,
        type: 'tool.call.completed',
        toolCallId: 'exec-1',
        payload: { toolName: 'execute', output: { lineId: 'line-cm-1' } },
      }),
    ];

    const summary = buildSelfAuthoringSummary(EMPTY_DIFF, events);
    expect(summary.created).toEqual([
      { kind: 'agent', path: 'db:agent/CodeModeImpl' },
      { kind: 'line', path: 'db:line/CodeModeLine' },
    ]);
    expect(summary.modified).toEqual([{ kind: 'line', path: 'db:line/station/Reviewers' }]);
    expect(summary.invokedCreatedTools).toEqual(['line:line-cm-1']);
  });

  it('records blocking create_task Line invocations via execute_tool for Cross-Task Reuse telemetry', () => {
    const events: TraceEventEntity[] = [
      makeEvent({
        sequence: 1,
        type: 'tool.call.completed',
        payload: {
          toolName: 'execute_tool',
          input: { name: 'create_task', args: { lineId: 'FeatureDeliveryLine', input: 'Implement H2' } },
          output: { success: true, entity: 'line_run', taskId: 'task-9', lineId: 'line-uuid-9', status: 'completed' },
        },
      }),
    ];

    const summary = buildSelfAuthoringSummary(EMPTY_DIFF, events);
    expect(summary.invokedCreatedTools).toEqual(['line:line-uuid-9']);
  });

  it('records invocations of already-existing project Lines via direct, execute_tool, and Code Mode create_task calls', () => {
    const codeWithBraces = `
      const task = await tools.create_task({
        type: 'agency',
        input: 'Handle {braces} inside prompt text',
        lineId: 'existing-line-cm',
      });
      return { taskId: task.id };
    `;
    const dynamicCode = `
      const task = await tools.create_task({ type: 'agency', lineId: picked.id, input: 'run' });
      return { taskId: task.id };
    `;
    const events: TraceEventEntity[] = [
      makeEvent({
        sequence: 1,
        type: 'tool.call.started',
        toolCallId: 'direct-1',
        payload: { toolName: 'create_task', input: { type: 'agency', lineId: 'existing-line-direct', input: 'task 2' } },
      }),
      makeEvent({
        sequence: 2,
        type: 'tool.call.completed',
        toolCallId: 'direct-1',
        payload: { toolName: 'create_task', output: { success: true, entity: 'task', action: 'created', id: 'task-direct-1' } },
      }),
      makeEvent({
        sequence: 3,
        type: 'tool.call.started',
        toolCallId: 'proxy-1',
        payload: { toolName: 'execute_tool', input: { name: 'create_task', args: { type: 'agency', agencyId: 'existing-line-proxy', input: 'task 3' } } },
      }),
      makeEvent({
        sequence: 4,
        type: 'tool.call.completed',
        toolCallId: 'proxy-1',
        payload: { toolName: 'execute_tool', output: { success: true, entity: 'task', action: 'created', id: 'task-proxy-1' } },
      }),
      makeEvent({
        sequence: 5,
        type: 'tool.call.started',
        toolCallId: 'cm-1',
        payload: { toolName: 'execute', input: { code: codeWithBraces } },
      }),
      makeEvent({
        sequence: 6,
        type: 'tool.call.completed',
        toolCallId: 'cm-1',
        payload: { toolName: 'execute', output: { taskId: 'task-cm-1' } },
      }),
      makeEvent({
        sequence: 7,
        type: 'tool.call.started',
        toolCallId: 'cm-2',
        payload: { toolName: 'execute', input: { code: dynamicCode } },
      }),
      makeEvent({
        sequence: 8,
        type: 'tool.call.completed',
        toolCallId: 'cm-2',
        payload: { toolName: 'execute', output: { taskId: 'task-cm-2' } },
      }),
    ];

    const summary = buildSelfAuthoringSummary(EMPTY_DIFF, events, [{ agencyId: 'existing-line-dynamic' }]);
    expect(summary.created).toEqual([]);
    expect(summary.invokedCreatedTools).toEqual([
      'line:existing-line-direct',
      'line:existing-line-proxy',
      'line:existing-line-cm',
      'line:existing-line-dynamic',
    ]);
  });

  it('supports execute_tools in single-tool mode and code_mode: true, including create_line_workflow and created .agents/tools/', () => {
    const diff: DotAgentsSnapshotDiff = {
      created: [{ kind: 'tool', path: '.agents/tools/local/tax_check.ts' }],
      modified: [],
      createdEntries: [
        {
          kind: 'tool',
          path: '.agents/tools/local/tax_check.ts',
          hash: 'h1',
          content: `export default defineTool({ name: 'tax_check' });`,
        },
      ],
    };
    const codeModeWorkflow = `
      const wf = await tools.create_line_workflow({
        name: 'OneShotLine',
        agents: [{ name: 'SpecCoder' }, { name: 'SpecReviewer' }],
        stations: [{ name: 'Implement' }, { name: 'Review' }],
      });
      await tools.tax_check({ scope: 'all' });
      return { lineId: wf.lineId };
    `;
    const events: TraceEventEntity[] = [
      // Single-tool execute_tools creating a composite line workflow
      makeEvent({
        sequence: 1,
        type: 'tool.call.started',
        toolCallId: 'wf-1',
        payload: {
          toolName: 'execute_tools',
          input: {
            name: 'create_line_workflow',
            args: {
              name: 'CompositeDeliveryLine',
              stations: [
                { name: 'Build', agent: { name: 'BuilderAgent' } },
                { name: 'Verify', agent: { name: 'VerifierAgent' } },
              ],
            },
          },
        },
      }),
      makeEvent({
        sequence: 2,
        type: 'tool.call.completed',
        toolCallId: 'wf-1',
        payload: {
          toolName: 'execute_tools',
          output: {
            lineId: 'line-wf-1',
            name: 'CompositeDeliveryLine',
            agents: [
              { id: 'a-1', name: 'BuilderAgent' },
              { id: 'a-2', name: 'VerifierAgent' },
            ],
            stations: [
              { id: 's-1', name: 'Build' },
              { id: 's-2', name: 'Verify' },
            ],
          },
        },
      }),
      // Single-tool execute_tools running that Line
      makeEvent({
        sequence: 3,
        type: 'tool.call.started',
        toolCallId: 'run-1',
        payload: {
          toolName: 'execute_tools',
          input: { name: 'create_task', args: { lineId: 'line-wf-1', input: 'Ship feature' } },
        },
      }),
      makeEvent({
        sequence: 4,
        type: 'tool.call.completed',
        toolCallId: 'run-1',
        payload: {
          toolName: 'execute_tools',
          output: { success: true, lineId: 'line-wf-1', taskId: 'task-wf-1' },
        },
      }),
      // Code-mode execute_tools creating another Line workflow and calling a created .agents/tools/ tool
      makeEvent({
        sequence: 5,
        type: 'tool.call.started',
        toolCallId: 'cm-wf-1',
        payload: {
          toolName: 'execute_tools',
          input: { code_mode: true, code: codeModeWorkflow },
        },
      }),
      makeEvent({
        sequence: 6,
        type: 'tool.call.completed',
        toolCallId: 'cm-wf-1',
        payload: {
          toolName: 'execute_tools',
          output: { lineId: 'line-oneshot-1' },
        },
      }),
    ];

    const summary = buildSelfAuthoringSummary(diff, events);
    expect(summary.created).toEqual([
      { kind: 'tool', path: '.agents/tools/local/tax_check.ts' },
      { kind: 'agent', path: 'db:agent/BuilderAgent' },
      { kind: 'agent', path: 'db:agent/SpecCoder' },
      { kind: 'agent', path: 'db:agent/SpecReviewer' },
      { kind: 'agent', path: 'db:agent/VerifierAgent' },
      { kind: 'line', path: 'db:line/CompositeDeliveryLine' },
      { kind: 'line', path: 'db:line/OneShotLine' },
    ]);
    expect(summary.modified).toEqual([
      { kind: 'line', path: 'db:line/CompositeDeliveryLine/station/Build' },
      { kind: 'line', path: 'db:line/CompositeDeliveryLine/station/Verify' },
      { kind: 'line', path: 'db:line/OneShotLine/station/Implement' },
      { kind: 'line', path: 'db:line/OneShotLine/station/Review' },
    ]);
    expect(summary.invokedCreatedTools).toContain('line:CompositeDeliveryLine');
    expect(summary.invokedCreatedTools).toContain('tax_check');
  });
});
