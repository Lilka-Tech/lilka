import { describe, expect, it } from 'bun:test';
import type { AgentMsgToolCall } from '@/client/lilka/components/molecules/AgentMsg/AgentMsg.helpers';
import { buildProtectedToolCallModel, formatToolDuration, resolveToolUiState } from '@/client/lilka/components/molecules/AgentMsg/agent-ui.adapter';

describe('agent-ui.adapter', () => {
  it('maps every AgentMsgToolCall lifecycle state into ToolUiState', () => {
    expect(resolveToolUiState({ name: 'read_file', input: '' }, null)).toBe('input-streaming');
    expect(resolveToolUiState({ name: 'read_file', input: '{"path":"a.ts"}' }, null)).toBe('input-available');
    expect(resolveToolUiState({ name: 'shell', input: '{}', awaitingConfirmation: true }, null)).toBe('approval-requested');
    expect(resolveToolUiState({ name: 'read_file', input: '{}', out: 'ok', status: 'done' }, null)).toBe('output-available');
    expect(resolveToolUiState({ name: 'shell', input: '{}', status: 'denied' }, 'Denied')).toBe('output-denied');
    expect(resolveToolUiState({ name: 'shell', input: '{}', status: 'error' }, 'Boom')).toBe('output-error');
  });

  it('redacts inherited secrets across name, input, output and errorMessage', () => {
    const secret = 'sk-test-super-secret-value-99999';
    const raw: AgentMsgToolCall = {
      id: 'tc-1',
      name: `call_api_${secret}`,
      input: JSON.stringify({ apiKey: secret, endpoint: '/v1/run' }),
      out: JSON.stringify({ error: `Unauthorized for ${secret}` }),
      status: 'error',
      errorMessage: `Token ${secret} rejected`,
      startedAt: '2026-12-15T10:00:00.000Z',
      completedAt: '2026-12-15T10:00:02.350Z',
    };

    const model = buildProtectedToolCallModel(raw, [secret]);

    expect(model.uiState).toBe('output-error');
    expect(model.durationLabel).toBe('2.4s');
    expect(model.toolCall.name).not.toContain(secret);
    expect(model.toolCall.input).not.toContain(secret);
    expect(model.toolCall.out).not.toContain(secret);
    expect(model.errorSummary).not.toContain(secret);
  });

  it('formats sub-second and multi-second durations cleanly', () => {
    expect(formatToolDuration('2026-12-15T10:00:00.000Z', '2026-12-15T10:00:00.420Z')).toBe('420ms');
    expect(formatToolDuration('2026-12-15T10:00:00.000Z', '2026-12-15T10:00:03.250Z')).toBe('3.3s');
    expect(formatToolDuration(undefined, '2026-12-15T10:00:03.250Z')).toBeNull();
  });
});
