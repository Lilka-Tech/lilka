import { EventEmitter, on } from 'node:events';
import { Injectable, type OnModuleDestroy } from '@nestjs/common';
import type { GoalEntity } from '../entities/goal.entity';

export interface GoalEvent {
  type: 'goal.updated' | 'goal.created' | 'goal.advance-needed';
  goalId: string;
  goal?: GoalEntity;
}

@Injectable()
export class GoalEventService implements OnModuleDestroy {
  private readonly emitter = new EventEmitter();

  constructor() {
    this.emitter.setMaxListeners(50);
  }

  onModuleDestroy(): void {
    this.emitter.removeAllListeners();
  }

  emit(event: GoalEvent): void {
    this.emitter.emit('goal', event);
    this.emitter.emit(`goal:${event.goalId}`, event);
  }

  notifyAdvanceNeeded(goalId: string): void {
    this.emit({ type: 'goal.advance-needed', goalId });
  }

  notifyUpdated(goal: GoalEntity): void {
    this.emit({ type: 'goal.updated', goalId: goal.id, goal });
  }

  notifyCreated(goal: GoalEntity): void {
    this.emit({ type: 'goal.created', goalId: goal.id, goal });
  }

  async *subscribe(signal?: AbortSignal): AsyncGenerator<GoalEvent> {
    const ac = new AbortController();
    const cleanup = () => ac.abort();
    signal?.addEventListener('abort', cleanup);

    try {
      for await (const [event] of on(this.emitter, 'goal', { signal: ac.signal })) {
        yield event as GoalEvent;
      }
    } catch (error) {
      if ((error as Error).name === 'AbortError') return;
      throw error;
    } finally {
      signal?.removeEventListener('abort', cleanup);
    }
  }

  async *subscribeGoal(goalId: string, signal?: AbortSignal): AsyncGenerator<GoalEvent> {
    const ac = new AbortController();
    const cleanup = () => ac.abort();
    signal?.addEventListener('abort', cleanup);

    try {
      for await (const [event] of on(this.emitter, `goal:${goalId}`, { signal: ac.signal })) {
        yield event as GoalEvent;
      }
    } catch (error) {
      if ((error as Error).name === 'AbortError') return;
      throw error;
    } finally {
      signal?.removeEventListener('abort', cleanup);
    }
  }
}
