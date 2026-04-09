import { describe, expect, it } from 'bun:test';
import { HttpPort } from '@/server/shared/common/helpers/ports/http.port';

describe('HttpPort', () => {
  it('creates an instance with correct methods', () => {
    const loggerMock = { debug: () => {}, info: () => {}, warn: () => {}, error: () => {} };
    const httpPort = new HttpPort(loggerMock as any);

    expect(typeof httpPort.get).toBe('function');
    expect(typeof httpPort.post).toBe('function');
    expect(typeof httpPort.put).toBe('function');
    expect(typeof httpPort.patch).toBe('function');
    expect(typeof httpPort.delete).toBe('function');
  });
});
