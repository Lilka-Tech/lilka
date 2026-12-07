import { describe, expect, it } from 'bun:test';
import { acpProcessEnvironment } from '@/server/lilka/messages/outbound/adapters/acp-process-environment';

describe('acpProcessEnvironment', () => {
  it('inherits only runtime essentials and never arbitrary server secrets', () => {
    const source = {
      PATH: '/usr/bin:/bin',
      HOME: '/Users/example',
      LANG: 'en_US.UTF-8',
      LILKA_WORKSPACE_TOKEN: 'internal-token',
      ANTHROPIC_API_KEY: 'server-secret',
      DYLD_INSERT_LIBRARIES: '/tmp/evil.dylib',
    } as NodeJS.ProcessEnv;

    const env = acpProcessEnvironment({}, source);

    expect(env.PATH).toBe('/usr/bin:/bin');
    expect(env.HOME).toBe('/Users/example');
    expect(env.LANG).toBe('en_US.UTF-8');
    expect(env.LILKA_WORKSPACE_TOKEN).toBeUndefined();
    expect(env.ANTHROPIC_API_KEY).toBeUndefined();
    expect(env.DYLD_INSERT_LIBRARIES).toBeUndefined();
  });

  it('lets explicit provider configuration override inherited values', () => {
    const env = acpProcessEnvironment({ ANTHROPIC_API_KEY: 'configured', PATH: '/custom' }, { PATH: '/usr/bin' });
    expect(env.ANTHROPIC_API_KEY).toBe('configured');
    expect(env.PATH).toBe('/custom');
  });
});
