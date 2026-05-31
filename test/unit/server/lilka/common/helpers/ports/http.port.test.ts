import { describe, expect, it, mock } from 'bun:test';

const requestMock = mock(async () => ({
  statusCode: 200,
  headers: {},
  body: {
    text: async () => 'not-json',
  },
}));

mock.module('undici', () => ({
  request: requestMock,
}));

describe('HttpPort', () => {
  it('creates an instance with correct methods', () => {
    const { HttpPort } = require('@/server/shared/modules/http/http.port');
    const loggerMock = { debug: () => {}, info: () => {}, warn: () => {}, error: () => {} };
    const httpPort = new HttpPort(loggerMock as any);

    expect(typeof httpPort.get).toBe('function');
    expect(typeof httpPort.post).toBe('function');
    expect(typeof httpPort.put).toBe('function');
    expect(typeof httpPort.patch).toBe('function');
    expect(typeof httpPort.delete).toBe('function');
  });

  it('returns an error tuple when strict JSON parsing fails', async () => {
    const { HttpPort } = require('@/server/shared/modules/http/http.port');
    requestMock.mockClear();
    const httpPort = new HttpPort({ debug: () => {}, info: () => {}, warn: () => {}, error: () => {} } as any);

    const [parsed, error] = await httpPort.get({
      url: 'https://example.test/catalog',
      responseType: 'json',
    });

    expect(parsed).toBeNull();
    expect(error).toBeInstanceOf(Error);
  });
});
