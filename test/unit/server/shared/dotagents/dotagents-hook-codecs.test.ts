import { describe, expect, it } from 'bun:test';
import {
  claudeHooksToDotAgents,
  hookToPortableYaml,
  type PortableHookDefinitionRecord,
  parseHookYaml,
  portableDocumentToDraft,
  serializeHookYaml,
} from '@/server/shared/dotagents';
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
    it('creates one ordered step per command hook with names, shell argv, stdin payload, and timeouts', () => {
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

      const guard = singleEvent('PreToolUse', [{ matcher: 'Bash', hooks: [command('guard.sh')] }]);
      expect(guard.diagnostics).toEqual([]);
      expect(guard.hooks[0]?.steps[0]?.action).toMatchObject({ kind: 'command', argv: ['sh', '-c', 'guard.sh'], input: '{{event.json}}' });
    });

    it('skips non-command entries, empty commands, and matcher groups without any usable command', () => {
      const { hooks, diagnostics } = singleEvent('UserPromptSubmit', [
        { hooks: [{ type: 'prompt', command: 'ignored' }, command('   '), command('echo kept')] },
      ]);
      expect(hooks).toHaveLength(1);
      expect(hooks[0]?.steps).toHaveLength(1);
      expect(hooks[0]?.steps[0]?.action).toMatchObject({ argv: ['sh', '-c', 'echo kept'] });
      expect(diagnostics).toHaveLength(2);
      expect(diagnostics[0]?.reason).toContain('prompt');
      expect(diagnostics[1]?.reason).toContain('empty command');

      const empty = singleEvent('Stop', [{ hooks: [{ type: 'prompt', command: 'ignored' }] }]);
      expect(empty.hooks).toEqual([]);
      expect(empty.diagnostics).toHaveLength(1);
    });
  });

  describe('input shapes, metadata & serialization round-trip', () => {
    it('accepts JSON string input, direct hooks event maps, and empty inputs', () => {
      const fromJson = claudeHooksToDotAgents(JSON.stringify({ hooks: { SessionStart: [{ hooks: [command('echo start')] }] } }));
      expect(fromJson.diagnostics).toEqual([]);
      expect(fromJson.hooks).toHaveLength(1);
      expect(fromJson.hooks[0]?.name).toBe('claude-session-start-1');

      const fromMap = claudeHooksToDotAgents({ SessionEnd: [{ hooks: [command('echo end')] }] });
      expect(fromMap.hooks).toHaveLength(1);
      expect(fromMap.hooks[0]?.event).toBe('session_end');

      for (const input of [undefined, null, {}, '', '   ', { hooks: {} }]) {
        const result = claudeHooksToDotAgents(input);
        expect(result.hooks).toEqual([]);
        expect(result.diagnostics).toEqual([]);
      }
    });

    it('applies scope, agent metadata, deterministic naming, and YAML round-trip', () => {
      const defaultScope = singleEvent('Stop', [{ hooks: [command('echo stop')] }]);
      expect(defaultScope.hooks[0]?.scope).toBe('project');
      expect(defaultScope.hooks[0]?.agent).toBeUndefined();

      const userScope = claudeHooksToDotAgents({ hooks: { Stop: [{ hooks: [command('echo stop')] }] } }, { scope: 'user', agent: 'reviewer' });
      expect(userScope.hooks[0]?.scope).toBe('user');
      expect(userScope.hooks[0]?.agent).toBeUndefined();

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
      expect(hooks.map((hook) => hook.name)).toEqual(['claude-session-start-1', 'claude-pre-tool-use-1', 'claude-pre-tool-use-2', 'claude-stop-1']);
      expect(hooks.map((hook) => hook.order)).toEqual([0, 1, 2, 3]);
      expect(hooks.every((hook) => hook.resolution === 'compose' && hook.scope === 'agent' && hook.agent === 'reviewer')).toBe(true);
      for (const hook of hooks) {
        const yaml = serializeHookYaml(hook);
        expect(yaml.length).toBeGreaterThan(0);
        expect(parseHookYaml(yaml)).toEqual(hook);
      }
    });
  });
});

describe('hook stdin YAML codec', () => {
  const actionId = '55555555-5555-4555-8555-555555555555';

  const definition = (): PortableHookDefinitionRecord => ({
    id: '33333333-3333-4333-8333-333333333333',
    ownerType: 'project',
    ownerId: '44444444-4444-4444-8444-444444444444',
    event: 'tool_calling_before',
    resolution: 'compose',
    enabled: true,
    order: 0,
    condition: null,
    migrationSource: null,
    actions: [
      {
        id: actionId,
        enabled: true,
        order: 0,
        parallel: false,
        condition: null,
        failurePolicy: { kind: 'continue' },
        config: {
          id: actionId,
          kind: 'command',
          enabled: true,
          order: 0,
          condition: null,
          argv: ['cat'],
          cwd: 'project',
          timeoutMs: 1_000,
          outputLimit: 4_096,
          inputTemplate: '{"tool":"{{tool.name}}","event":{{event.json}}}',
        },
      },
    ],
  });

  it('round-trips the command stdin template and definition revision through YAML', () => {
    const document = parseHookYaml(hookToPortableYaml(definition()));
    expect(document.steps[0].action).toMatchObject({
      kind: 'command',
      argv: ['cat'],
      input: '{"tool":"{{tool.name}}","event":{{event.json}}}',
    });
    const draft = portableDocumentToDraft(document);
    expect(draft.actions[0].config).toMatchObject({
      kind: 'command',
      inputTemplate: '{"tool":"{{tool.name}}","event":{{event.json}}}',
    });

    const revDoc = parseHookYaml(hookToPortableYaml({ ...definition(), revision: 3 } as PortableHookDefinitionRecord));
    expect((revDoc as { revision?: number }).revision).toBe(3);
    expect(portableDocumentToDraft(revDoc).actions[0].config).toMatchObject({ kind: 'command' });
  });

  it('omits the stdin template when the command does not declare one', () => {
    const document = parseHookYaml(`schema: 1
name: plain
event: tool_calling_before
steps:
  - action:
      kind: command
      argv: ['true']
      cwd: project
      timeout_ms: 1000
      output_limit: 1000
`);
    expect(document.steps[0].action).toMatchObject({ kind: 'command', input: '' });
  });
});
