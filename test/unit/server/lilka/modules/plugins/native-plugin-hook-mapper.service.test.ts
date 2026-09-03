import { describe, expect, it } from 'bun:test';
import { NativePluginHookMapperService } from '@/server/lilka/plugins/domain/services/native-plugin-hook-mapper.service';
import { TriggerType } from '@/server/shared/enums/workflows/trigger-type.enum';

describe('NativePluginHookMapperService', () => {
  const mapper = new NativePluginHookMapperService();

  it('maps PostToolUse hooks to agent-response-complete triggers', () => {
    const components = mapper.mapManifest(
      {
        PostToolUse: [{ matcher: 'Write|Edit', hooks: [{ type: 'command', command: 'echo validate' }] }],
      },
      'demo-plugin',
      'hooks/hooks.json',
    );
    expect(components).toHaveLength(1);
    expect(components[0].compatibility).toBe('supported');
    expect(components[0].config.triggerType).toBe(TriggerType.AGENT_RESPONSE_COMPLETE);
    expect(components[0].config.resumePrompt).toContain('echo validate');
  });

  it('marks SessionStart hooks as unsupported metadata', () => {
    const components = mapper.mapManifest(
      {
        SessionStart: [{ hooks: [{ type: 'command', command: 'echo start' }] }],
      },
      'demo-plugin',
      'hooks/hooks.json',
    );
    expect(components[0].compatibility).toBe('unsupported');
    expect(components[0].config.triggerType).toBeNull();
  });

  it('maps SessionEnd hooks to conversation-end triggers', () => {
    const components = mapper.mapManifest(
      {
        SessionEnd: [{ hooks: [{ type: 'command', command: 'echo end' }] }],
      },
      'demo-plugin',
      'hooks/hooks.json',
    );
    expect(components[0].config.triggerType).toBe(TriggerType.CONVERSATION_END);
  });
});
