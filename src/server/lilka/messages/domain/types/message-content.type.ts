/**
 * Structural type for a persisted message content part.
 *
 * Mirrors the AI SDK `ContentPart` shape loosely so the domain layer is
 * decoupled from the SDK. The mapper layer (`ai-sdk.mapper.ts`) is the
 * single point that bridges this to the SDK `ModelMessage`/`ContentPart`
 * types via explicit casts.
 *
 * Persisted as JSON in the `content` column of `MessageEntity`. Kept
 * permissive (`Record<string, unknown>`) because new variants emitted by
 * the SDK (tool-call, tool-result, file, image, reasoning, ...) should
 * round-trip through the DB without schema churn in the domain.
 */
export type MessageContentPart = { type: string } & Record<string, unknown>;

/**
 * Provider-specific options persisted alongside a message. Kept opaque
 * (`Record<string, unknown>`) so the domain is not coupled to
 * `@ai-sdk/provider`'s `SharedV3ProviderOptions`. The mapper forwards
 * raw to the SDK.
 */
export type MessageProviderOptions = Record<string, unknown>;
