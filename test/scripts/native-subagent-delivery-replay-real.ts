/** Reopen a sanitized completed fault snapshot and prove durable replay performs no inference. */
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { isolateServerRuntime } from '../e2e/lilka/isolated-server-runtime';

const directory = process.env.LILKA_NATIVE_FAULT_REPLAY_DIR;
if (!directory) throw new Error('Set LILKA_NATIVE_FAULT_REPLAY_DIR to the completed fault evidence folder');
const folder = resolve(directory);
const evidence = JSON.parse(readFileSync(join(folder, 'fault-evidence.json'), 'utf8'));
const manifest = JSON.parse(readFileSync(join(folder, 'fault-manifest.json'), 'utf8'));
const runtime = isolateServerRuntime();
const databasePath = join(runtime.directory, 'replay.sqlite');
copyFileSync(join(folder, 'validation-sanitized.sqlite'), databasePath);
const { createChatE2EServer } = await import('../e2e/lilka/chat/setup');
const { DataSource } = await import('typeorm');
const { AiContract } = await import('@/server/lilka/messages/domain/contracts/ai.contract');
const { SubagentMessageDispatcherContract } = await import('@/server/lilka/messages/domain/contracts/subagent-message-dispatcher.contract');
const { app } = await createChatE2EServer({ realProvider: true, databasePath });
const db = app.get(DataSource);
const workspace = join(runtime.directory, 'workspace');
mkdirSync(workspace, { recursive: true });
await db.getRepository('ProjectEntity').update(manifest.projectId, { localFolderPath: workspace });
const settings = (await db.getRepository('UserSettingsEntity').find())[0] as any;
if (settings.activeAccountId !== null) throw new Error('Expected stable local principal in snapshot');
let modelResolutions = 0;
(app.get(AiContract) as any).aiPort.getModelInstanceAsync = async () => {
  modelResolutions++;
  throw new Error('UNEXPECTED_PROVIDER_DURING_DURABLE_REPLAY');
};
const before = await db.query('SELECT count(*) count FROM message_entity');
const result = await app.get(SubagentMessageDispatcherContract).dispatch({
  callerConversationId: manifest.providers.cursor.roots.single,
  subagentId: evidence.childId,
  message: `Return exactly ${evidence.marker}`,
  operationId: evidence.operationId,
  accountUserId: settings.id,
  maxWaitMs: 1000,
});
const after = await db.query('SELECT count(*) count FROM message_entity');
const passed = result.executionStatus === 'completed' && result.text === evidence.marker && modelResolutions === 0 && before[0].count === after[0].count;
writeFileSync(
  join(folder, 'restart-replay.json'),
  JSON.stringify(
    { passed, result, modelResolutions, messageCountBefore: before[0].count, messageCountAfter: after[0].count, reopenedSanitizedDatabase: true },
    null,
    2,
  ),
);
console.log(JSON.stringify({ passed, modelResolutions, messageCount: after[0].count }));
await app.close();
process.exit(passed ? 0 : 1);
