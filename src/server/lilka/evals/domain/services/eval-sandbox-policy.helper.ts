import { isAbsolute, relative, resolve } from 'node:path';
import type { EvalSandboxPolicy } from '@/server/shared/types/message-generation.type';

const BLOCKED_SANDBOX_TOOL_NAMES = new Set([
  'send_notification',
  'publish_branch',
  'git_push',
  'work_browser',
  'browser_navigate',
  'browser_click',
  'browser_type',
  'browser_execute',
  'browser_fetch',
  'create_trigger',
  'delete_trigger',
  'update_trigger',
  'install_official_trigger_pack',
]);

const SHELL_TOOL_NAMES = new Set(['run_command', 'run_shell', 'shell_exec', 'bash', 'terminal_exec']);
const PATH_KEYS = ['path', 'file_path', 'filePath', 'target', 'file', 'directory', 'cwd'] as const;
const PUSH_OR_NETWORK_RE = /\bgit\s+(?:push|fetch|pull|clone|remote\s+add)\b|\b(?:curl|wget|nc|netcat|ssh|scp|rsync)\b/i;

function isInsideRoot(rootDir: string, candidate: string): boolean {
  const absRoot = resolve(rootDir);
  const absCandidate = isAbsolute(candidate) ? resolve(candidate) : resolve(absRoot, candidate);
  const rel = relative(absRoot, absCandidate);
  return rel === '' || (!rel.startsWith('..') && !isAbsolute(rel));
}

function checkShellCommandAllowed(
  policy: EvalSandboxPolicy,
  toolName: string,
  input: Record<string, unknown>,
): { allowed: true } | { allowed: false; reason: string } {
  if (!policy.allowShell) {
    return { allowed: false, reason: `Eval sandbox blocked shell execution ("${toolName}") because allowShell=false.` };
  }
  const cmd = String(input.command ?? input.cmd ?? input.CommandLine ?? input.script ?? '');
  if (!policy.allowNetwork && PUSH_OR_NETWORK_RE.test(cmd)) {
    return { allowed: false, reason: 'Eval sandbox blocked git push / network command.' };
  }
  if (/(?:^|\s)(?:\/etc\/|\/Users\/|~\/|\.\.\/)/.test(cmd)) {
    for (const match of cmd.matchAll(/(?:^|\s)((?:\/|\.\.\/|~\/)[^\s"'`]+)/g)) {
      const token = match[1];
      if (token && !isInsideRoot(policy.rootDir, token)) {
        return { allowed: false, reason: `Eval sandbox blocked shell path escape: ${token}` };
      }
    }
  }
  return { allowed: true };
}

function checkInputPathsInsideRoot(rootDir: string, input: Record<string, unknown>): { allowed: true } | { allowed: false; reason: string } {
  for (const key of PATH_KEYS) {
    const raw = input[key];
    if (typeof raw === 'string' && raw.trim() && !isInsideRoot(rootDir, raw.trim())) {
      return { allowed: false, reason: `Eval sandbox blocked path escape on "${key}": ${raw}` };
    }
  }
  return { allowed: true };
}

export function assertEvalSandboxToolCallAllowed(
  policy: EvalSandboxPolicy,
  toolName: string,
  args: unknown,
): { allowed: true } | { allowed: false; reason: string } {
  if (!policy.enabled) return { allowed: true };
  const lowered = toolName.toLowerCase();

  if (BLOCKED_SANDBOX_TOOL_NAMES.has(lowered) || lowered.startsWith('mcp__') || lowered.startsWith('work_browser_')) {
    return { allowed: false, reason: `Eval sandbox blocked side-effect tool "${toolName}".` };
  }
  if (
    policy.allowedTools &&
    policy.allowedTools.length > 0 &&
    !['list_tools', 'search_tools', 'execute_tools'].includes(lowered) &&
    !policy.allowedTools.includes(toolName)
  ) {
    return { allowed: false, reason: `Eval sandbox denied tool "${toolName}" (not in suite allowedTools).` };
  }

  const input = args && typeof args === 'object' ? (args as Record<string, unknown>) : {};
  if (SHELL_TOOL_NAMES.has(lowered)) {
    const shellCheck = checkShellCommandAllowed(policy, toolName, input);
    if (!shellCheck.allowed) return shellCheck;
  }
  return checkInputPathsInsideRoot(policy.rootDir, input);
}
