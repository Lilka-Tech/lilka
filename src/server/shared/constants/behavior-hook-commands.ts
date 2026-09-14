export const LILKA_BEHAVIOR_HOOK_COMMAND_PREFIX = '@lilka/behavior-hook run';
export const LILKA_SESSION_CONTEXT_COMMAND = '@lilka/session-context';

export function behaviorHookRunCommand(behaviorKey: string): string {
  return `${LILKA_BEHAVIOR_HOOK_COMMAND_PREFIX} ${behaviorKey}`;
}

export function parseBehaviorHookRunCommand(command: string): string | null {
  const trimmed = command.trim();
  if (!trimmed.startsWith(LILKA_BEHAVIOR_HOOK_COMMAND_PREFIX)) return null;
  const behaviorKey = trimmed.slice(LILKA_BEHAVIOR_HOOK_COMMAND_PREFIX.length).trim();
  return behaviorKey || null;
}

export function isSessionContextCommand(command: string): boolean {
  return command.trim() === LILKA_SESSION_CONTEXT_COMMAND;
}
