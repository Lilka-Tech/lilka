import { describe, expect, it } from 'bun:test';
import { AiAdapter } from '@/server/lilka/messages/outbound/adapters/ai.adapter';

describe('AiAdapter', () => {
  it('creates an instance with generateStream method', () => {
    const adapter = new AiAdapter(
      { getModelInstance: () => ({}) } as any,
      { get: () => undefined, getAll: () => ({}) } as any,
      { executeSubagentStream: () => {}, executeTeamStream: () => {} } as any,
      {
        requestApproval: () => Promise.resolve(false),
        respondToApproval: () => {},
        cancelAll: () => {},
      } as any,
      {} as any,
    );

    expect(typeof adapter.generateStream).toBe('function');
  });
});
