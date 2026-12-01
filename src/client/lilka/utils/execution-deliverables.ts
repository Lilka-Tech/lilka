import type { AgentMsgToolCall } from '@/client/lilka/components/molecules/AgentMsg/AgentMsg.helpers';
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
  file_write: 'Gravação',
  file_create: 'Criação ou truncamento',
  file_append: 'Acréscimo',
  file_replace_text: 'Substituição',
  file_edit_range: 'Edição',
  file_copy: 'Cópia',
  file_move: 'Movimentação',
  file_delete: 'Exclusão',
};

/** Only this message's recorded calls are evidence. Never inspect Git or infer effects from prose. */
export function executionDeliverables(calls: AgentMsgToolCall[]): ExecutionDeliverable[] {
  return calls.flatMap((call): ExecutionDeliverable[] => {
    const input = object(call.input);
    const output = object(call.out);
    const inferred = inferToolOutputStatus(call.out);
    const failed =
      call.status === 'error' ||
      call.status === 'denied' ||
      Boolean(call.errorMessage) ||
      inferred === 'error' ||
      inferred === 'denied' ||
      output.success === false;
    const finished = call.status === 'done' && call.out !== undefined && !call.awaitingConfirmation;
    if (call.name === 'run_validation') {
      const passed = finished && !failed && output.passed === true && output.exitCode === 0;
      return [
        {
          call,
          kind: 'validation',
          label: typeof input.label === 'string' ? input.label : typeof input.command === 'string' ? input.command : 'Validação',
          passed,
        },
      ];
    }
    const action = Object.hasOwn(fileActions, call.name) ? fileActions[call.name] : undefined;
    if (action) {
      const path = input.to ?? input.path;
      if (typeof path !== 'string' || !path.trim()) return [{ call, kind: 'pending', label: `${action}: caminho não registrado` }];
      return [{ call, kind: finished && !failed ? 'file' : 'pending', label: `${action}: ${path}`, path }];
    }
    if (finished && !failed && Array.isArray(output.files)) {
      const changes: Record<string, string> = { created: 'Criação informada', modified: 'Alteração informada', deleted: 'Exclusão informada' };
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
