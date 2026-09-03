import { describe, expect, it } from 'bun:test';
import { resolveStreamingStatusPhrases } from '@/client/lilka/components/molecules/StreamingIndicator/streaming-status-phrases';

describe('resolveStreamingStatusPhrases', () => {
  it('uses the configured phrases and ignores blank lines', () => {
    expect(resolveStreamingStatusPhrases('reasoning', { reasoning: 'Investigando\n\n Validando ' })).toEqual(['Investigando', 'Validando']);
  });

  it('interpolates the current tool name', () => {
    expect(resolveStreamingStatusPhrases('tool-calling', { toolCalling: 'Consultando {tool}' }, 'search_files')).toEqual(['Consultando search_files']);
  });

  it('keeps at least one readable fallback per phase', () => {
    expect(resolveStreamingStatusPhrases('connecting', { connecting: '\n  \n' })).toEqual(['Preparando o contexto']);
  });
});
