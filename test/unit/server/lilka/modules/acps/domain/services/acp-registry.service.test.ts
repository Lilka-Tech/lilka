import { describe, expect, it } from 'bun:test';
import { Test } from '@nestjs/testing';
import { LoggerModule } from 'nestjs-pino';
import { AcpRegistryService } from '@/server/lilka/acps/domain/services/acp-registry.service';

describe('AcpRegistryService', () => {
  it('includes Kiro as a custom agent without featured highlight', async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [LoggerModule.forRoot({ pinoHttp: { level: 'silent' } })],
      providers: [AcpRegistryService],
    }).compile();

    const service = moduleRef.get(AcpRegistryService);
    const custom = service.getCustomAgents();

    expect(custom.some((agent) => agent.id === 'kiro-cli')).toBe(true);
    expect(custom.some((agent) => agent.id === 'kiro-cli' && agent.featured)).toBe(false);
  });

  it('resolves npx registry agents into npx command specs', async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [LoggerModule.forRoot({ pinoHttp: { level: 'silent' } })],
      providers: [AcpRegistryService],
    }).compile();

    const service = moduleRef.get(AcpRegistryService);
    const originalFetch = globalThis.fetch;
    globalThis.fetch = (async () =>
      new Response(
        JSON.stringify({
          version: '1.0.0',
          agents: [
            {
              id: 'codex-acp',
              name: 'Codex',
              version: '1.1.9',
              description: 'Codex ACP',
              distribution: {
                npx: {
                  package: '@agentclientprotocol/codex-acp@1.1.9',
                },
              },
            },
          ],
        }),
        { status: 200 },
      )) as typeof fetch;

    try {
      const spec = await service.resolveInstallSpec('codex-acp');
      expect(spec.command).toBe('npx');
      expect(spec.args).toEqual(['-y', '@agentclientprotocol/codex-acp@1.1.9']);
      expect(spec.distributionType).toBe('npx');
    } finally {
      globalThis.fetch = originalFetch;
    }
  });
});
