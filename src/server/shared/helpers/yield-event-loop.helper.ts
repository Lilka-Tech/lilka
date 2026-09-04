/** Lets pending I/O (including /health probes) run between long ACP turns. */
export function yieldToEventLoop(): Promise<void> {
  return new Promise((resolve) => setImmediate(resolve));
}
