import { describe, expect, it } from 'bun:test';
import {
  envExampleFrom,
  envReferences,
  parseEnvFile,
  parseProjectsCatalog,
  parseUserAgentsConfig,
  serializeProjectsCatalog,
  serializeUserAgentsConfig,
  upsertEnvFile,
} from '@/server/shared/dotagents/dotagents-user-config.schema';

describe('DotAgents user config', () => {
  it('round-trips providers and model tiers', () => {
    const config = parseUserAgentsConfig(
      [
        'version: 1',
        'providers:',
        '  - id: openai',
        '    base_url: https://api.openai.com/v1',
        `    api_key: \${OPENAI_API_KEY}`,
        '    models: [gpt-5]',
        'tiers:',
        '  default: openai/gpt-5',
        '  system1: ollama/qwen3',
        '  reasoning: openai/o3',
      ].join('\n'),
    );
    expect(config.providers[0].id).toBe('openai');
    expect(config.tiers.system1).toBe('ollama/qwen3');
    expect(parseUserAgentsConfig(serializeUserAgentsConfig(config))).toEqual(config);
  });

  it(`extracts \${VAR} references without exposing values`, () => {
    expect(envReferences(`\${A}-\${B}-\${A}`)).toEqual(['A', 'B']);
    expect(envReferences('literal')).toEqual([]);
  });

  it('upserts env keys while preserving comments and unrelated lines', () => {
    const source = '# global secrets\nOPENAI_API_KEY=old\nOTHER=keep\n';
    const next = upsertEnvFile(source, { OPENAI_API_KEY: 'new value', ANTHROPIC_API_KEY: 'sk-ant' });
    expect(next).toContain('# global secrets');
    expect(next).toContain('OPENAI_API_KEY="new value"');
    expect(next).toContain('OTHER=keep');
    expect(next).toContain('ANTHROPIC_API_KEY=sk-ant');
    expect(parseEnvFile(next).get('OPENAI_API_KEY')).toBe('new value');
  });

  it('produces an empty-value example contract', () => {
    const example = envExampleFrom('OPENAI_API_KEY=sk-secret\n# comment\nBASE_URL=https://x\n');
    expect(example).toContain('OPENAI_API_KEY=');
    expect(example).toContain('BASE_URL=');
    expect(example).not.toContain('sk-secret');
    expect(example).toContain('# comment');
  });
});

describe('DotAgents projects catalog', () => {
  it('round-trips the portable catalog', () => {
    const catalog = parseProjectsCatalog('version: 1\nprojects:\n  - name: api\n    path: /work/api\n    subprojects: [services/auth]\n');
    expect(catalog.projects[0]).toEqual({ name: 'api', path: '/work/api', subprojects: ['services/auth'] });
    expect(parseProjectsCatalog(serializeProjectsCatalog(catalog))).toEqual(catalog);
  });

  it('defaults an absent catalog', () => {
    expect(parseProjectsCatalog(null)).toEqual({ version: 1, projects: [] });
  });
});
