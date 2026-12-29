import { describe, expect, it } from 'bun:test';
import { parseDotAgentsSecretsManifest, serializeDotAgentsSecretsManifest } from '@/server/shared/dotagents/dotagents-secrets-manifest.schema';

describe('dotagents-secrets-manifest', () => {
  it('round-trips valid references sorted alphabetically', () => {
    const yaml = serializeDotAgentsSecretsManifest({
      version: 1,
      provider: '1password',
      vault: 'Engineering',
      entries: {
        ZEBRA_KEY: { ref: 'op://Engineering/Zebra/key', required: true },
        ALPHA_KEY: { ref: 'op://Engineering/Alpha/token', description: 'API token' },
      },
    });
    expect(yaml.indexOf('ALPHA_KEY')).toBeLessThan(yaml.indexOf('ZEBRA_KEY'));
    const parsed = parseDotAgentsSecretsManifest(yaml);
    expect(parsed.provider).toBe('1password');
    expect(parsed.entries.ALPHA_KEY?.ref).toBe('op://Engineering/Alpha/token');
    expect(parsed.entries.ZEBRA_KEY?.required).toBe(true);
  });

  it('rejects plaintext secrets and invalid environment keys', () => {
    expect(() =>
      parseDotAgentsSecretsManifest(`
version: 1
entries:
  OPENAI_API_KEY:
    ref: sk-plaintext-value-not-allowed
`),
    ).toThrow();

    expect(() =>
      parseDotAgentsSecretsManifest(`
version: 1
entries:
  123_INVALID:
    ref: op://Vault/Item/field
`),
    ).toThrow();
  });
});
