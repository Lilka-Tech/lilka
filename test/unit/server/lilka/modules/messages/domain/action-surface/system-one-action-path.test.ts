import { describe, expect, it } from 'bun:test';
import { buildActionPath } from '@/server/lilka/messages/domain/action-surface/system-one-action-path';

describe('buildActionPath', () => {
  it('merges recent effect observations and surface trace events', () => {
    const path = buildActionPath({
      observations: [
        { toolCallId: '1', toolName: 'execute_mcp', ok: true, actionId: 'mcp-exp:x:files:item:0:run', actionLabel: 'Read a', providerId: 'mcp-exp:x:files' },
        { toolCallId: '2', toolName: 'execute_mcp', ok: false, error: 'denied', actionId: 'tools:execute:status', providerId: 'tools' },
      ],
      trace: [
        { phase: 'discovery', providerId: 'mcp-exp:x:files' },
        { phase: 'choice', actionId: 'mcp-exp:x:files:item:0:run', providerId: 'mcp-exp:x:files' },
        { phase: 'execution', actionId: 'mcp-exp:x:files:item:0:run', providerId: 'mcp-exp:x:files' },
      ],
    });
    expect(path.some((step) => step.kind === 'effect' && step.actionId === 'mcp-exp:x:files:item:0:run')).toBe(true);
    expect(path.some((step) => step.kind === 'surface' && step.phase === 'choice')).toBe(true);
  });
});
