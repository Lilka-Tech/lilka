/**
 * Domain contract for publishing events.
 *
 * The domain layer uses this contract instead of importing `EventEmitter2`
 * directly, keeping the domain free of framework dependencies. The filesystem
 * module binds this token to `EventPublisherAdapter` (which wraps
 * `@nestjs/event-emitter`'s `EventEmitter2`).
 */
export abstract class EventPublisherContract {
  abstract publish<TPayload>(name: string, payload: TPayload): void;
}
