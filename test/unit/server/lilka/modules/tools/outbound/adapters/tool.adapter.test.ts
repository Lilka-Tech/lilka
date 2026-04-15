import { describe, expect, it } from 'bun:test';
import { ToolAdapter } from '@/server/lilka/tools/outbound/adapters/tool.adapter';
import { createPinoLoggerMock } from '../../../../../../../utils/logger.mock';

describe('ToolAdapter', () => {
  const noopUseCase = { execute: async () => undefined } as any;
  const registryMock = { get: () => undefined } as any;

  it('returns undefined when agent has no tool permissions', () => {
    const adapter = new ToolAdapter(
      createPinoLoggerMock() as any,
      noopUseCase,
      noopUseCase,
      noopUseCase,
      noopUseCase,
      noopUseCase,
      registryMock,
    );

    const result = adapter.buildTools({ toolPermissions: [] } as any);
    expect(result).toBeUndefined();
  });

  it('returns undefined when agent has undefined tool permissions', () => {
    const adapter = new ToolAdapter(
      createPinoLoggerMock() as any,
      noopUseCase,
      noopUseCase,
      noopUseCase,
      noopUseCase,
      noopUseCase,
      registryMock,
    );

    const result = adapter.buildTools({} as any);
    expect(result).toBeUndefined();
  });
});
