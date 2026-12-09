import { expect, it } from 'bun:test';
import { claudeHooksToDotAgents } from '@/server/shared/dotagents';

it('feeds the canonical event payload to the translated command stdin', () => {
  const { hooks, diagnostics } = claudeHooksToDotAgents({
    hooks: {
      PreToolUse: [{ matcher: 'Bash', hooks: [{ type: 'command', command: 'guard.sh' }] }],
    },
  });

  expect(diagnostics).toEqual([]);
  expect(hooks).toHaveLength(1);
  expect(hooks[0].steps[0].action).toMatchObject({ kind: 'command', argv: ['sh', '-c', 'guard.sh'], input: '{{event.json}}' });
});
