export abstract class EventPublisherContract {
  abstract publish<TPayload>(name: string, payload: TPayload): void;
}
