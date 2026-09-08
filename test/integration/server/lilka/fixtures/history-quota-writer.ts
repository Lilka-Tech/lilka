import 'reflect-metadata';
import { writeFile } from 'node:fs/promises';
import { HistoryStatusOutbox } from '@/client/lilka/electron/history-status-outbox';
import {
  HistoryPrivateStorageService,
  HistoryStorageBusyError,
  HistoryStorageCapacityError,
} from '@/server/lilka/memories/domain/services/history-private-storage.service';

const [resources, owner, artifact, ready, mode = 'server'] = process.argv.slice(2);
if (!resources || !owner || !artifact || !ready) throw new Error('Missing fixture arguments');
(process as NodeJS.Process & { resourcesPath?: string }).resourcesPath = resources;
const storage = new HistoryPrivateStorageService();
if (!['server', 'status'].includes(mode)) throw new Error('Invalid writer mode');
const outbox = new HistoryStatusOutbox(resources);
const event = {
  id: crypto.randomUUID(),
  deviceId: crypto.randomUUID(),
  sessionId: crypto.randomUUID(),
  policyVersion: 1,
  observedAt: new Date().toISOString(),
  state: 'permission-required' as const,
};
const publish = () => (mode === 'status' ? outbox.stage(owner, event, Date.now(), 512) : storage.write(owner, artifact, 'x'.repeat(510), 512));
await writeFile(ready, 'ready', { flag: 'wx' });
if ((await Bun.stdin.text()) !== 'go') throw new Error('Invalid fixture start signal');
const deadline = Date.now() + 5000;
for (;;) {
  try {
    await publish();
    // A lost receipt retry must remain successful with no free capacity.
    await publish();
    console.log('written');
    break;
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (error instanceof HistoryStorageCapacityError || code === 'HISTORY_STORAGE_CAPACITY') {
      console.log('capacity');
      break;
    }
    if ((!(error instanceof HistoryStorageBusyError) && code !== 'HISTORY_STORAGE_BUSY') || Date.now() >= deadline) throw error;
    await Bun.sleep(10);
  }
}
