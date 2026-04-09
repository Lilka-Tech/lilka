import { Injectable, Logger } from '@nestjs/common';

const APPROVAL_TIMEOUT_MS = 5 * 60 * 1000; // 5 minutes

interface PendingApproval {
  resolve: (approved: boolean) => void;
  timer: ReturnType<typeof setTimeout>;
}

@Injectable()
export class ToolApprovalService {
  private readonly logger = new Logger(ToolApprovalService.name);
  private readonly pending = new Map<string, PendingApproval>();

  requestApproval(requestId: string): Promise<boolean> {
    return new Promise<boolean>((resolve) => {
      const timer = setTimeout(() => {
        this.logger.warn(`[approval:timeout] requestId="${requestId}" auto-denied after timeout`);
        this.pending.delete(requestId);
        resolve(false);
      }, APPROVAL_TIMEOUT_MS);

      this.pending.set(requestId, { resolve, timer });
      this.logger.log(`[approval:pending] requestId="${requestId}"`);
    });
  }

  respondToApproval(requestId: string, approved: boolean): void {
    const entry = this.pending.get(requestId);
    if (!entry) {
      this.logger.warn(`[approval:not-found] requestId="${requestId}"`);
      return;
    }

    clearTimeout(entry.timer);
    this.pending.delete(requestId);
    entry.resolve(approved);
    this.logger.log(`[approval:responded] requestId="${requestId}" approved=${approved}`);
  }

  cancelAll(): void {
    for (const [requestId, entry] of this.pending) {
      clearTimeout(entry.timer);
      entry.resolve(false);
      this.logger.log(`[approval:cancelled] requestId="${requestId}"`);
    }
    this.pending.clear();
  }
}
