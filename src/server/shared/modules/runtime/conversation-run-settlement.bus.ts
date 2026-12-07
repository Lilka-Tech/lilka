import { EventEmitter } from 'node:events';
import { Injectable } from '@nestjs/common';

export type ConversationRunSettlementStatus = 'pending' | 'running' | 'waiting_input' | 'completed' | 'error' | 'cancelled';

export interface ConversationRunSettlement {
  conversationId: string;
  runId: string;
  status: ConversationRunSettlementStatus;
  errorCode?: string | null;
  /** True when the run produced at least one tool call/result/error or a closed-execution effect. */
  toolActivity: boolean;
  startedAt: string;
  completedAt: string;
}

/**
 * Process-local fan-out for conversation run settlement. It is intentionally
 * dependency-free so domain modules can observe runs without importing the
 * messages module and creating a module cycle.
 */
@Injectable()
export class ConversationRunSettlementBus {
  private readonly emitter = new EventEmitter();

  publish(event: ConversationRunSettlement): void {
    this.emitter.emit('settled', event);
  }

  subscribe(listener: (event: ConversationRunSettlement) => void): () => void {
    this.emitter.on('settled', listener);
    return () => {
      this.emitter.off('settled', listener);
    };
  }
}
