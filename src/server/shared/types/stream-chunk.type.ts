/**
 * Opaque stream chunk emitted by AI adapters to the domain layer.
 *
 * Kept structurally permissive (`type` + arbitrary keys) so the domain layer
 * does not depend on any concrete AI SDK shape (e.g. `TextStreamPart<ToolSet>`)
 * nor on sibling-domain event unions. Adapters widen their concrete SDK
 * shapes into this type; consumers that need precise shapes narrow on `type`.
 */
export type DomainStreamChunk = { type: string; [key: string]: unknown };
