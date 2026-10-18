/** One in-flight write per terminal. Never retry input after uncertain delivery. */
export function createTerminalInputQueue(write: (data: string) => Promise<unknown>, onError: (error: unknown) => void) {
  let pending = Promise.resolve();
  let stopped = false;
  return {
    enqueue(data: string): Promise<void> {
      pending = pending.then(async () => {
        if (stopped) return;
        try {
          await write(data);
        } catch (error) {
          // Continuing a partly delivered command could execute different input.
          stopped = true;
          try {
            onError(error);
          } catch {
            // Reporting must not create an unhandled rejection.
          }
        }
      });
      return pending;
    },
    dispose() {
      stopped = true;
    },
  };
}
