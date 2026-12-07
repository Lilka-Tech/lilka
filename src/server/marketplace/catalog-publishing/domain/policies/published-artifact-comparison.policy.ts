/**
 * Compares two published artifact payloads for equality (deep JSON comparison).
 */
export function arePublishedArtifactsEqual(a: Record<string, unknown>, b: Record<string, unknown>): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}
