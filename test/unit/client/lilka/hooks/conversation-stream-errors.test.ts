import { describe, expect, it } from 'bun:test';
import { formatStructuredInterruptionMessage } from '@/client/lilka/hooks/conversation-stream-errors';

describe('Structured generation errors', () => {
  it('preserves the actionable provider reason when fallback is exhausted', () => {
    const text = formatStructuredInterruptionMessage('fallback_exhausted', 'System message must be at the beginning.');
    expect(text).toContain('No configured provider');
    expect(text).toContain('System message must be at the beginning.');
  });
  it.each([undefined, '', '   ', '[object Object]'])('keeps the generic explanation for an unavailable legacy reason %s', (reason) => {
    expect(formatStructuredInterruptionMessage('fallback_exhausted', reason)).toBe('No configured provider could complete generation.');
  });
  it('preserves the timeout and restart explanations', () => {
    expect(formatStructuredInterruptionMessage('runtime_restart')).toContain('local service restarted');
    expect(formatStructuredInterruptionMessage('stream_idle_timeout', undefined, 'Local', 30000)).toContain('Local');
  });
  it('does not blame providers for an internal persistence failure', () => {
    const text = formatStructuredInterruptionMessage(
      'internal_error',
      'SQLITE_CONSTRAINT: UNIQUE constraint failed: trace_event_entity.traceId, trace_event_entity.sourceReference',
    );
    expect(text).not.toContain('No configured provider');
    expect(text).toContain('internal error');
    expect(text).toContain('SQLITE_CONSTRAINT');
  });
  it('reclassifies a legacy fallback_exhausted run whose message is a persistence failure', () => {
    const text = formatStructuredInterruptionMessage(
      'fallback_exhausted',
      'SQLITE_CONSTRAINT: UNIQUE constraint failed: trace_event_entity.traceId, trace_event_entity.sourceReference',
    );
    expect(text).not.toContain('No configured provider');
    expect(text).toContain('internal error');
  });
  it('keeps a generic internal-error explanation when no reason is provided', () => {
    const text = formatStructuredInterruptionMessage('internal_error');
    expect(text).toContain('internal error');
    expect(text).not.toContain('No configured provider');
  });
});
