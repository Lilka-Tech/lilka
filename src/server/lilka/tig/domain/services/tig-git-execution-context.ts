import { AsyncLocalStorage } from 'node:async_hooks';

type TigGitExecutionContext = { shellCommand?: string };
const storage = new AsyncLocalStorage<TigGitExecutionContext>();

export function runInTigGitExecutionContext<T>(context: TigGitExecutionContext, operation: () => Promise<T>): Promise<T> {
  return storage.run(context, operation);
}

export function isTigShellCommandAuthorized(command: string): boolean {
  return storage.getStore()?.shellCommand === command;
}
