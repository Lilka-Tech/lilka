import { describe, expect, it } from 'bun:test';
import { NativePluginHookMapperService } from '@/server/lilka/plugins/domain/services/native-plugin-hook-mapper.service';

describe('NativePluginHookMapperService', () => {
  const mapper = new NativePluginHookMapperService();

  it('maps PostToolUse to a stable tool.after Hook boundary', () => {
    const components = mapper.mapManifest(
      {
        PostToolUse: [{ matcher: 'Write|Edit', hooks: [{ type: 'command', command: 'echo validate' }] }],
      },
      'demo-plugin',
      'hooks/hooks.json',
    );
    expect(components).toHaveLength(1);
    expect(components[0].compatibility).toBe('supported');
    expect(components[0].config.hookEvent).toEqual({ boundary: 'tool', phase: 'after' });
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
    expect(components[0].config.hookEvent).toBeNull();
  });

  it('maps SessionEnd to a stable run.after Hook boundary', () => {
    const components = mapper.mapManifest(
      {
        SessionEnd: [{ hooks: [{ type: 'command', command: 'echo end' }] }],
      },
      'demo-plugin',
      'hooks/hooks.json',
    );
    expect(components[0].config.hookEvent).toEqual({ boundary: 'run', phase: 'after' });
  });
});
