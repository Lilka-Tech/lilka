/**
 * Domain error thrown when an agent cannot be located. The domain layer
 * throws this instead of Nest's `NotFoundException`; the inbound layer
 * (router/filter) is responsible for mapping it to an HTTP/tRPC status.
 */
export class AgentNotFoundError extends Error {
  constructor(id: string) {
    super(`agent not found: ${id}`);
    this.name = 'AgentNotFoundError';
  }
}
