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

export interface ConversationRunAttentionEvent {
  conversationId: string;
  runId: string;
  reason: 'approval' | 'input' | 'question';
  requestId?: string | null;
  title?: string | null;
  description?: string | null;
}

/**
 * Process-local fan-out for conversation run lifecycle and live presence.
 * Intentionally dependency-free so domain modules can observe runs without
 * importing the messages module and creating a module cycle.
 */
@Injectable()
export class ConversationRunSettlementBus {
  private readonly emitter = new EventEmitter();
  private readonly activeRuns = new Map<string, string>();

  markRunActive(runId: string, conversationId: string): void {
    this.activeRuns.set(runId, conversationId);
  }

  markRunInactive(runId: string): void {
    this.activeRuns.delete(runId);
  }

  getActiveConversationIds(): string[] {
    return [...new Set(this.activeRuns.values())];
  }

  publish(event: ConversationRunSettlement): void {
    this.emitter.emit('settled', event);
  }

  subscribe(listener: (event: ConversationRunSettlement) => void): () => void {
    this.emitter.on('settled', listener);
    return () => {
      this.emitter.off('settled', listener);
    };
  }

  publishAttention(event: ConversationRunAttentionEvent): void {
    this.emitter.emit('attention', event);
  }

  subscribeAttention(listener: (event: ConversationRunAttentionEvent) => void): () => void {
    this.emitter.on('attention', listener);
    return () => {
      this.emitter.off('attention', listener);
    };
  }
}
