import { describe, expect, it } from 'bun:test';
import { toToolListResponse } from '@/server/lilka/tools/inbound/formatters/tool-response.formatter';
import { ToolRouter } from '@/server/lilka/tools/inbound/routers/tool.router';
import { createPinoLoggerMock } from '../../../../../../../utils/logger.mock';

describe('ToolRouter', () => {
  it('delegates queryTools to use-case', async () => {
    const tools = [
      {
        id: '1',
        name: 'file_read',
        description: 'Read file',
        source: 'system',
        parametersSchema: {},
      },
    ] as any[];

    const router = new ToolRouter(createPinoLoggerMock() as any, { execute: async () => tools } as any, { execute: async () => null } as any);

    const result = await router.queryTools();
    expect(result).toEqual(toToolListResponse(tools));
  });
});
