/** Resume only an unexecuted parent follow-up after its existing leader receipt completed. */
import { readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { createTRPCUntypedClient, httpBatchLink } from '@trpc/client';

const folder = resolve(process.env.LILKA_NATIVE_TEST_OUTPUT_DIR ?? 'output/playwright/native-subagent-leader-team');
const manifest = JSON.parse(readFileSync(join(folder, 'manifest.json'), 'utf8'));
const evidence = (await (await fetch(`${manifest.uiUrl}/__validation/status`)).json()) as any;
const provider = process.argv[2] ?? 'cursor';
const scenario = process.argv[3] ?? 'team';
if (!['single', 'team'].includes(scenario)) throw new Error('Use single or team');
const start = evidence.started.find((item: any) => item.provider === provider && item.scenario === scenario);
if (!start) throw new Error('No existing team execution');
const config = manifest.providers[provider];
const rootId = config.roots[scenario];
const leaders = evidence.conversations.filter(
  (item: any) => item.parentConversationId === rootId && item.targetId === (scenario === 'team' ? manifest.leaderAgentId : manifest.singleAgentId),
);
if (leaders.length !== 1) throw new Error('Expected one existing direct leader');
const leader = leaders[0];
const rootParts = evidence.messages
  .filter((message: any) => message.conversationId === rootId && !message.contextExcluded)
  .flatMap((message: any) => message.streamParts ?? []);
function declaredNames(input: any): string[] {
  if (typeof input === 'string') {
    try {
      return declaredNames(JSON.parse(input));
    } catch {
      return [];
    }
  }
  if (Array.isArray(input)) return input.flatMap(declaredNames);
  if (!input || typeof input !== 'object') return [];
  return [input.toolName, input.name, ...Object.values(input).flatMap(declaredNames)].filter((value: any) => typeof value === 'string');
}
if (
  rootParts.some(
    (part: any) => part.type === 'tool-call' && [part.toolName, ...declaredNames(part.input)].some((name) => /(?:^|[/: ])message_subagent$/.test(name)),
  )
)
  throw new Error('Parent already called message_subagent; never resend');
const initial = evidence.messages.find(
  (message: any) =>
    message.conversationId === leader.id &&
    message.role === 'user' &&
    message.providerMetadata?.subagentDelivery?.conversationMessage?.sourceConversationId === rootId,
);
const receipt = initial?.providerMetadata?.subagentDelivery;
if (receipt?.executionStatus !== 'completed') throw new Error('Existing leader spawn is not confirmed completed');
const marker = start.marker;
const followup =
  scenario === 'single'
    ? `Return exactly ${marker}FOLLOW1`
    : `Continue the existing review. Use message_subagent exactly once per existing worker child: send "Return exactly ${marker}FOLLOW1" to Analista de contratos and "Return exactly ${marker}FOLLOW2" to Revisor de testes. Use their existing actual child UUIDs; do not spawn new workers. Inspect actual results and submit_result with a concise synthesis including both returned FOLLOW markers and marker ${marker}LEADERFOLLOW. Do not fabricate responses. Do not resend any completed or failed request.`;
const prompt = `Resume the authorized isolated validation at its single UNEXECUTED follow-up step. Existing spawn invocation ${start.invocationId} completed; child ${leader.id}, receipt ${receipt.receiptId}. Inspect its existing delivery first with inspect_subagent_delivery. Do NOT call spawn_subagent or spawn_subagent_team or create any chats. If confirmed completed, call message_subagent EXACTLY ONCE to child ${leader.id} with message ${JSON.stringify(followup)}. If that message returns received/processing, inspect_subagent_delivery using its real receiptId until terminal; never resend. Report current received/completed/failed statuses honestly. Preserve all actual prior attempt history.`;
const client = createTRPCUntypedClient({ links: [httpBatchLink({ url: manifest.backendUrl + '/trpc' })] });
const result = (await client.mutation('messageRouter.startConversationGeneration', {
  conversationId: rootId,
  agentId: config.agentId,
  projectId: manifest.projectId,
  userPrompt: prompt,
})) as any;
const record = {
  provider,
  scenario,
  rootId,
  leaderId: leader.id,
  originalInvocationId: start.invocationId,
  originalReceiptId: receipt.receiptId,
  runId: result.runId,
  purpose: 'Only the previously unexecuted parent follow-up; no native spawn resend',
  observedAt: new Date().toISOString(),
};
let previous: any[] = [];
try {
  previous = JSON.parse(readFileSync(join(folder, 'continuation-runs.json'), 'utf8'));
} catch {}
writeFileSync(join(folder, 'continuation-runs.json'), JSON.stringify([...previous, record], null, 2));
console.log(JSON.stringify(record));
