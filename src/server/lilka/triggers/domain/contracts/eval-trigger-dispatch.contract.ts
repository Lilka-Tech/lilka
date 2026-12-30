import { Injectable } from '@nestjs/common';
import type { TriggerEntity } from '../entities/trigger.entity';

export interface EvalTriggerDispatchContext {
  readonly filePath?: string;
  readonly sourceAgencyId?: string;
  readonly sourceTaskId?: string;
  readonly firedAt?: Date;
}

export abstract class EvalTriggerDispatchContract {
  abstract dispatch(input: { trigger: TriggerEntity; projectId: string; context?: EvalTriggerDispatchContext }): Promise<void>;
}

/**
 * Injectable registry decoupling `TriggersModule` from `EvalsModule` without
 * circular module imports or service-locator lookups in fire use-cases.
 */
@Injectable()
export class EvalTriggerDispatchRegistry {
  private handler: EvalTriggerDispatchContract | null = null;

  register(handler: EvalTriggerDispatchContract): void {
    this.handler = handler;
  }

  async dispatch(input: { trigger: TriggerEntity; projectId: string; context?: EvalTriggerDispatchContext }): Promise<void> {
    await this.handler?.dispatch(input);
  }
}
