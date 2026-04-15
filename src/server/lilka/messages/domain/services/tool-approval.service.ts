import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';

const APPROVAL_TIMEOUT_MS = 5 * 60 * 1000; // 5 minutes

interface PendingApproval {
  resolve: (approved: boolean) => void;
  timer: ReturnType<typeof setTimeout>;
  taskId: string;
}

@Injectable()
export class ToolApprovalService {
  constructor(private readonly logger: PinoLogger) {
    this.logger.setContext(ToolApprovalService.name);
  }

  private readonly pending = new Map<string, PendingApproval>();

  requestApproval(requestId: string, taskId: string): Promise<boolean> {
    return new Promise<boolean>((resolve) => {
      const timer = setTimeout(() => {
        this.logger.warn(`[approval:timeout] requestId="${requestId}" auto-denied after timeout`);
        this.pending.delete(requestId);
        resolve(false);
      }, APPROVAL_TIMEOUT_MS);

      this.pending.set(requestId, { resolve, timer, taskId });
      this.logger.info(`[approval:pending] requestId="${requestId}" taskId="${taskId}"`);
    });
  }

  respondToApproval(requestId: string, approved: boolean, taskId: string): void {
    const entry = this.pending.get(requestId);
    if (!entry) {
      this.logger.warn(`[approval:not-found] requestId="${requestId}"`);
      return;
    }

    if (entry.taskId !== taskId) {
      this.logger.warn(
        `[approval:forbidden] requestId="${requestId}" taskId mismatch (expected="${entry.taskId}", got="${taskId}")`,
      );
      return;
    }

    clearTimeout(entry.timer);
    this.pending.delete(requestId);
    entry.resolve(approved);
    this.logger.info(`[approval:responded] requestId="${requestId}" approved=${approved}`);
  }

  cancelById(requestId: string): void {
    const entry = this.pending.get(requestId);
    if (!entry) return;

    clearTimeout(entry.timer);
    this.pending.delete(requestId);
    entry.resolve(false);
    this.logger.info(`[approval:cancelled] requestId="${requestId}"`);
  }

  cancelAll(): void {
    for (const [requestId, entry] of this.pending) {
      clearTimeout(entry.timer);
      entry.resolve(false);
      this.logger.info(`[approval:cancelled] requestId="${requestId}"`);
    }
    this.pending.clear();
  }
}
