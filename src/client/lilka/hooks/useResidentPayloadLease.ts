import { useEffect, useId, useSyncExternalStore } from 'react';
import { residentPayloadBudget } from './resident-payload-budget';
export function useResidentPayloadLease(conversationId: string, reservedBytes: number, enabled = true): boolean {
  const owner = useId();
  const revision = useSyncExternalStore(residentPayloadBudget.subscribe, residentPayloadBudget.snapshot);
  // biome-ignore lint/correctness/useExhaustiveDependencies: `revision` is the budget snapshot counter used purely to re-run the acquire/release bookkeeping
  useEffect(() => {
    if (enabled) residentPayloadBudget.acquire(owner, conversationId, reservedBytes);
    else residentPayloadBudget.release(owner);
  }, [owner, conversationId, reservedBytes, enabled, revision]);
  useEffect(() => () => residentPayloadBudget.release(owner), [owner]);
  return enabled && residentPayloadBudget.has(owner, conversationId);
}
