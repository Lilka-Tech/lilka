/** Recover the existing controlled-fault receipt through a real Cursor ACP parent turn. */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { createTRPCUntypedClient, httpBatchLink } from '@trpc/client';

const folder = resolve(process.env.LILKA_NATIVE_TEST_OUTPUT_DIR ?? 'output/playwright/native-subagent-delivery-recovery/fault');
const path = join(folder, 'fault-agent-recovery.json');
if (existsSync(path)) throw new Error('Real agent recovery was already started; inspect existing run');
const manifest = JSON.parse(readFileSync(join(folder, 'fault-manifest.json'), 'utf8'));
const snapshot = (await (await fetch(manifest.faultControlUrl + '/status')).json()) as any;
const incoming = snapshot.evidence.messages.filter(
  (message: any) =>
    message.conversationId === snapshot.childId && message.role === 'user' && message.providerMetadata?.subagentDelivery?.operationId === snapshot.operationId,
);
if (incoming.length !== 1 || incoming[0].providerMetadata.subagentDelivery.executionStatus !== 'failed')
  throw new Error('Expected one terminal failed logical operation before real-agent recovery');
const receipt = incoming[0].providerMetadata.subagentDelivery;
const args = { subagentId: snapshot.childId, message: `Return exactly ${snapshot.marker}`, operationId: snapshot.operationId, retryFailed: true };
const prompt = `Authorized isolated recovery of a controlled local TCP fault before provider execution. The existing receipt ${receipt.receiptId} failed without executing tools. Discover the actual Lilka native tools if necessary. Call message_subagent EXACTLY ONCE with ${JSON.stringify(args)} to recover that same persisted logical operation. Keep the exact operationId and message. Never call spawn_subagent, spawn_subagent_team, send_message_to_conversation, create a chat, use a terminal or execute files. If the tool returns received/processing, use inspect_subagent_delivery with its actual receiptId until completed or failed; never resend. Report the actual receipt, attempt, message IDs and response. This is recovery of the existing receipt, not a new intentional send.`;
const client = createTRPCUntypedClient({ links: [httpBatchLink({ url: manifest.backendUrl + '/trpc' })] });
const result = (await client.mutation('messageRouter.startConversationGeneration', {
  conversationId: manifest.providers.cursor.roots.single,
  agentId: manifest.providers.cursor.agentId,
  projectId: manifest.projectId,
  userPrompt: prompt,
})) as any;
const record = {
  provider: 'cursor',
  runId: result.runId,
  rootId: manifest.providers.cursor.roots.single,
  childId: snapshot.childId,
  operationId: snapshot.operationId,
  originalReceiptId: receipt.receiptId,
  expectedArgs: args,
  observedAt: new Date().toISOString(),
};
writeFileSync(path, JSON.stringify(record, null, 2));
console.log(JSON.stringify(record));
