import type { AgentMsgToolCall } from '@/client/lilka/components/molecules/AgentMsg/AgentMsg.helpers';
import { t as uiText } from '@/client/lilka/i18n';
import { inferToolOutputStatus } from './infer-tool-output-status';

export interface ExecutionDeliverable {
  call: AgentMsgToolCall;
  kind: 'file' | 'validation' | 'pending';
  label: string;
  path?: string;
  passed?: boolean;
}

function object(text?: string): Record<string, unknown> {
  try {
    const parsed = JSON.parse(text ?? 'null');
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

const fileActions: Record<string, string> = {
  file_write: uiText('utils.write.2520bc'),
  file_create: uiText('utils.creation.or.truncation.1a64f9'),
  file_append: uiText('utils.append.041665'),
  file_replace_text: uiText('utils.replacement.4361c5'),
  file_edit_range: uiText('utils.edit.0c4a8a'),
  file_copy: uiText('utils.copy.91bee3'),
  file_move: uiText('utils.move.912692'),
  file_delete: uiText('utils.delete.85e468'),
};

/** Only this message's recorded calls are evidence. Never inspect Git or infer effects from prose. */
export function executionDeliverables(calls: AgentMsgToolCall[]): ExecutionDeliverable[] {
  return calls.flatMap((call): ExecutionDeliverable[] => {
    const input = object(call.input);
    const output = object(call.out);
    const inferred = inferToolOutputStatus(call.out);
    const failed = call.status === 'error' || call.status === 'denied' || Boolean(call.errorMessage) || inferred === 'error' || inferred === 'denied';
    const finished = call.status === 'done' && call.out !== undefined && !call.awaitingConfirmation;
    if (call.name === 'run_validation') {
      const passed = finished && !failed && output.passed === true && output.exitCode === 0;
      return [
        {
          call,
          kind: 'validation',
          label: typeof input.label === 'string' ? input.label : typeof input.command === 'string' ? input.command : uiText('chat.validation.a5089c'),
          passed,
        },
      ];
    }
    const action = Object.hasOwn(fileActions, call.name) ? fileActions[call.name] : undefined;
    if (action) {
      const path = input.to ?? input.path;
      if (typeof path !== 'string' || !path.trim()) return [{ call, kind: 'pending', label: uiText('utils.path.not.recorded.1c9777', { value0: action }) }];
      return [{ call, kind: finished && !failed ? 'file' : 'pending', label: `${action}: ${path}`, path }];
    }
    if (finished && !failed && Array.isArray(output.files)) {
      const changes: Record<string, string> = {
        created: uiText('utils.reported.creation.35e426'),
        modified: uiText('utils.reported.change.b84f90'),
        deleted: uiText('utils.reported.deletion.b30da9'),
      };
      return output.files.flatMap((file): ExecutionDeliverable[] => {
        if (!file || typeof file !== 'object' || typeof file.path !== 'string' || !Object.hasOwn(changes, file.change)) return [];
        return [{ call, kind: 'file', label: `${changes[file.change]}: ${file.path}`, path: file.change === 'deleted' ? undefined : file.path }];
      });
    }
    return failed || call.status === 'running' || call.awaitingConfirmation ? [{ call, kind: 'pending', label: call.name }] : [];
  });
}

/** Lexical precheck only. The filesystem endpoint must also enforce realpath/symlink boundaries. */
export function recordedFileInsideProject(path: string, root: string): boolean {
  // biome-ignore lint/suspicious/noControlCharactersInRegex: Explicit control-byte rejection is part of the path/text safety boundary.
  if (!path.startsWith('/') || !root.startsWith('/') || /[\u0000-\u001f\\]/.test(path + root)) return false;
  if (path.split('/').some((segment) => segment === '..' || segment === '.') || root.split('/').some((segment) => segment === '..')) return false;
  const boundary = root.replace(/\/+$/, '');
  return Boolean(boundary) && path.startsWith(`${boundary}/`);
}
