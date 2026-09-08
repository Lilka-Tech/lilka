import { describe, expect, it } from 'bun:test';
import { formatStructuredInterruptionMessage } from '@/client/lilka/hooks/conversation-stream-errors';

describe('Structured generation errors', () => {
  it('preserves the actionable provider reason when fallback is exhausted', () => {
    const text = formatStructuredInterruptionMessage('fallback_exhausted', 'System message must be at the beginning.');
    expect(text).toContain('Nenhum provider configurado');
    expect(text).toContain('System message must be at the beginning.');
  });
  it.each([undefined, '', '   ', '[object Object]'])('keeps the generic explanation for an unavailable legacy reason %s', (reason) => {
    expect(formatStructuredInterruptionMessage('fallback_exhausted', reason)).toBe('Nenhum provider configurado conseguiu concluir a geração.');
  });
  it('preserves the timeout and restart explanations', () => {
    expect(formatStructuredInterruptionMessage('runtime_restart')).toContain('serviço local reiniciou');
    expect(formatStructuredInterruptionMessage('stream_idle_timeout', undefined, 'Local', 30000)).toContain('Local ficou 30 segundos');
  });
});
