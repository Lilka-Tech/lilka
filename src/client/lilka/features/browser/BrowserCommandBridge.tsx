import { useEffect } from 'react';
import {
  markBridgeEventReceived,
  setBridgeConnectionState,
} from '@/client/lilka/features/browser/bridge-connection-state';
import { executeBrowserCommand, type BrowserCommand } from '@/client/lilka/features/browser/execute-browser-command';
import { isElectron } from '@/client/lilka/lib/electron';
import { trpcClient } from '@/client/lilka/service';
import { BROWSER_HEARTBEAT_TYPE } from '@/server/lilka/browser/browser.constants';

let bridgeRefCount = 0;
let sharedSubscription: { unsubscribe: () => void } | null = null;

function ensureSharedSubscription() {
  if (sharedSubscription) {
    return sharedSubscription;
  }

  setBridgeConnectionState('connecting');

  sharedSubscription = trpcClient.browserRouter.subscribeCommands.subscribe(undefined, {
    onData: async (command) => {
      markBridgeEventReceived();

      const typedCommand = command as unknown as BrowserCommand;
      if (typedCommand.type === BROWSER_HEARTBEAT_TYPE) {
        return;
      }

      await executeBrowserCommand(typedCommand, async (input) => {
        await trpcClient.browserRouter.reportCommandResult.mutate(input);
      });
    },
    onError: (error) => {
      console.error('[BrowserCommandBridge] subscription error:', error);
      setBridgeConnectionState('disconnected');
    },
    onStarted: () => {
      setBridgeConnectionState('connected');
    },
  });

  return sharedSubscription;
}

/**
 * Keeps a single SSE subscription alive for browser automation commands.
 * Mounted once at app root so commands are not lost when leaving /browser.
 */
export function BrowserCommandBridge() {
  useEffect(() => {
    if (!isElectron()) return;

    bridgeRefCount += 1;
    ensureSharedSubscription();

    return () => {
      bridgeRefCount -= 1;
      if (bridgeRefCount <= 0) {
        bridgeRefCount = 0;
        sharedSubscription?.unsubscribe();
        sharedSubscription = null;
        setBridgeConnectionState('disconnected');
      }
    };
  }, []);

  return null;
}
