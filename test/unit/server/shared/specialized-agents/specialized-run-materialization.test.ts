import { describe, expect, it } from 'bun:test';
import { applySpecializedMaterializationToGeneration } from '@/server/shared/specialized-agents/specialized-run-materialization';

const compressionProfile = {
  version: 1,
  outputContract: { id: 'context-compression', version: 1 },
  response: { source: { kind: 'assistant.content' }, decode: 'json', data: { op: 'path', path: '/' } },
} as const;

describe('applySpecializedMaterializationToGeneration', () => {
  it('skips child hook runs and materializes main conversation output', () => {
    const raw = JSON.stringify({ summary: 'Facts retained.' });
    const generation = { text: raw, streamParts: [{ type: 'text-delta' as const, text: raw }] };

    applySpecializedMaterializationToGeneration({
      ioProfile: compressionProfile,
      lifecycleTrigger: 'child',
      generationRunId: 'run-child',
      userPrompt: 'prompt',
      generation,
    });
    expect(generation.text).toBe(raw);

    applySpecializedMaterializationToGeneration({
      ioProfile: compressionProfile,
      generationRunId: 'run-main',
      userPrompt: 'prompt',
      generation,
    });
    expect(JSON.parse(generation.text).kind).toBe('context-compression/v1');
  });
});
