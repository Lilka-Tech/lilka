import { describe, expect, it } from 'bun:test';
import { Window } from 'happy-dom';

if (typeof globalThis.HTMLElement === 'undefined') {
  const browser = new Window();
  Object.assign(globalThis, {
    window: browser,
    document: browser.document,
    HTMLElement: browser.HTMLElement,
    Node: browser.Node,
  });
}

import type { StepExecutionRecord, TaskExecutionMessageLike } from '@/client/lilka/features/console/views/AgenciesView/execution-helpers';

const { buildLineExecutionModel } = await import('@/client/lilka/features/task-workflow/utils/lineExecutionModel');

import type { LineStationDefinition } from '@/client/lilka/features/task-workflow/utils/lineExecutionModel';

const stations: LineStationDefinition[] = [
  { id: 's-plan', name: 'Architecture Plan', agentName: 'Architect' },
  { id: 's-impl', name: 'Implementation', agentName: 'Engineer' },
  { id: 's-review', name: 'Code Review', agentName: 'Reviewer' },
];

describe('lineExecutionModel', () => {
  it('interleaves station visits and formal send_task handoffs with forward vs return direction', () => {
    const records: StepExecutionRecord[] = [
      {
        visitId: 'v1',
        stepId: 's-plan',
        stepName: 'Architecture Plan',
        agentName: 'Architect',
        input: 'Build auth module',
        output: 'Plan ready',
        status: 'completed',
        attempt: 1,
        startedAt: '2026-12-15T10:00:00.000Z',
        completedAt: '2026-12-15T10:00:05.000Z',
      },
      {
        visitId: 'v2',
        stepId: 's-impl',
        stepName: 'Implementation',
        agentName: 'Engineer',
        input: 'Implement auth endpoints',
        output: 'Implemented v1',
        status: 'completed',
        attempt: 1,
        startedAt: '2026-12-15T10:00:06.000Z',
        completedAt: '2026-12-15T10:00:16.000Z',
      },
      {
        visitId: 'v3',
        stepId: 's-review',
        stepName: 'Code Review',
        agentName: 'Reviewer',
        input: 'Review PR changes',
        output: 'Missing rate limit check',
        status: 'completed',
        attempt: 1,
        startedAt: '2026-12-15T10:00:17.000Z',
        completedAt: '2026-12-15T10:00:22.000Z',
      },
      {
        visitId: 'v4',
        stepId: 's-impl',
        stepName: 'Implementation',
        agentName: 'Engineer',
        input: 'Add rate limit middleware',
        status: 'running',
        attempt: 2,
        startedAt: '2026-12-15T10:00:23.000Z',
      },
    ];

    const messages: TaskExecutionMessageLike[] = [
      {
        id: 'm1',
        role: 'assistant',
        stepId: 's-plan',
        createdAt: '2026-12-15T10:00:04.000Z',
        streamParts: [
          { type: 'reasoning', text: 'Designing contracts' },
          { type: 'text', text: 'Contracts defined.' },
          {
            type: 'tool-call',
            toolCallId: 'tc-h1',
            toolName: 'send_task',
            input: { targetStepId: 's-impl', instruction: 'Implement auth endpoints' },
          },
          { type: 'tool-result', toolCallId: 'tc-h1', toolName: 'send_task', output: { success: true } },
        ],
      },
      {
        id: 'm2',
        role: 'assistant',
        stepId: 's-review',
        createdAt: '2026-12-15T10:00:21.000Z',
        streamParts: [
          { type: 'text', text: 'Found a missing rate limit guard.' },
          {
            type: 'tool-call',
            toolCallId: 'tc-h2',
            toolName: 'send_task',
            input: { targetStepId: 's-impl', instruction: 'Add rate limit middleware' },
          },
          { type: 'tool-result', toolCallId: 'tc-h2', toolName: 'send_task', output: { success: true } },
        ],
      },
    ];

    const model = buildLineExecutionModel({ records, messages, stationDefinitions: stations });

    expect(model.totalPasses).toBe(4);
    expect(model.totalReturns).toBe(1);
    expect(model.activeStationName).toBe('Implementation');
    expect(model.activeVisitKey).toBe('visit:v4');

    const handoffs = model.entries.filter((e) => e.kind === 'handoff').map((e) => e.handoff);
    expect(handoffs.length).toBeGreaterThanOrEqual(2);

    const firstHandoff = handoffs.find((h) => h.fromStepId === 's-plan' && h.targetStepId === 's-impl');
    expect(firstHandoff?.direction).toBe('forward');

    const returnHandoff = handoffs.find((h) => h.fromStepId === 's-review' && h.targetStepId === 's-impl');
    expect(returnHandoff?.direction).toBe('return');
    expect(returnHandoff?.instruction).toBe('Add rate limit middleware');

    // Promoted send_task tool call should not duplicate inside the station's parts
    const firstStation = model.entries[0];
    expect(firstStation?.kind).toBe('station');
    if (firstStation?.kind === 'station') {
      expect(firstStation.visit.parts.some((p) => p.type === 'tool-call' && p.toolCall.name === 'send_task')).toBe(false);
      expect(firstStation.visit.parts.some((p) => p.type === 'reasoning')).toBe(true);
    }

    // Progress strip tracks return count on Implementation
    const implProgress = model.progress.find((item) => item.id === 's-impl');
    expect(implProgress?.visitsCount).toBe(2);
    expect(implProgress?.returnCount).toBe(1);
    expect(implProgress?.status).toBe('running');
  });

  it('groups parallel child records under their parent station visit', () => {
    const records: StepExecutionRecord[] = [
      {
        visitId: 'vp',
        stepId: 's-par',
        stepName: 'Parallel Build',
        input: 'Build both',
        status: 'completed',
        attempt: 1,
        startedAt: '2026-12-15T10:00:00.000Z',
        completedAt: '2026-12-15T10:00:10.000Z',
      },
      {
        visitId: 'vc1',
        stepId: 's-fe',
        parentStepId: 's-par',
        stepName: 'Frontend Track',
        agentName: 'FE Agent',
        input: 'Build UI',
        output: 'UI ready',
        status: 'completed',
        attempt: 1,
        startedAt: '2026-12-15T10:00:01.000Z',
        completedAt: '2026-12-15T10:00:08.000Z',
      },
      {
        visitId: 'vc2',
        stepId: 's-be',
        parentStepId: 's-par',
        stepName: 'Backend Track',
        agentName: 'BE Agent',
        input: 'Build API',
        output: 'API ready',
        status: 'completed',
        attempt: 1,
        startedAt: '2026-12-15T10:00:01.000Z',
        completedAt: '2026-12-15T10:00:09.000Z',
      },
    ];

    const model = buildLineExecutionModel({ records, messages: [] });
    expect(model.totalPasses).toBe(1);
    const stationEntry = model.entries[0];
    expect(stationEntry?.kind).toBe('station');
    if (stationEntry?.kind === 'station') {
      expect(stationEntry.visit.parallelTracks).toHaveLength(2);
      expect(stationEntry.visit.parallelTracks[0]?.stationName).toBe('Frontend Track');
      expect(stationEntry.visit.parallelTracks[1]?.stationName).toBe('Backend Track');
    }
  });

  it('orders stations topologically from entryStepId and excludes terminal pseudo-steps from progress pills', () => {
    const unorderedDefs: LineStationDefinition[] = [
      { id: 's-release', name: 'Release Summary', allowedNextStepIds: ['s-final', 's-fail'] },
      { id: 's-fe', name: 'Frontend Track', parentId: 's-parallel' },
      { id: 's-parallel', name: 'Parallel Implementation', allowedNextStepIds: ['s-gate'] },
      { id: 's-final', name: 'Completed', stepKind: 'final' },
      { id: 's-fail', name: 'Failed', stepKind: 'fail' },
      { id: 's-gate', name: 'Security & QA Sub-Line Gate', stepKind: 'quality_gate', allowedNextStepIds: ['s-release'] },
      { id: 's-be', name: 'Backend Track', parentId: 's-parallel' },
      { id: 's-arch', name: 'Architecture Plan', allowedNextStepIds: ['s-parallel', 's-fail'] },
    ];

    const model = buildLineExecutionModel({
      task: {
        id: 't-summary',
        status: 'completed',
        input: 'Deliver feature',
        output: 'All done',
        createdAt: '2026-12-15T10:00:00.000Z',
      },
      records: [],
      messages: [],
      stationDefinitions: unorderedDefs,
      entryStepId: 's-arch',
    });

    expect(model.progress.map((item) => item.name)).toEqual(['Architecture Plan', 'Parallel Implementation', 'Security & QA Sub-Line Gate', 'Release Summary']);
    expect(model.progress.every((item) => item.status === 'done')).toBe(true);
  });

  it('nests Sub-Line executions inside their wrapper station and places all send_task handoffs strictly inline', () => {
    const defs: LineStationDefinition[] = [
      { id: 's-arch', name: 'Architecture Plan', agentName: 'Architect', allowedNextStepIds: ['s-par'] },
      { id: 's-par', name: 'Parallel Implementation', allowedNextStepIds: ['s-gate'] },
      { id: 's-fe', name: 'Frontend Track', agentName: 'Frontend Engineer', parentId: 's-par' },
      { id: 's-be', name: 'Backend Track', agentName: 'Backend Engineer', parentId: 's-par' },
      { id: 's-gate', name: 'Security & QA Sub-Line Gate', stepKind: 'quality_gate', allowedNextStepIds: ['s-rel'] },
      { id: 's-rel', name: 'Release Summary', agentName: 'Architect', allowedNextStepIds: ['s-final'] },
      { id: 's-final', name: 'Completed', stepKind: 'final' },
    ];

    const records: StepExecutionRecord[] = [
      {
        visitId: 'v-arch',
        stepId: 's-arch',
        stepName: 'Architecture Plan',
        agentName: 'Architect',
        input: '',
        output: 'Plan done',
        status: 'completed',
        attempt: 1,
        startedAt: '2026-12-15T10:00:00.000Z',
        completedAt: '2026-12-15T10:00:10.000Z',
      },
      {
        visitId: 'v-par',
        stepId: 's-par',
        stepName: 'Parallel Implementation',
        input: '',
        output: '',
        status: 'completed',
        attempt: 1,
        startedAt: '2026-12-15T10:00:11.000Z',
        completedAt: '2026-12-15T10:00:30.000Z',
      },
      {
        visitId: 'v-fe',
        stepId: 's-fe',
        parentStepId: 's-par',
        stepName: 'Frontend Track',
        agentName: 'Frontend Engineer',
        input: '',
        output: 'UI ready',
        status: 'completed',
        attempt: 1,
        startedAt: '2026-12-15T10:00:12.000Z',
        completedAt: '2026-12-15T10:00:25.000Z',
      },
      {
        visitId: 'v-be',
        stepId: 's-be',
        parentStepId: 's-par',
        stepName: 'Backend Track',
        agentName: 'Backend Engineer',
        input: '',
        output: 'API ready',
        status: 'completed',
        attempt: 1,
        startedAt: '2026-12-15T10:00:12.000Z',
        completedAt: '2026-12-15T10:00:29.000Z',
      },
      {
        visitId: 'v-gate',
        stepId: 's-gate',
        stepName: 'Security & QA Sub-Line Gate',
        input: '',
        output: 'Approved',
        status: 'completed',
        attempt: 1,
        startedAt: '2026-12-15T10:00:31.000Z',
        completedAt: '2026-12-15T10:00:50.000Z',
      },
      {
        visitId: 'v-sec',
        stepId: 'sub-sec',
        stepName: 'Security Audit',
        agentName: 'Security Auditor',
        invocationPath: [
          {
            agencyId: 'subline-1',
            agencyName: 'Security & QA Sub-Line',
            wrapperStepId: 's-gate',
            wrapperStepName: 'Security & QA Sub-Line Gate',
            wrapperVisitId: 'v-gate',
            wrapperAttempt: 1,
          },
        ],
        input: '',
        output: 'Vault OK',
        status: 'completed',
        attempt: 1,
        startedAt: '2026-12-15T10:00:32.000Z',
        completedAt: '2026-12-15T10:00:40.000Z',
      },
      {
        visitId: 'v-qa',
        stepId: 'sub-qa',
        stepName: 'QA Sign-off',
        agentName: 'QA Reviewer',
        invocationPath: [
          {
            agencyId: 'subline-1',
            agencyName: 'Security & QA Sub-Line',
            wrapperStepId: 's-gate',
            wrapperStepName: 'Security & QA Sub-Line Gate',
            wrapperVisitId: 'v-gate',
            wrapperAttempt: 1,
          },
        ],
        input: '',
        output: 'Tests OK',
        status: 'completed',
        attempt: 1,
        startedAt: '2026-12-15T10:00:41.000Z',
        completedAt: '2026-12-15T10:00:49.000Z',
      },
      {
        visitId: 'v-rel',
        stepId: 's-rel',
        stepName: 'Release Summary',
        agentName: 'Architect',
        input: '',
        output: 'Shipped',
        status: 'completed',
        attempt: 1,
        startedAt: '2026-12-15T10:00:51.000Z',
        completedAt: '2026-12-15T10:01:00.000Z',
      },
    ];

    const messages: TaskExecutionMessageLike[] = [
      {
        id: 'm-arch',
        role: 'assistant',
        stepId: 's-arch',
        createdAt: '2026-12-15T10:00:09.000Z',
        streamParts: [
          { type: 'text', text: 'Plan ready' },
          { type: 'tool-call', toolCallId: 'h1', toolName: 'send_task', input: { targetStepId: 's-par', instruction: 'Run parallel tracks' } },
          { type: 'tool-result', toolCallId: 'h1', toolName: 'send_task', output: { success: true } },
        ],
      },
      {
        id: 'm-be',
        role: 'assistant',
        stepId: 's-be',
        createdAt: '2026-12-15T10:00:28.000Z',
        streamParts: [
          { type: 'text', text: 'API done' },
          { type: 'tool-call', toolCallId: 'h2', toolName: 'send_task', input: { targetStepId: 's-gate', instruction: 'Run Security & QA Sub-Line' } },
          { type: 'tool-result', toolCallId: 'h2', toolName: 'send_task', output: { success: true } },
        ],
      },
      {
        id: 'm-sec',
        role: 'assistant',
        stepId: 'sub-sec',
        createdAt: '2026-12-15T10:00:39.000Z',
        streamParts: [
          { type: 'text', text: 'Security OK' },
          { type: 'tool-call', toolCallId: 'h-sub', toolName: 'send_task', input: { targetStepId: 'sub-qa', instruction: 'Proceed to QA' } },
          { type: 'tool-result', toolCallId: 'h-sub', toolName: 'send_task', output: { success: true } },
        ],
      },
      {
        id: 'm-qa',
        role: 'assistant',
        stepId: 'sub-qa',
        createdAt: '2026-12-15T10:00:48.000Z',
        streamParts: [
          { type: 'text', text: 'QA OK' },
          { type: 'tool-call', toolCallId: 'h3', toolName: 'send_task', input: { targetStepId: 's-rel', instruction: 'Ready for release' } },
          { type: 'tool-result', toolCallId: 'h3', toolName: 'send_task', output: { success: true } },
        ],
      },
      {
        id: 'm-rel',
        role: 'assistant',
        stepId: 's-rel',
        createdAt: '2026-12-15T10:00:59.000Z',
        streamParts: [
          { type: 'text', text: 'Release complete' },
          { type: 'tool-call', toolCallId: 'h4', toolName: 'send_task', input: { targetStepId: 's-final', instruction: 'concluído' } },
          { type: 'tool-result', toolCallId: 'h4', toolName: 'send_task', output: { success: true } },
        ],
      },
    ];

    const model = buildLineExecutionModel({ records, messages, stationDefinitions: defs, entryStepId: 's-arch' });

    // Entries strictly alternate: station → handoff → station → handoff → station → handoff → station → terminal handoff
    expect(model.entries.map((entry) => entry.kind)).toEqual(['station', 'handoff', 'station', 'handoff', 'station', 'handoff', 'station', 'handoff']);

    // Check Parallel station has 2 independent tracks and handoff carries both agents
    const parEntry = model.entries[2];
    expect(parEntry?.kind).toBe('station');
    if (parEntry?.kind === 'station') {
      expect(parEntry.visit.parallelTracks).toHaveLength(2);
      expect(parEntry.visit.agentName).toBeNull();
    }
    const parHandoff = model.entries[3];
    expect(parHandoff?.kind).toBe('handoff');
    if (parHandoff?.kind === 'handoff') {
      expect(parHandoff.handoff.fromStationName).toBe('Parallel Implementation');
      expect(parHandoff.handoff.toStationName).toBe('Security & QA Sub-Line Gate');
      expect(parHandoff.handoff.fromAgentName).toBe('Frontend Engineer + Backend Engineer');
    }

    // Check Sub-Line wrapper nests Security Audit → inner handoff → QA Sign-off
    const gateEntry = model.entries[4];
    expect(gateEntry?.kind).toBe('station');
    if (gateEntry?.kind === 'station') {
      expect(gateEntry.visit.subLine?.lineName).toBe('Security & QA Sub-Line');
      expect(gateEntry.visit.subLine?.stationCount).toBe(2);
      expect(gateEntry.visit.subLine?.entries.map((e) => e.kind)).toEqual(['station', 'handoff', 'station']);
    }

    // Check terminal handoff resolves to "Concluído" with terminal direction
    const finalHandoff = model.entries[7];
    expect(finalHandoff?.kind).toBe('handoff');
    if (finalHandoff?.kind === 'handoff') {
      expect(finalHandoff.handoff.fromStationName).toBe('Release Summary');
      expect(finalHandoff.handoff.toStationName).toBe('Concluído');
      expect(finalHandoff.handoff.direction).toBe('terminal');
    }
  });

  it('keeps prior stations done when synthesizing failed tasks, preserves comments on imported visits, and prefers structured observations over mid-turn narration', () => {
    const defs: LineStationDefinition[] = [
      { id: 'plan', name: 'Planejador', agentName: 'EnginePlanner', allowedNextStepIds: ['impl'] },
      { id: 'impl', name: 'Implementador', agentName: 'EngineImplementer', allowedNextStepIds: ['eval'] },
      { id: 'eval', name: 'Avaliador', agentName: 'EngineEvaluator', allowedNextStepIds: [] },
    ];
    const messages: TaskExecutionMessageLike[] = [
      { id: 'm1', role: 'assistant', stepId: 'plan', createdAt: '2026-12-27T18:02:00.000Z', content: 'Plan I20 ready' },
      { id: 'm2', role: 'assistant', stepId: 'impl', createdAt: '2026-12-27T18:06:00.000Z', content: 'Edit applied' },
      { id: 'm3', role: 'assistant', stepId: 'eval', createdAt: '2026-12-27T18:12:00.000Z', content: 'Failed to route' },
    ];
    const comments = [
      {
        id: 'c1',
        stepId: 'eval',
        attempt: 1,
        authorType: 'agent',
        body: 'I20 verdict: REJECTED',
        createdAt: '2026-12-27T18:15:00.000Z',
        executionScope: { agencyId: null, stepVisitId: 'real-visit-id', invocationPath: [] },
      },
    ];

    const model = buildLineExecutionModel({
      task: { id: 't1', status: 'failed' } as any,
      records: [],
      messages,
      comments,
      stationDefinitions: defs,
      entryStepId: 'plan',
    });

    const visits = model.entries.filter((e) => e.kind === 'station').map((e) => e.visit);
    expect(visits.map((v) => v.status)).toEqual(['done', 'done', 'error']);
    expect(visits[2]?.comments.map((c) => c.id)).toEqual(['c1']);

    // Structured observations / validation feedback beat raw intermediate narration in previewText
    const withRealRecords = buildLineExecutionModel({
      records: [
        {
          visitId: 'v1',
          stepId: 'impl',
          stepName: 'Implementador',
          agentName: 'EngineImplementer',
          input: 'Plan I20',
          output: 'Let me call send_task directly:',
          observations: 'Applied decodeSpin gating in q4_serve (qwen4_moe.m:237-251)',
          status: 'completed',
          attempt: 1,
          startedAt: '2026-12-27T18:06:00.000Z',
          completedAt: '2026-12-27T18:09:00.000Z',
        },
      ],
      messages: [
        {
          id: 'm-impl',
          role: 'assistant',
          stepId: 'impl',
          createdAt: '2026-12-27T18:09:00.000Z',
          streamParts: [{ type: 'text', text: 'The send_task tool is not available inside execute_tools. Let me call it directly:' }],
        },
      ],
      stationDefinitions: defs,
    });
    const implVisit = withRealRecords.entries[0];
    expect(implVisit?.kind).toBe('station');
    if (implVisit?.kind === 'station') {
      expect(implVisit.visit.previewText).toContain('Applied decodeSpin gating in q4_serve');
    }

    // Comments whose executionScope.stepVisitId does not match any known visitId still attach inline by stepId + attempt
    const withMismatchedVisitComment = buildLineExecutionModel({
      records: [
        {
          visitId: 'visit-record-1',
          stepId: 'eval',
          stepName: 'Avaliador',
          agentName: 'EngineEvaluator',
          input: '',
          output: 'Verdict: REJECTED',
          status: 'completed',
          attempt: 1,
          startedAt: '2026-12-27T23:24:30.000Z',
          completedAt: '2026-12-27T23:25:23.000Z',
        },
      ],
      messages: [],
      comments: [
        {
          id: 'c-eval',
          stepId: 'eval',
          attempt: 1,
          authorType: 'agent',
          authorName: 'agent',
          body: 'I26 REJECTED (-0.42%)',
          createdAt: '2026-12-27T23:27:15.000Z',
          executionScope: { agencyId: null, stepVisitId: 'different-visit-id', invocationPath: [] },
        },
      ],
      stationDefinitions: defs,
    });
    const evalEntry = withMismatchedVisitComment.entries[0];
    expect(evalEntry?.kind).toBe('station');
    if (evalEntry?.kind === 'station') {
      expect(evalEntry.visit.comments.map((c) => c.id)).toEqual(['c-eval']);
    }
  });
});
