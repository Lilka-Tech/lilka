import { describe, expect, it } from 'bun:test';
import { NativePluginHookMapperService } from '@/server/lilka/plugins/domain/services/native-plugin-hook-mapper.service';

describe('NativePluginHookMapperService', () => {
  const mapper = new NativePluginHookMapperService();

  it('maps PostToolUse to the tool_calling_after event', () => {
    const components = mapper.mapManifest(
      {
        PostToolUse: [{ matcher: 'Write|Edit', hooks: [{ type: 'command', command: 'echo validate' }] }],
      },
      'demo-plugin',
      'hooks/hooks.json',
    );
    expect(components).toHaveLength(1);
    expect(components[0].compatibility).toBe('supported');
    expect(components[0].config.hookEvent).toBe('tool_calling_after');
    expect(components[0].config.resumePrompt).toContain('echo validate');
  });

  it('maps PreToolUse to tool_calling_before', () => {
    const components = mapper.mapManifest({ PreToolUse: [{ hooks: [{ type: 'command', command: 'echo pre' }] }] }, 'demo-plugin', 'hooks/hooks.json');
    expect(components[0].config.hookEvent).toBe('tool_calling_before');
  });

  it('maps SessionStart to session_start (now supported)', () => {
    const components = mapper.mapManifest({ SessionStart: [{ hooks: [{ type: 'command', command: 'echo start' }] }] }, 'demo-plugin', 'hooks/hooks.json');
    expect(components[0].compatibility).toBe('supported');
    expect(components[0].config.hookEvent).toBe('session_start');
  });

  it('maps SessionEnd to session_end', () => {
    const components = mapper.mapManifest({ SessionEnd: [{ hooks: [{ type: 'command', command: 'echo end' }] }] }, 'demo-plugin', 'hooks/hooks.json');
    expect(components[0].config.hookEvent).toBe('session_end');
  });

  it('maps UserPromptSubmit to user_message_before', () => {
    const components = mapper.mapManifest({ UserPromptSubmit: [{ hooks: [{ type: 'command', command: 'echo prompt' }] }] }, 'demo-plugin', 'hooks/hooks.json');
    expect(components[0].config.hookEvent).toBe('user_message_before');
  });

  it('maps Stop to agent_message_after and SubagentStop to subagent_stop', () => {
    const stop = mapper.mapManifest({ Stop: [{ hooks: [{ type: 'command', command: 'echo stop' }] }] }, 'demo-plugin', 'hooks/hooks.json');
    expect(stop[0].config.hookEvent).toBe('agent_message_after');
    const subagent = mapper.mapManifest({ SubagentStop: [{ hooks: [{ type: 'command', command: 'echo substop' }] }] }, 'demo-plugin', 'hooks/hooks.json');
    expect(subagent[0].config.hookEvent).toBe('subagent_stop');
  });

  it('maps PreCompact/PostCompact to the compression events and Error to tool_calling_error', () => {
    const pre = mapper.mapManifest({ PreCompact: [{ hooks: [{ type: 'command', command: 'echo pre' }] }] }, 'demo-plugin', 'hooks/hooks.json');
    expect(pre[0].config.hookEvent).toBe('context_compression_before');
    const post = mapper.mapManifest({ PostCompact: [{ hooks: [{ type: 'command', command: 'echo post' }] }] }, 'demo-plugin', 'hooks/hooks.json');
    expect(post[0].config.hookEvent).toBe('context_compression_after');
    const error = mapper.mapManifest({ Error: [{ hooks: [{ type: 'command', command: 'echo err' }] }] }, 'demo-plugin', 'hooks/hooks.json');
    expect(error[0].config.hookEvent).toBe('tool_calling_error');
  });

  it('marks unknown native events as unsupported metadata', () => {
    const components = mapper.mapManifest({ Notification: [{ hooks: [{ type: 'command', command: 'echo notify' }] }] }, 'demo-plugin', 'hooks/hooks.json');
    expect(components[0].compatibility).toBe('unsupported');
    expect(components[0].config.hookEvent).toBeNull();
  });
});
