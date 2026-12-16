import { describe, expect, it } from 'bun:test';
import { segmentExecutionParts } from '@/client/lilka/components/molecules/AgentMsg/ExecutionPresentation';
import { parseEnvPaste, parseSecretRequestRenderMarker } from '@/client/lilka/components/molecules/AgentMsg/secret-request.helpers';
import { isPromotedSecretRequestPart } from '@/client/lilka/components/molecules/AgentMsg/tool-action-summary.helpers';

describe('secret-request helpers', () => {
  it('parses a valid __lilka_render secret_request marker and sanitizes docsUrl', () => {
    const marker = parseSecretRequestRenderMarker(
      JSON.stringify({
        __lilka_render: 'secret_request',
        scope: 'project',
        projectId: 'proj-1',
        targetPath: '/repo/.agents/.env',
        title: 'Stripe credentials',
        reason: 'Needed to run webhook verification.',
        items: [
          {
            key: 'STRIPE_SECRET_KEY',
            label: 'Stripe Secret Key',
            description: 'Use your test key',
            placeholder: 'sk_test_...',
            required: true,
            docsUrl: 'https://dashboard.stripe.com/apikeys',
          },
          {
            key: 'STRIPE_WEBHOOK_SECRET',
            required: false,
            docsUrl: 'javascript:alert(1)',
          },
          {
            key: 'INVALID KEY WITH SPACES',
          },
        ],
        alreadyConfigured: ['STRIPE_WEBHOOK_SECRET'],
        missing: ['STRIPE_SECRET_KEY'],
      }),
    );

    expect(marker).not.toBeNull();
    expect(marker?.items).toHaveLength(2);
    expect(marker?.items[0]?.docsUrl).toBe('https://dashboard.stripe.com/apikeys');
    expect(marker?.items[1]?.docsUrl).toBeUndefined();
    expect(marker?.items[1]?.required).toBe(false);
    expect(marker?.alreadyConfigured).toEqual(['STRIPE_WEBHOOK_SECRET']);
  });

  it('extracts only matching keys from pasted .env blocks', () => {
    const parsed = parseEnvPaste(
      [
        '# comment line',
        'export OPENAI_API_KEY="sk-test-123"',
        "github_token='ghp_abc_456'",
        'UNRELATED_KEY=should-be-ignored',
        'MULTILINE_SECRET="line1\\nline2"',
      ].join('\n'),
      ['OPENAI_API_KEY', 'GITHUB_TOKEN', 'MULTILINE_SECRET'],
    );

    expect(parsed).toEqual({
      OPENAI_API_KEY: 'sk-test-123',
      GITHUB_TOKEN: 'ghp_abc_456',
      MULTILINE_SECRET: 'line1\nline2',
    });
  });

  it('promotes secret_request tool calls to foreground segments instead of collapsing them into activity', () => {
    const secretPart = {
      type: 'tool-call' as const,
      toolCall: {
        id: 'tc-secret',
        name: 'request_secrets',
        input: '{}',
        out: JSON.stringify({
          __lilka_render: 'secret_request',
          scope: 'project',
          targetPath: '.agents/.env',
          items: [{ key: 'API_KEY', required: true }],
          alreadyConfigured: [],
          missing: ['API_KEY'],
        }),
        status: 'done' as const,
      },
    };
    const otherTool = {
      type: 'tool-call' as const,
      toolCall: { id: 'tc-read', name: 'read_file', input: '{"path":"a.ts"}', out: 'ok', status: 'done' as const },
    };

    expect(isPromotedSecretRequestPart(secretPart)).toBe(true);
    expect(isPromotedSecretRequestPart(otherTool)).toBe(false);

    const segments = segmentExecutionParts([otherTool, otherTool, secretPart]);
    expect(segments).toHaveLength(2);
    expect(segments[0]?.kind).toBe('activity');
    expect(segments[1]?.kind).toBe('foreground');
  });
});
