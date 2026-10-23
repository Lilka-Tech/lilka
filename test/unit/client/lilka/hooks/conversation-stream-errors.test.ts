import { describe, expect, it } from 'bun:test';
import { formatStructuredInterruptionMessage, isAutoResumableInterruptionCode } from '@/client/lilka/hooks/conversation-stream-errors';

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
  it('reclassifies the TypeORM transaction-not-started failure surfaced while journaling a completed generation', () => {
    const text = formatStructuredInterruptionMessage(
      'fallback_exhausted',
      'Transaction is not started yet, start transaction before committing or rolling it back.',
    );
    expect(text).not.toContain('No configured provider');
    expect(text).toContain('internal error');
    expect(text).toContain('Transaction is not started yet');
  });
  it('keeps a generic internal-error explanation when no reason is provided', () => {
    const text = formatStructuredInterruptionMessage('internal_error');
    expect(text).toContain('internal error');
    expect(text).not.toContain('No configured provider');
  });
  it('surfaces a hook-configuration failure instead of blaming providers', () => {
    const text = formatStructuredInterruptionMessage('hook_configuration_error', 'HOOK_AGENT_NOT_FOUND');
    expect(text).not.toContain('No configured provider');
    expect(text.toLowerCase()).toContain('hook');
  });
});

describe('Auto-resumable interruption codes', () => {
  it('requires explicit resend after restart because prior effects may be uncertain', () => {
    expect(isAutoResumableInterruptionCode('runtime_restart')).toBe(false);
  });
  it.each([
    'internal_error',
    'fallback_exhausted',
    'hook_configuration_error',
    'stream_idle_timeout',
    'provider_connection_lost',
  ])('does not auto-resume the persistent/ambiguous code %s', (code) => {
    expect(isAutoResumableInterruptionCode(code)).toBe(false);
  });
  it.each([undefined, '', 'unknown_code'])('does not auto-resume an unknown or missing code %s', (code) => {
    expect(isAutoResumableInterruptionCode(code)).toBe(false);
  });
});
