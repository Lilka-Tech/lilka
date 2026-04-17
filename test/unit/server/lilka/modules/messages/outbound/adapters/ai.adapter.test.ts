import { describe, expect, it } from 'bun:test';
import { AiAdapter } from '@/server/lilka/messages/outbound/adapters/ai.adapter';
import { createPinoLoggerMock } from '../../../../../../../utils/logger.mock';

describe('AiAdapter', () => {
  it('creates an instance with generateStream method', () => {
    const adapter = new AiAdapter(
      createPinoLoggerMock() as any,
      { getModelInstance: () => ({}) } as any,
      { extractApprovalRequired: () => new Set<string>(), extractPermittedNames: () => [] } as any,
      { buildToolSet: () => ({}) } as any,
      { executeSubagentStream: () => {}, executeTeamStream: () => {} } as any,
      {
        requestApproval: () => Promise.resolve(false),
        respondToApproval: () => {},
        cancelAll: () => {},
      } as any,
      {} as any,
      { toCallSettings: () => ({}), toModelMessages: () => [] } as any,
    );

    expect(typeof adapter.generateStream).toBe('function');
  });
});
