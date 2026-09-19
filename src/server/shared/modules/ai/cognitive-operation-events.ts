import { AsyncLocalStorage } from 'node:async_hooks';
import { randomUUID } from 'node:crypto';
import { type CognitiveOperationChunk, type CognitiveOperationPayload, CognitiveOperationPayloadSchema } from '../../types/cognitive-operation-event';

type Source = { agentId?: string };
type EventScope = Source & { publish?: (event: CognitiveOperationChunk) => void };
const eventScope = new AsyncLocalStorage<EventScope>();

/** Non-streaming use cases capture events before their persistence transaction and publish through their existing transport. */
export function withCognitiveOperationEvents<T>(source: Source, onEvent: (event: CognitiveOperationChunk) => void, invoke: () => T): T {
  const parent = eventScope.getStore();
  return eventScope.run(
    {
      ...parent,
      ...source,
      publish: (event) => {
        onEvent(event);
        parent?.publish?.(event);
      },
    },
    invoke,
  );
}

/** Child attribution changes while its parent's run keeps the same isolated event channel. */
export function withCognitiveOperationSource<T>(source: Source, invoke: () => T): T {
  return eventScope.run({ ...eventScope.getStore(), ...source }, invoke);
}

export function publishCognitiveOperation(input: CognitiveOperationPayload): CognitiveOperationChunk {
  const scope = eventScope.getStore();
  const payload = CognitiveOperationPayloadSchema.parse({ ...input, ...(scope?.agentId ? { agentId: scope.agentId } : {}) });
  const event: CognitiveOperationChunk = { type: 'cognitive-operation', eventId: randomUUID(), payload };
  scope?.publish?.(event);
  return event;
}

function bindSource<Y, R>(stream: AsyncGenerator<Y, R, unknown>, scope: EventScope): AsyncGenerator<Y, R, unknown> {
  const run = (operation: () => Promise<IteratorResult<Y, R>>) => eventScope.run(scope, operation);
  return {
    next: (...args) => run(() => stream.next(...args)),
    return: (value) => run(() => stream.return(value)),
    throw: (error) => run(() => stream.throw(error)),
    async [Symbol.asyncDispose]() {
      await run(() => stream.return(undefined as R));
    },
    [Symbol.asyncIterator]() {
      return this;
    },
  };
}

/** Streams audit events while an engine's next() is pending, preserving the generator's final result. */
export function bindCognitiveOperationEvents<Y, R>(
  stream: AsyncGenerator<Y, R, unknown>,
  source: Source & { onEvent?: (event: CognitiveOperationChunk) => void } = {},
): AsyncGenerator<Y | CognitiveOperationChunk, R, unknown> {
  const inherited = eventScope.getStore();
  if (inherited?.publish) return bindSource(stream, { ...inherited, ...source });
  const queue: CognitiveOperationChunk[] = [];
  let wake: (() => void) | undefined;
  let active = true;
  const scope: EventScope = {
    ...inherited,
    ...source,
    publish: (event) => {
      if (active) {
        source.onEvent?.(event);
        queue.push(event);
        wake?.();
      }
    },
  };
  const bound = bindSource(stream, scope);
  return (async function* () {
    let completed = false;
    try {
      while (true) {
        let step: { result: IteratorResult<Y, R> } | { error: unknown } | undefined;
        void bound.next().then(
          (result) => {
            step = { result };
            wake?.();
          },
          (error) => {
            step = { error };
            wake?.();
          },
        );
        while (!step || queue.length) {
          const event = queue.shift();
          if (event) {
            yield event;
            continue;
          }
          await new Promise<void>((resolve) => {
            wake = resolve;
          });
          wake = undefined;
        }
        if ('error' in step) throw step.error;
        if (step.result.done) {
          completed = true;
          return step.result.value;
        }
        yield step.result.value;
      }
    } finally {
      active = false;
      wake = undefined;
      if (!completed) await bound.return(undefined as R);
    }
  })();
}
