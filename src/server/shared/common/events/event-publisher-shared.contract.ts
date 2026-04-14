/**
 * Generic event publisher contract for shared use across all modules.
 *
 * Each module defines its own specific contract in domain/contracts/
 * and maps to this shared adapter.
 */
export abstract class EventPublisherSharedContract {
  abstract publish<TPayload>(name: string, payload: TPayload): void;
}
