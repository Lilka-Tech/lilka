import type { AgencyOutcomeLabel } from '@/server/shared/constants/agency-final-step.constants';
import { isAgencyOutcomeLabel } from '@/server/shared/constants/agency-final-step.constants';

export type ParsedSendTask = {
  instruction: string;
  targetStepId?: string | null;
  label?: AgencyOutcomeLabel | null;
};

export function parseSendTasksFromModelOutput(output: string): ParsedSendTask[] {
  const tasks: ParsedSendTask[] = [];
  for (const block of extractJsonBlocks(output)) {
    tasks.push(...parseSendTasksFromJsonValue(block));
  }
  if (tasks.length > 0) return dedupeSendTasks(tasks);

  const inline = output.match(/send_task\s*[\({][\s\S]*?(?:targetStepId|target_step_id)\s*[:=]\s*["']([^"']+)["']/i);
  if (inline) {
    const instructionMatch = output.match(/instruction\s*[:=]\s*["']([^"']+)["']/i);
    tasks.push({
      instruction: instructionMatch?.[1] ?? output.trim(),
      targetStepId: inline[1],
      label: parseLabel(output),
    });
  }
  return dedupeSendTasks(tasks);
}

function dedupeSendTasks(tasks: ParsedSendTask[]): ParsedSendTask[] {
  const seen = new Set<string>();
  return tasks.filter((task) => {
    const key = `${task.targetStepId ?? ''}:${task.instruction}:${task.label ?? ''}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function extractJsonBlocks(text: string): unknown[] {
  const blocks: unknown[] = [];
  const fenced = text.matchAll(/```(?:json)?\s*([\s\S]*?)```/gi);
  for (const match of fenced) {
    try {
      blocks.push(JSON.parse(match[1].trim()));
    } catch {
      /* ignore malformed fenced json */
    }
  }
  const inline = text.match(/\{[\s\S]*\}/g) ?? [];
  for (const candidate of inline) {
    try {
      blocks.push(JSON.parse(candidate));
    } catch {
      /* ignore malformed inline json */
    }
  }
  return blocks;
}

function parseSendTasksFromJsonValue(value: unknown): ParsedSendTask[] {
  if (!value || typeof value !== 'object') return [];
  const record = value as Record<string, unknown>;
  if (Array.isArray(record.sendTasks)) return record.sendTasks.flatMap((item) => normalizeSendTask(item)).filter(Boolean) as ParsedSendTask[];
  if (Array.isArray(record.send_task)) return record.send_task.flatMap((item) => normalizeSendTask(item)).filter(Boolean) as ParsedSendTask[];
  if (record.tool === 'send_task' || record.name === 'send_task') {
    const normalized = normalizeSendTask(record.args ?? record.input ?? record);
    return normalized ? [normalized] : [];
  }
  if ('targetStepId' in record || 'target_step_id' in record || 'instruction' in record) {
    const normalized = normalizeSendTask(record);
    return normalized ? [normalized] : [];
  }
  return [];
}

function normalizeSendTask(value: unknown): ParsedSendTask | null {
  if (!value || typeof value !== 'object') return null;
  const record = value as Record<string, unknown>;
  const instruction = typeof record.instruction === 'string' ? record.instruction.trim() : '';
  const targetStepId =
    typeof record.targetStepId === 'string'
      ? record.targetStepId
      : typeof record.target_step_id === 'string'
        ? record.target_step_id
        : null;
  const label = isAgencyOutcomeLabel(record.label) ? record.label : isAgencyOutcomeLabel(record.outcome) ? record.outcome : null;
  if (!instruction && !targetStepId) return null;
  return { instruction: instruction || 'Continue with routed work.', targetStepId, label };
}

function parseLabel(text: string): AgencyOutcomeLabel | null {
  const match = text.match(/label\s*[:=]\s*["']([^"']+)["']/i);
  return isAgencyOutcomeLabel(match?.[1]) ? match[1] : null;
}
