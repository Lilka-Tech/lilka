import { describe, expect, it } from 'bun:test';
import { claudeHooksToDotAgents } from '@/server/shared/dotagents/dotagents-hook-claude.codec';
import { parseHookYaml, serializeHookYaml } from '@/server/shared/dotagents/dotagents-schemas';
import type { HookEventName } from '@/server/shared/hooks';

function command(value: string, extra: Record<string, unknown> = {}): Record<string, unknown> {
  return { type: 'command', command: value, ...extra };
}

function singleEvent(event: string, groups: unknown[]) {
  return claudeHooksToDotAgents({ hooks: { [event]: groups } });
}

const EVENT_CASES: Array<[string, HookEventName]> = [
  ['SessionStart', 'session_start'],
  ['SessionEnd', 'session_end'],
  ['UserPromptSubmit', 'user_message_before'],
  ['PreToolUse', 'tool_calling_before'],
  ['PostToolUse', 'tool_calling_after'],
  ['Stop', 'agent_message_after'],
  ['SubagentStop', 'subagent_stop'],
  ['PreCompact', 'context_compression_before'],
];

describe('claudeHooksToDotAgents', () => {
  describe('event mapping', () => {
    for (const [claudeEvent, hookEvent] of EVENT_CASES) {
      it(`maps ${claudeEvent} to ${hookEvent}`, () => {
        const { hooks, diagnostics } = singleEvent(claudeEvent, [{ hooks: [command('echo ok')] }]);
        expect(diagnostics).toEqual([]);
        expect(hooks).toHaveLength(1);
        expect(hooks[0]?.event).toBe(hookEvent);
        expect(hooks[0]?.description).toContain('Claude Code');
      });
    }

    it('reports Notification and unknown events without producing documents', () => {
      const { hooks, diagnostics } = claudeHooksToDotAgents({
        hooks: {
          Notification: [{ hooks: [command('echo notify')] }],
          PostCompact: [{ hooks: [command('echo compact')] }],
        },
      });
      expect(hooks).toEqual([]);
      expect(diagnostics.map((diagnostic) => diagnostic.event)).toEqual(['Notification', 'PostCompact']);
      expect(diagnostics[0]?.reason).toContain('no DotAgents hook equivalent');
    });
  });

  describe('matchers', () => {
    it('translates a plain tool matcher into a tool.name condition', () => {
      const { hooks, diagnostics } = singleEvent('PreToolUse', [{ matcher: 'Bash', hooks: [command('echo pre')] }]);
      expect(diagnostics).toEqual([]);
      expect(hooks[0]?.condition).toEqual({ op: 'eq', path: 'tool.name', value: 'Bash' });
    });

    it('omits the condition for an empty matcher', () => {
      const groups = [{ hooks: [command('echo pre')] }, { matcher: '', hooks: [command('echo pre')] }, { matcher: '   ', hooks: [command('echo pre')] }];
      for (const group of groups) {
        const { hooks, diagnostics } = singleEvent('PreToolUse', [group]);
        expect(hooks[0]?.condition).toBeUndefined();
        expect(diagnostics).toEqual([]);
      }
    });

    it('keeps the hook but explains that regex matchers are not translated', () => {
      const { hooks, diagnostics } = singleEvent('PostToolUse', [{ matcher: 'Edit|Write', hooks: [command('echo post')] }]);
      expect(hooks).toHaveLength(1);
      expect(hooks[0]?.condition).toBeUndefined();
      expect(diagnostics).toHaveLength(1);
      expect(diagnostics[0]).toMatchObject({ event: 'PostToolUse', matcher: 'Edit|Write' });
      expect(diagnostics[0]?.reason).toContain('regular expression');
      expect(diagnostics[0]?.reason).toContain('not translated');
    });

    it('does not turn matchers into conditions for non-tool events', () => {
      const { hooks, diagnostics } = singleEvent('SessionStart', [{ matcher: 'startup', hooks: [command('echo start')] }]);
      expect(hooks[0]?.condition).toBeUndefined();
      expect(diagnostics).toEqual([]);
    });
  });

  describe('command hooks', () => {
    it('creates one ordered step per command hook with names, shell argv, and timeouts', () => {
      const { hooks } = singleEvent('Stop', [{ hooks: [command('echo one'), command('echo two', { timeout: 12.5 })] }]);
      expect(hooks).toHaveLength(1);
      const steps = hooks[0]?.steps ?? [];
      expect(steps.map((step) => step.name)).toEqual(['claude-command-1', 'claude-command-2']);
      expect(steps[0]?.action).toEqual({
        kind: 'command',
        argv: ['sh', '-c', 'echo one'],
        cwd: 'project',
        timeout_ms: 60_000,
        output_limit: 1_000_000,
        input: '{{event.json}}',
      });
      expect(steps[1]?.action).toMatchObject({ argv: ['sh', '-c', 'echo two'], timeout_ms: 12_500 });
    });

    it('skips non-command entries and empty commands with diagnostics', () => {
      const { hooks, diagnostics } = singleEvent('UserPromptSubmit', [
        {
          hooks: [{ type: 'prompt', command: 'ignored' }, command('   '), command('echo kept')],
        },
      ]);
      expect(hooks).toHaveLength(1);
      expect(hooks[0]?.steps).toHaveLength(1);
      expect(hooks[0]?.steps[0]?.action).toMatchObject({ argv: ['sh', '-c', 'echo kept'] });
      expect(diagnostics).toHaveLength(2);
      expect(diagnostics[0]?.reason).toContain('prompt');
      expect(diagnostics[1]?.reason).toContain('empty command');
    });

    it('skips matcher groups without any usable command', () => {
      const { hooks, diagnostics } = singleEvent('Stop', [{ hooks: [{ type: 'prompt', command: 'ignored' }] }]);
      expect(hooks).toEqual([]);
      expect(diagnostics).toHaveLength(1);
    });
  });

  describe('input shapes', () => {
    it('accepts JSON string input', () => {
      const input = JSON.stringify({ hooks: { SessionStart: [{ hooks: [command('echo start')] }] } });
      const { hooks, diagnostics } = claudeHooksToDotAgents(input);
      expect(diagnostics).toEqual([]);
      expect(hooks).toHaveLength(1);
      expect(hooks[0]?.name).toBe('claude-session-start-1');
    });

    it('accepts a hooks.json event map directly', () => {
      const { hooks } = claudeHooksToDotAgents({ SessionEnd: [{ hooks: [command('echo end')] }] });
      expect(hooks).toHaveLength(1);
      expect(hooks[0]?.event).toBe('session_end');
    });

    it('returns empty hooks for empty input', () => {
      for (const input of [undefined, null, {}, '', '   ', { hooks: {} }]) {
        const result = claudeHooksToDotAgents(input);
        expect(result.hooks).toEqual([]);
        expect(result.diagnostics).toEqual([]);
      }
    });
  });

  describe('document metadata', () => {
    it('applies scope and only sets agent for agent scope', () => {
      const defaultScope = singleEvent('Stop', [{ hooks: [command('echo stop')] }]);
      expect(defaultScope.hooks[0]?.scope).toBe('project');
      expect(defaultScope.hooks[0]?.agent).toBeUndefined();

      const userScope = claudeHooksToDotAgents({ hooks: { Stop: [{ hooks: [command('echo stop')] }] } }, { scope: 'user', agent: 'reviewer' });
      expect(userScope.hooks[0]?.scope).toBe('user');
      expect(userScope.hooks[0]?.agent).toBeUndefined();

      const agentScope = claudeHooksToDotAgents({ hooks: { Stop: [{ hooks: [command('echo stop')] }] } }, { scope: 'agent', agent: 'reviewer' });
      expect(agentScope.hooks[0]?.scope).toBe('agent');
      expect(agentScope.hooks[0]?.agent).toBe('reviewer');
    });

    it('names documents per event and orders them by encounter', () => {
      const { hooks } = claudeHooksToDotAgents({
        hooks: {
          PreToolUse: [
            { matcher: 'Bash', hooks: [command('echo bash')] },
            { matcher: 'Read', hooks: [command('echo read')] },
          ],
          Stop: [{ hooks: [command('echo stop')] }],
        },
      });
      expect(hooks.map((hook) => hook.name)).toEqual(['claude-pre-tool-use-1', 'claude-pre-tool-use-2', 'claude-stop-1']);
      expect(hooks.map((hook) => hook.order)).toEqual([0, 1, 2]);
      expect(hooks.every((hook) => hook.resolution === 'compose')).toBe(true);
    });
  });

  describe('serialization round-trip', () => {
    it('serializes and parses back every produced document', () => {
      const { hooks } = claudeHooksToDotAgents(
        {
          hooks: {
            SessionStart: [{ hooks: [command('echo start')] }],
            PreToolUse: [
              { matcher: 'Bash', hooks: [command('echo bash', { timeout: 30 })] },
              { matcher: 'Edit|Write', hooks: [command('echo regex')] },
            ],
            Stop: [{ hooks: [command('echo stop'), command('echo stop again')] }],
          },
        },
        { scope: 'agent', agent: 'reviewer' },
      );
      expect(hooks).toHaveLength(4);
      for (const hook of hooks) {
        const yaml = serializeHookYaml(hook);
        expect(yaml.length).toBeGreaterThan(0);
        expect(parseHookYaml(yaml)).toEqual(hook);
      }
    });
  });
});
