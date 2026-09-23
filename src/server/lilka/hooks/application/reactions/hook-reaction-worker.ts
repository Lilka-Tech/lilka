import { Injectable, type OnModuleInit } from '@nestjs/common';
import { HookReactionDispatcher } from './hook-reaction-dispatcher';
@Injectable()
export class HookReactionWorker implements OnModuleInit {
  constructor(private readonly dispatcher: HookReactionDispatcher) {}
  handle(dispatchId: string) {
    return this.dispatcher.work(dispatchId);
  }
  recover() {
    return this.dispatcher.recover();
  }
  async onModuleInit() {
    await this.recover();
  }
}
