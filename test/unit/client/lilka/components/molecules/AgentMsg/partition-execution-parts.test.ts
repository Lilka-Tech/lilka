import { describe, expect, it } from 'bun:test';
import type { AgentMsgPart } from '@/client/lilka/components/molecules/AgentMsg/AgentMsg.helpers';
import { coalesceActionSurfaceText, partitionExecutionParts, segmentExecutionParts } from '@/client/lilka/components/molecules/AgentMsg/ExecutionPresentation';

const text = (value: string): AgentMsgPart => ({ type: 'text', text: value });
const reasoning = (value = 'thinking'): AgentMsgPart => ({ type: 'reasoning', text: value });
const tool = (name: string, status: 'done' | 'error' = 'done'): AgentMsgPart => ({
  type: 'tool-call',
  toolCall: { name, input: '{}', status, out: status === 'error' ? '{"error":"boom"}' : '{}' },
});

describe('segmentExecutionParts', () => {
  it('keeps reasoning and tool calls in the activity dropdown after leading text', () => {
    const parts = [text('intro'), reasoning(), tool('shell', 'error'), text('final answer')];
    const segments = segmentExecutionParts(parts);
    expect(segments.map((segment) => segment.kind)).toEqual(['foreground', 'activity', 'foreground']);
    expect(segments[1]?.kind === 'activity' ? segments[1].parts.map((part) => part.type) : []).toEqual(['reasoning', 'tool-call']);
  });

  it('preserves chronological order when activity follows an opening response', () => {
    const parts = [text('intro'), reasoning(), tool('shell')];
    const segments = segmentExecutionParts(parts);
    expect(segments.map((segment) => segment.kind)).toEqual(['foreground', 'activity']);
  });

  it('groups consecutive activity parts even when sandwiched between responses', () => {
    const parts = [text('first'), reasoning(), tool('shell'), text('second')];
    const segments = segmentExecutionParts(parts);
    expect(segments.map((segment) => segment.kind)).toEqual(['foreground', 'activity', 'foreground']);
  });

  it('keeps a lone reasoning part in the foreground', () => {
    const parts = [text('intro'), reasoning('solo think'), text('final answer')];
    const segments = segmentExecutionParts(parts);
    expect(segments.map((segment) => segment.kind)).toEqual(['foreground', 'foreground', 'foreground']);
    expect(segments[1]?.kind === 'foreground' ? segments[1].part.type : null).toBe('reasoning');
  });

  it('keeps a lone tool call in the foreground when it does not require attention', () => {
    const parts = [tool('shell'), text('done')];
    const segments = segmentExecutionParts(parts);
    expect(segments.map((segment) => segment.kind)).toEqual(['foreground', 'foreground']);
    expect(segments[0]?.kind === 'foreground' ? segments[0].part.type : null).toBe('tool-call');
  });
});

describe('partitionExecutionParts', () => {
  it('keeps sequential reasoning and tool calls in the activity bucket', () => {
    const parts = [reasoning(), tool('shell', 'error'), tool('shell', 'error'), text('final answer')];
    const { activityParts, foregroundParts } = partitionExecutionParts(parts);
    expect(activityParts.map((part) => part.type)).toEqual(['reasoning', 'tool-call', 'tool-call']);
    expect(foregroundParts.map((part) => part.type)).toEqual(['text']);
  });

  it('keeps failed tools in the activity bucket when they are not awaiting attention', () => {
    const parts = [tool('task', 'error'), text('done')];
    const { activityParts, foregroundParts } = partitionExecutionParts(parts);
    expect(activityParts.map((part) => part.type)).toEqual(['tool-call']);
    expect(foregroundParts.map((part) => part.type)).toEqual(['text']);
  });
});

describe('Action Surface text continuity', () => {
  const surface = (): AgentMsgPart => ({
    type: 'activity',
    activity: { id: 'surface-1', kind: 'action-surface', status: 'done', payload: { phase: 'surface', at: '2026-10-03T00:00:00Z', detail: {} } },
  });

  it('joins exact text chunks across surface telemetry including whitespace and Markdown', () => {
    const parts = coalesceActionSurfaceText([text('Olá! T'), surface(), text('udo **certo'), text(' '), surface(), text('sim**.')]);
    expect(parts.filter((part) => part.type === 'text')).toEqual([text('Olá! Tudo **certo sim**.')]);
    expect(parts.map((part) => part.type)).toEqual(['activity', 'activity', 'text']);
  });

  it('preserves genuine tool order and separates text from different agents', () => {
    const parts = coalesceActionSurfaceText([text('Before'), surface(), tool('read_file'), text('After'), { ...text('Other'), agentName: 'Other' }]);
    expect(parts.map((part) => part.type)).toEqual(['activity', 'text', 'tool-call', 'text', 'text']);
    expect(parts.filter((part) => part.type === 'text').map((part) => part.text)).toEqual(['Before', 'After', 'Other']);
  });

  it('keeps failed surface events visible in their original position', () => {
    const failure = surface();
    if (failure.type === 'activity') failure.activity.status = 'error';
    expect(coalesceActionSurfaceText([text('Before'), failure, text('After')])).toEqual([text('Before'), failure, text('After')]);
  });
});
