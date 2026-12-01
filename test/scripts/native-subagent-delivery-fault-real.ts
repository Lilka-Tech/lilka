/** Opt-in deterministic transport-fault integration. Real recovery inference, no provider replay. */

import { once } from 'node:events';
import { writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { join } from 'node:path';
import { AiContract } from '@/server/lilka/messages/domain/contracts/ai.contract';
import { SubagentMessageDispatcherContract } from '@/server/lilka/messages/domain/contracts/subagent-message-dispatcher.contract';
import { PersistedSubagentService } from '@/server/lilka/messages/domain/services/persisted-subagent.service';
import { providerFetch } from '@/server/shared/modules/ai/provider-fetch';
import type { UUID } from '@/server/shared/types/uuid';
import { nativeValidationRuntime as fixture } from './native-subagent-persisted-real';

const { app, db, outputDirectory, providers, singleAgent, ownerId } = fixture;
const marker = 'FAULTFOLLOWRESET42';
const operationId = 'controlled-reset-follow-operation-v1';
const observations: Array<Record<string, unknown>> = [];
let injected = false;
let realFollowCalls = 0;
let childId: UUID | undefined;
const resetServer = createServer((request) => {
  observations.push({ event: 'localTcpReset', at: new Date().toISOString() });
  request.socket.destroy();
});
resetServer.listen(0, '127.0.0.1');
await once(resetServer, 'listening');
const address = resetServer.address();
if (!address || typeof address === 'string') throw new Error('Missing reset endpoint');
const aiPort = (app.get(AiContract) as any).aiPort;
const resolveModel = aiPort.getModelInstanceAsync.bind(aiPort);
aiPort.getModelInstanceAsync = async (config: any) => {
  const model = await resolveModel(config);
  return new Proxy(model, {
    get(target, key) {
      const original = Reflect.get(target, key, target);
      if (key !== 'doGenerate' || typeof original !== 'function') return original;
      return async (...args: any[]) => {
        const prompt = JSON.stringify(args[0]?.prompt ?? []);
        const isFollow =
          config.name === process.env.LILKA_NATIVE_TEST_MODEL &&
          prompt.includes(marker) &&
          !prompt.includes('Evaluate the user request and candidate outputs against the criteria');
        if (isFollow && !injected) {
          injected = true;
          observations.push({ event: 'injectedBeforeProvider', at: new Date().toISOString(), realProviderCalled: false });
          // Only synthetic bytes reach our own reset endpoint. Provider headers/key never leave this branch.
          await providerFetch(`http://127.0.0.1:${address.port}/reset`, { method: 'POST', body: 'synthetic-before-provider', signal: args[0]?.abortSignal });
          throw new Error('CONTROLLED_RESET_DID_NOT_FAIL');
        }
        if (isFollow) {
          realFollowCalls++;
          observations.push({ event: 'realRecoveryInference', at: new Date().toISOString() });
        }
        return original.apply(target, args);
      };
    },
  });
};
const dispatcher = app.get(SubagentMessageDispatcherContract);
const results: Array<Record<string, unknown>> = [];
const snapshot = async () => {
  const evidence = await fixture.evidence();
  const value = { marker, operationId, childId, injected, realFollowCalls, observations, results, evidence };
  writeFileSync(join(outputDirectory, 'fault-evidence.json'), JSON.stringify(value, null, 2));
  return value;
};
const faultControl = Bun.serve({
  hostname: '127.0.0.1',
  port: 0,
  async fetch(request) {
    try {
      const path = new URL(request.url).pathname;
      if (path === '/status') return Response.json(await snapshot());
      if (request.method !== 'POST') return new Response('Not found', { status: 404 });
      if (path === '/create') {
        if (childId) throw new Error('Fault fixture already created');
        const child = await app.get(PersistedSubagentService).create({
          parentConversationId: providers.cursor.roots.single,
          targetAgentId: singleAgent.id,
          title: 'Revisor de recuperação',
          accountUserId: ownerId,
        });
        childId = child.id;
        await snapshot();
        return Response.json({ childId });
      }
      if (!childId) throw new Error('Create fault fixture first');
      const base = { callerConversationId: providers.cursor.roots.single, subagentId: childId, accountUserId: ownerId, maxWaitMs: 35000 };
      if (path === '/initial') {
        const result = await dispatcher.dispatch({ ...base, message: 'Return exactly FAULTINITIALREADY42', operationId: 'controlled-reset-initial-v1' });
        results.push({ step: 'initial', result });
        await snapshot();
        return Response.json(result);
      }
      if (path === '/fail') {
        if (injected) throw new Error('Fault injection was already consumed; inspect the existing receipt');
        const result = await dispatcher.dispatch({ ...base, message: `Return exactly ${marker}`, operationId });
        results.push({ step: 'failedAttempt', result });
        await snapshot();
        return Response.json(result);
      }
      if (path === '/recover-concurrent') {
        const input = { ...base, message: `Return exactly ${marker}`, operationId, retryFailed: true };
        const result = await Promise.all([dispatcher.dispatch(input), dispatcher.dispatch(input)]);
        results.push({ step: 'concurrentRecovery', result });
        await snapshot();
        return Response.json(result);
      }
      if (path === '/replay') {
        const result = await dispatcher.dispatch({ ...base, message: `Return exactly ${marker}`, operationId });
        results.push({ step: 'completedReplay', result });
        await snapshot();
        return Response.json(result);
      }
      return new Response('Not found', { status: 404 });
    } catch (error) {
      await snapshot();
      return Response.json({ error: error instanceof Error ? error.message : String(error) }, { status: 500 });
    }
  },
});
writeFileSync(
  join(outputDirectory, 'fault-manifest.json'),
  JSON.stringify(
    { ...fixture.manifest, validationMode: 'real-native-delivery-fault', faultControlUrl: `http://127.0.0.1:${faultControl.port}`, marker, operationId },
    null,
    2,
  ),
);
await snapshot();
console.log(JSON.stringify({ faultReady: true, faultControlUrl: `http://127.0.0.1:${faultControl.port}` }));
