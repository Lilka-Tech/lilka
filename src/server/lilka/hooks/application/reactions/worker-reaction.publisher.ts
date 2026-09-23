import { Injectable } from '@nestjs/common';
import { ModuleRef } from '@nestjs/core';
import { ReactionPublisher } from './hook-reaction-dispatcher';
import { HookReactionWorker } from './hook-reaction-worker';

@Injectable()
export class WorkerReactionPublisher extends ReactionPublisher {
  constructor(private readonly modules: ModuleRef) {
    super();
  }
  publish(id: string): Promise<void> {
    setImmediate(() => void this.modules.get(HookReactionWorker, { strict: false }).handle(id));
    return Promise.resolve();
  }
}
