/**
 * Domain error thrown when an agency cannot be located. The domain layer
 * throws this instead of Nest's `NotFoundException`; the inbound layer
 * (router/filter) is responsible for mapping it to an HTTP/tRPC status.
 */
export class AgencyNotFoundError extends Error {
  constructor(id: string) {
    super(`agency not found: ${id}`);
    this.name = 'AgencyNotFoundError';
  }
}
