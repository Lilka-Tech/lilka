import { defineHook } from '@dotagents/sdk';

const BLOCKED_GIT_OPS = [/\bgit\s+push\s+(?:--force|-f)\b/i, /\bgit\s+reset\s+--hard\b/i];

export default defineHook({
  name: 'lilka_commit_guard',
  description: 'Project-local hook preventing force-push or hard-reset commands on this repository.',
  event: 'tool_calling_before',
  tags: ['project', 'git', 'safety'],
  match: { toolName: ['run_command', 'run_shell', 'git_push', 'git_reset_hard'] },
  onFailure: 'stop',
  async run(event, ctx) {
    const serialized = JSON.stringify(event.toolInput ?? {});
    if (event.toolName === 'git_reset_hard' || BLOCKED_GIT_OPS.some((pattern) => pattern.test(serialized))) {
      return {
        block: {
          reason: `Blocked destructive git operation (${event.toolName}) by lilka_commit_guard for ${ctx.actor.name}.`,
        },
      };
    }
  },
});
