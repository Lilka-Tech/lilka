import type { AssistantGenerationResult, MessageStreamChunk } from '@/server/shared/types/message-generation.type';

/** Child progress is emitted while the selected action is still executing. */
export class ActionProgressChannel {
  private readonly pending: MessageStreamChunk[] = [];
  private notification?: Promise<void>;
  private notify?: () => void;

  push(part: MessageStreamChunk): void {
    this.pending.push(part);
    this.notify?.();
    this.notification = undefined;
    this.notify = undefined;
  }

  drain(): MessageStreamChunk[] {
    return this.pending.splice(0);
  }

  wait(): Promise<void> {
    if (this.pending.length) return Promise.resolve();
    this.notification ??= new Promise<void>((resolve) => {
      this.notify = resolve;
    });
    return this.notification;
  }
}

export async function* streamActionProgress(
  stream: AsyncGenerator<MessageStreamChunk, AssistantGenerationResult, unknown>,
  progress: ActionProgressChannel,
): AsyncGenerator<MessageStreamChunk, AssistantGenerationResult, unknown> {
  let pending = stream.next();
  for (;;) {
    for (const part of progress.drain()) yield part;
    const outcome = await Promise.race([
      pending.then((next) => ({ kind: 'step' as const, next })),
      progress.wait().then(() => ({ kind: 'progress' as const })),
    ]);
    if (outcome.kind === 'progress') continue;
    if (outcome.next.done) {
      for (const part of progress.drain()) yield part;
      return outcome.next.value;
    }
    yield outcome.next.value;
    pending = stream.next();
  }
}
