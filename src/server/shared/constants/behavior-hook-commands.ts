export const LILKA_SESSION_CONTEXT_COMMAND = '@lilka/session-context';

export function isSessionContextCommand(command: string): boolean {
  return command.trim() === LILKA_SESSION_CONTEXT_COMMAND;
}
