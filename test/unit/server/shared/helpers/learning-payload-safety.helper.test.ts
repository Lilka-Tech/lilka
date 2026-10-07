import { describe, expect, it } from 'bun:test';
import { assertSafeLearningPayload } from '@/server/shared/helpers/learning-payload-safety.helper';

describe('V03 recognized credentials cannot become learning or project instruction files', () => {
  it('rejects nested signals, titles, scripts, prompts and JSON credential fields without echoing the secret', () => {
    for (const secret of [
      'sk-synthetic-credential-do-not-retain',
      'ghp_syntheticcredential12345',
      'Bearer syntheticcredential12345',
      'AKIAABCDEFGHIJKLMNOP',
      '-----BEGIN PRIVATE KEY-----',
      'password=syntheticPassword123',
    ]) {
      for (const payload of [
        { problem: secret },
        { routes: [{ title: secret, proposedChange: { systemPrompt: secret } }] },
        { routes: [{ proposedChange: { files: [{ path: 'scripts/check.py', content: secret }] } }] },
      ]) {
        expect(() => assertSafeLearningPayload(payload)).toThrow('LEARNING_CONTAINS_RECOGNIZED_SECRET');
        try {
          assertSafeLearningPayload(payload);
        } catch (error) {
          expect(String(error)).not.toContain(secret);
        }
      }
    }
    expect(() => assertSafeLearningPayload({ proposedChange: { password: 'hidden' } })).toThrow();
  });
  it('allows security procedures, source UUIDs and script contracts without credentials', () => {
    expect(() =>
      assertSafeLearningPayload({
        problem: 'Never retain credentials or passwords.',
        sourceIds: ['aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'],
        routes: [
          {
            proposedChange: {
              files: [{ path: 'SKILL.md', content: 'Use authenticated read-only tools and verify the published page.' }],
              scripts: [{ arguments: [{ name: 'password', type: 'string', description: 'Read from environment, never store.' }] }],
            },
          },
        ],
      }),
    ).not.toThrow();
  });
});
