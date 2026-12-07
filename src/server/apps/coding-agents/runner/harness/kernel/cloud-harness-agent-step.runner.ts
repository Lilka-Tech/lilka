import type { CloudModelAdapter, CloudToolAdapter } from '@/server/apps/coding-agents/cloud/domain/cloud-runtime';
import { type ParsedSendTask, parseSendTasksFromModelOutput } from '@/server/apps/coding-agents/runner/harness/kernel/engine/send-task-parser';
import { parseToolCallsFromModelOutput } from '@/server/apps/coding-agents/runner/harness/kernel/engine/tool-call-parser';
import { redactCloudValue } from '@/server/shared/cloud/cloud-redaction';
import { isAgencyOutcomeLabel } from '@/server/shared/constants/agency-final-step.constants';

const DEFAULT_MAX_TOOL_ROUNDS = 8;
const MAX_TOOL_CALLS_PER_ROUND = 8;
const MAX_TOOL_RESULT_BYTES = 16_384;
const MAX_CONVERSATION_BYTES = 256_000;

export async function runCloudAgentStepWithTools(input: {
  model: CloudModelAdapter;
  systemPrompt: string;
  promptInput: string;
  stepTools: Map<string, CloudToolAdapter>;
  signal?: AbortSignal;
  modelRequirement?: string;
  forceSendTaskHandoff?: boolean;
  maxToolRounds?: number;
  knownSecrets?: string[];
}): Promise<{ output: string; sendTasks?: ParsedSendTask[]; usage?: Record<string, number> }> {
  const maxRounds = input.maxToolRounds ?? DEFAULT_MAX_TOOL_ROUNDS;
  const toolNames = [...input.stepTools.keys()].sort();
  const toolGuide = toolNames.length
    ? `\n\nAvailable tools: ${toolNames.join(', ')}. To call a tool, respond with JSON {"toolCalls":[{"name":"tool_name","input":{}}]}. For routing, call tool "send_task" with {instruction,targetStepId,label?} or include sendTasks in the final JSON.`
    : '';
  let conversation = input.promptInput;
  let lastText = '';
  let sendTasks: ParsedSendTask[] | undefined;
  const usage: Record<string, number> = {};

  for (let round = 0; round < maxRounds; round += 1) {
    if (input.signal?.aborted) throw new Error('Harness runtime execution aborted');
    const routingHint =
      input.forceSendTaskHandoff && round === maxRounds - 1 ? '\n\nRespond with JSON containing sendTasks: [{ instruction, targetStepId, label? }].' : '';
    const result = await input.model.generate({
      system: input.systemPrompt,
      prompt: truncateConversation(`${conversation}${toolGuide}${routingHint}`),
      modelRequirement: input.modelRequirement,
      signal: input.signal,
    });
    lastText = result.text;
    mergeUsage(usage, result.usage);
    const toolCalls = parseToolCallsFromModelOutput(result.text).slice(0, MAX_TOOL_CALLS_PER_ROUND);
    if (toolCalls.length === 0) {
      sendTasks = parseSendTasksFromModelOutput(result.text);
      break;
    }

    const toolResults: Array<{ name: string; result: unknown }> = [];
    for (const call of toolCalls) {
      if (input.signal?.aborted) throw new Error('Harness runtime execution aborted');
      if (call.name === 'send_task') {
        const parsed = parseSendTaskToolInput(call.input);
        if (parsed) sendTasks = [...(sendTasks ?? []), parsed];
        toolResults.push({ name: 'send_task', result: { ok: true } });
        continue;
      }
      const tool = input.stepTools.get(call.name);
      if (!tool) throw new Error(`runtime capability missing: ${call.name}`);
      const toolResult = await raceWithAbort(input.signal, () => tool.call(call.name, call.input));
      toolResults.push({
        name: call.name,
        result: truncateToolResult(redactCloudValue(toolResult, input.knownSecrets ?? [])),
      });
    }
    conversation = `${input.promptInput}\n\nTool results (round ${round + 1}):\n${JSON.stringify(toolResults)}`;
    if (sendTasks?.length) break;
  }

  if (!sendTasks?.length) sendTasks = parseSendTasksFromModelOutput(lastText);
  return { output: lastText, sendTasks, usage };
}

async function raceWithAbort<T>(signal: AbortSignal | undefined, task: () => Promise<T>): Promise<T> {
  if (!signal) return task();
  if (signal.aborted) throw new Error('Harness runtime execution aborted');
  return Promise.race([
    task(),
    new Promise<T>((_, reject) => {
      signal.addEventListener('abort', () => reject(new Error('Harness runtime execution aborted')), { once: true });
    }),
  ]);
}

function truncateConversation(value: string): string {
  const bytes = Buffer.byteLength(value);
  if (bytes <= MAX_CONVERSATION_BYTES) return value;
  return value.slice(0, MAX_CONVERSATION_BYTES);
}

function truncateToolResult(value: unknown): unknown {
  const serialized = JSON.stringify(value);
  if (Buffer.byteLength(serialized) <= MAX_TOOL_RESULT_BYTES) return value;
  return { truncated: true, preview: serialized.slice(0, MAX_TOOL_RESULT_BYTES) };
}

function parseSendTaskToolInput(input: Record<string, unknown>): ParsedSendTask | null {
  const instruction = typeof input.instruction === 'string' ? input.instruction.trim() : '';
  const targetStepId = typeof input.targetStepId === 'string' ? input.targetStepId : typeof input.target_step_id === 'string' ? input.target_step_id : null;
  const label = isAgencyOutcomeLabel(input.label) ? input.label : isAgencyOutcomeLabel(input.outcome) ? input.outcome : null;
  if (!instruction && !targetStepId) return null;
  return { instruction: instruction || 'Continue with routed work.', targetStepId, label };
}

function mergeUsage(target: Record<string, number>, source?: Record<string, number>): void {
  if (!source) return;
  for (const [key, value] of Object.entries(source)) {
    if (typeof value === 'number' && Number.isFinite(value)) target[key] = (target[key] ?? 0) + value;
  }
}
