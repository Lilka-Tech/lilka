import { describe, expect, it } from 'bun:test';
import { CustomToolRuntimeService } from '@/server/lilka/tools/domain/services/custom-tool-runtime.service';

const service = new CustomToolRuntimeService({} as never, {} as never, {} as never, {} as never, {} as never, {} as never, {} as never);

describe('CustomToolRuntimeService contracts', () => {
  it('rejects private HTTP targets unless explicitly declared local', async () => {
    const permissions = {
      network: { hosts: ['127.0.0.1'], protocols: ['http'], methods: ['GET'], allowRedirects: false, allowPrivate: false },
      filesystem: 'none',
      subprocess: false,
      secrets: [],
      limits: { timeoutMs: 1000, memoryMiB: 64, maxInputBytes: 1024, maxOutputBytes: 1024, maxConcurrency: 1 },
    };
    await expect((service as any).assertHttpTarget(new URL('http://127.0.0.1'), permissions)).rejects.toThrow(/Private network target is blocked/);
  });

  it('enforces one JSON stdout value and redacts declared secrets from stderr', async () => {
    const result = await (service as any).spawnJson(
      process.execPath,
      [
        '-e',
        'const chunks=[];process.stdin.on("data",c=>chunks.push(c));process.stdin.on("end",()=>{console.error(process.env.API_TOKEN);console.log(JSON.stringify(JSON.parse(Buffer.concat(chunks))))})',
      ],
      process.cwd(),
      { ok: true },
      { API_TOKEN: 'super-secret-value' },
      5_000,
      1024,
    );
    expect(result.output).toEqual({ ok: true });
    expect(result.stderr).toContain('[REDACTED]');
    expect(result.stderr).not.toContain('super-secret-value');
  });
});
