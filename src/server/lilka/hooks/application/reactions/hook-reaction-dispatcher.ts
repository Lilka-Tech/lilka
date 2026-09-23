import type { ReactionActionSnapshot } from '../../domain/entities/hook-reaction-dispatch.entity';

export type ReactionStatus = 'pending' | 'running' | 'retry' | 'completed' | 'failed';
export interface ReactionDispatch {
  id: string;
  hookExecutionId: string;
  actionId: string;
  status: ReactionStatus;
  attempt: number;
  errorCode?: string;
  actionSnapshot?: ReactionActionSnapshot;
}
export interface ReactionRepository {
  createUnique(input: Omit<ReactionDispatch, 'status' | 'attempt'>): Promise<ReactionDispatch>;
  claim(id: string): Promise<ReactionDispatch | null>;
  retry(id: string, errorCode: string): Promise<void>;
  complete(id: string): Promise<void>;
  fail(id: string, errorCode: string): Promise<void>;
  recoverRunning(): Promise<string[]>;
}
export abstract class ReactionPublisher {
  abstract publish(id: string): Promise<void>;
}
export abstract class ReactionExecutor {
  abstract execute(dispatch: ReactionDispatch): Promise<void>;
}

export class HookReactionDispatcher {
  constructor(
    private readonly repository: ReactionRepository,
    private readonly publisher: ReactionPublisher,
    private readonly executor: ReactionExecutor,
  ) {}
  async enqueue(input: Omit<ReactionDispatch, 'status' | 'attempt'>) {
    const dispatch = await this.repository.createUnique(input);
    try {
      await this.publisher.publish(dispatch.id);
    } catch {
      await this.repository.retry(dispatch.id, 'HOOK_REACTION_PUBLISH_FAILED');
    }
    return dispatch;
  }
  async work(id: string) {
    const claimed = await this.repository.claim(id);
    if (!claimed) return false;
    try {
      await this.executor.execute(claimed);
      await this.repository.complete(id);
    } catch (error) {
      await this.repository.fail(id, error instanceof Error ? error.message : 'HOOK_REACTION_FAILED');
    }
    return true;
  }
  async recover() {
    const ids = await this.repository.recoverRunning();
    for (const id of ids) await this.publisher.publish(id);
    return ids.length;
  }
}
