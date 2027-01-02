import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { validateAcpUserPromptResponse } from '@/server/lilka/messages/domain/services/acp-user-prompt-conversion';
import { isLilkaHeadless } from '@/server/shared/helpers/cli-runtime-flags.helper';
import type { AcpUserPrompt, AcpUserPromptResponse } from '@/server/shared/types/acp-user-prompt.type';
import type { UUID } from '@/server/shared/types/uuid';

type PendingPrompt = {
  runId: UUID;
  rpcId: number | string;
  prompt: AcpUserPrompt;
  resolve: (response: AcpUserPromptResponse) => void;
  reject: (error: Error) => void;
  abortCleanup?: () => void;
};

@Injectable()
export class AcpUserPromptCoordinator {
  private readonly pendingByRequestId = new Map<string, PendingPrompt>();
  private readonly pendingByRunId = new Map<UUID, string>();

  hasPending(runId: UUID): boolean {
    return this.pendingByRunId.has(runId);
  }

  getPending(runId: UUID): AcpUserPrompt | null {
    const requestId = this.pendingByRunId.get(runId);
    if (!requestId) return null;
    return this.pendingByRequestId.get(requestId)?.prompt ?? null;
  }

  waitForResponse(input: { runId: UUID; rpcId: number | string; prompt: AcpUserPrompt; abortSignal?: AbortSignal }): Promise<AcpUserPromptResponse> {
    if (isLilkaHeadless()) {
      return Promise.resolve({
        outcome: input.prompt.method === 'elicitation/create' ? 'declined' : 'cancelled',
        reason: 'headless',
      });
    }
    if (this.pendingByRunId.has(input.runId)) {
      return Promise.reject(new Error(`Conversation generation ${input.runId} already has a pending ACP user prompt`));
    }
    return new Promise<AcpUserPromptResponse>((resolve, reject) => {
      const pending: PendingPrompt = {
        runId: input.runId,
        rpcId: input.rpcId,
        prompt: input.prompt,
        resolve,
        reject,
      };
      this.pendingByRequestId.set(input.prompt.requestId, pending);
      this.pendingByRunId.set(input.runId, input.prompt.requestId);
      if (input.abortSignal) {
        const onAbort = () => {
          this.finish(input.prompt.requestId, { outcome: 'cancelled' });
        };
        if (input.abortSignal.aborted) {
          onAbort();
          return;
        }
        input.abortSignal.addEventListener('abort', onAbort, { once: true });
        pending.abortCleanup = () => input.abortSignal?.removeEventListener('abort', onAbort);
      }
    });
  }

  submitResponse(runId: UUID, requestId: string, response: AcpUserPromptResponse): void {
    const pending = this.requirePending(runId, requestId);
    this.finish(pending.prompt.requestId, response);
  }

  cancelPending(runId: UUID, reason = 'cancelled'): void {
    const requestId = this.pendingByRunId.get(runId);
    if (!requestId) return;
    this.finish(requestId, { outcome: reason === 'declined' ? 'declined' : 'cancelled' });
  }

  private requirePending(runId: UUID, requestId: string): PendingPrompt {
    const pending = this.pendingByRequestId.get(requestId);
    if (!pending || pending.runId !== runId) {
      throw new NotFoundException('Não há pergunta ACP pendente para esta geração.');
    }
    return pending;
  }

  private finish(requestId: string, response: AcpUserPromptResponse): void {
    const pending = this.pendingByRequestId.get(requestId);
    if (!pending) return;
    pending.abortCleanup?.();
    this.pendingByRequestId.delete(requestId);
    if (this.pendingByRunId.get(pending.runId) === requestId) {
      this.pendingByRunId.delete(pending.runId);
    }
    pending.resolve(response);
  }

  assertValidResponse(prompt: AcpUserPrompt, response: AcpUserPromptResponse): void {
    const error = validateAcpUserPromptResponse(prompt, response);
    if (error) throw new BadRequestException(error);
  }
}
