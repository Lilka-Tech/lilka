import { Injectable } from '@nestjs/common';
import type { LifecycleHookEvent, LifecycleHookPayload } from '@/server/shared/types/lifecycle-hook';

const COALESCED_EVENTS = new Set<LifecycleHookEvent>(['PreToolUse', 'PostToolUse', 'PermissionRequest']);
const DEBOUNCE_MS = 2000;

type PendingEntry = {
  payload: LifecycleHookPayload;
  bindingId: string;
  behaviorKey: string;
  timer: ReturnType<typeof setTimeout>;
};

@Injectable()
export class LifecycleHookCoalescer {
  private readonly pending = new Map<string, PendingEntry>();

  shouldCoalesce(event: LifecycleHookEvent): boolean {
    return COALESCED_EVENTS.has(event);
  }

  schedule(bindingId: string, behaviorKey: string, payload: LifecycleHookPayload, run: () => void): void {
    const key = this.key(bindingId, behaviorKey, payload);
    const existing = this.pending.get(key);
    if (existing) clearTimeout(existing.timer);
    const timer = setTimeout(() => {
      this.pending.delete(key);
      run();
    }, DEBOUNCE_MS);
    this.pending.set(key, { payload, bindingId, behaviorKey, timer });
  }

  runImmediately(run: () => void): void {
    run();
  }

  private key(bindingId: string, behaviorKey: string, payload: LifecycleHookPayload): string {
    return [payload.projectId, behaviorKey, bindingId, payload.hookEvent, payload.conversationId ?? '', payload.toolName ?? ''].join(':');
  }
}
