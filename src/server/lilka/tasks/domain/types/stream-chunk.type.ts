/**
 * Domain-level representation of a chunk yielded by a message stream.
 *
 * Kept intentionally permissive (`type` + arbitrary keys) so that
 * `tasks/domain` does not depend on the SDK (`TextStreamPart<ToolSet>`) nor
 * on sibling-domain stream event unions (e.g. `messages/domain`). Adapters
 * are responsible for widening their concrete SDK shapes into this type.
 */
export type MessageStreamChunk = { type: string; [key: string]: unknown };
