import { Injectable } from '@nestjs/common';
import type { LifecycleHookPayload } from '@/server/shared/types/lifecycle-hook';
import { LifecycleHookDispatcher } from './lifecycle-hook-dispatcher.service';

@Injectable()
export class LifecycleHookEmitter {
  constructor(private readonly dispatcher: LifecycleHookDispatcher) {}

  emit(payload: LifecycleHookPayload): void {
    this.dispatcher.dispatch(payload);
  }

  async emitAndWait(payload: LifecycleHookPayload): Promise<void> {
    await this.dispatcher.dispatchAndWait(payload);
  }
}
