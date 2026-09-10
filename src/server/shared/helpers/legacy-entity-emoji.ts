/** Drop only the retired entity attribute; never strip Unicode from user text. */
export function omitLegacyEntityEmoji<T>(value: T): T {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return value;
  const { emoji: _legacyEmoji, ...rest } = value as Record<string, unknown>;
  return rest as T;
}
