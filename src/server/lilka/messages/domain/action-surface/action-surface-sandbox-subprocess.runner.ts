import { resolve, sep } from 'node:path';
import type { WorkspaceCommandSafetyService } from '@/server/shared/services/workspace-command-safety.service';
import { resolveSandboxEntryPath } from './action-surface-sandbox-handler.loader';

/** Mirrors custom-tool script launch: sandbox-exec wrapper + workspace-scoped cwd when available. */
export function sandboxHandlerLaunchCommand(
  workspaceSafety: WorkspaceCommandSafetyService,
  workspaceRoot: string,
  componentDir: string,
  sandboxEntry: string,
): { command: string; args: string[]; cwd: string; env: Record<string, string> } {
  const entryPath = resolveSandboxEntryPath(componentDir, sandboxEntry);
  const cwd = resolve(componentDir);
  if (cwd !== resolve(workspaceRoot) && !cwd.startsWith(`${resolve(workspaceRoot)}${sep}`)) {
    throw new Error('Action surface component directory must stay inside the workspace root');
  }
  const sandbox = workspaceSafety.sandboxProcess(workspaceRoot, [], [componentDir]);
  return {
    command: sandbox.shell,
    args: [...sandbox.args, process.execPath, entryPath],
    cwd,
    env: { ...sandbox.env },
  };
}
