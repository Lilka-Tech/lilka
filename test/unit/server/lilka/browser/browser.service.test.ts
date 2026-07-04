import { describe, expect, it } from 'bun:test';
import { BROWSER_HEARTBEAT_TYPE } from '@/server/lilka/browser/browser.constants';
import { BrowserService } from '@/server/lilka/browser/browser.service';
import { createPinoLoggerMock } from '../../../../utils/logger.mock';

describe('BrowserService command queue', () => {
  it('buffers commands until a subscriber connects', async () => {
    const service = new BrowserService(createPinoLoggerMock() as any);
    const abort = new AbortController();

    const subscription = (async () => {
      const commands = [];
      for await (const command of service.subscribeCommands(abort.signal)) {
        if (command.type === BROWSER_HEARTBEAT_TYPE) continue;
        commands.push(command);
        if (commands.length >= 1) break;
      }
      return commands;
    })();

    await new Promise((resolve) => setTimeout(resolve, 20));

    const execution = service.executeCommand('browser_navigate', { url: 'https://youtube.com' }, 5000);

    const [command] = await subscription;
    expect(command.type).toBe('browser_navigate');
    expect(command.payload.url).toBe('https://youtube.com');

    service.reportCommandResult(command.id, true, { url: 'https://youtube.com' });
    await expect(execution).resolves.toEqual({ url: 'https://youtube.com' });

    abort.abort();
  });

  it('replays undelivered commands when subscriber reconnects', async () => {
    const service = new BrowserService(createPinoLoggerMock() as any);

    const firstAbort = new AbortController();
    const firstSubscription = service.subscribeCommands(firstAbort.signal);
    const firstIterator = firstSubscription[Symbol.asyncIterator]();

    firstAbort.abort();
    await firstIterator.return?.(undefined);

    const execution = service.executeCommand('browser_list_tabs', {}, 5000);

    const secondAbort = new AbortController();
    const replayed: string[] = [];
    const replayTask = (async () => {
      for await (const command of service.subscribeCommands(secondAbort.signal)) {
        if (command.type === BROWSER_HEARTBEAT_TYPE) continue;
        replayed.push(command.type);
        service.reportCommandResult(command.id, true, { tabs: [] });
        break;
      }
    })();

    await replayTask;
    await expect(execution).resolves.toEqual({ tabs: [] });
    expect(replayed).toEqual(['browser_list_tabs']);

    secondAbort.abort();
  });

  it('reports executor status with subscriber and queue counts', async () => {
    const service = new BrowserService(createPinoLoggerMock() as any);
    const abort = new AbortController();

    expect(service.getExecutorStatus()).toEqual({
      hasSubscriber: false,
      queuedCommandCount: 0,
      pendingCommandCount: 0,
    });

    const subscriptionTask = (async () => {
      for await (const command of service.subscribeCommands(abort.signal)) {
        if (command.type !== BROWSER_HEARTBEAT_TYPE) {
          service.reportCommandResult(command.id, true, {});
          break;
        }
      }
    })();

    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(service.getExecutorStatus().hasSubscriber).toBe(true);

    const execution = service.executeCommand('browser_navigate', { url: 'https://example.com' }, 5000);
    await Promise.all([subscriptionTask, execution]);

    expect(service.getExecutorStatus().pendingCommandCount).toBe(0);

    abort.abort();
  });
});
