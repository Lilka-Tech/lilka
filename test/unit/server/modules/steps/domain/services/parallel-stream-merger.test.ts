import { describe, expect, it } from 'bun:test';
import { combineParallelOutputs } from '@/server/modules/steps/domain/services/parallel-stream-merger';

describe('parallel-stream-merger', () => {
  it('combines parallel outputs with separator', () => {
    const result = combineParallelOutputs(['output1', 'output2', 'output3']);
    expect(result).toBe('output1\n\n---\n\noutput2\n\n---\n\noutput3');
  });

  it('handles single output', () => {
    const result = combineParallelOutputs(['only']);
    expect(result).toBe('only');
  });
});
