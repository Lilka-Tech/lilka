/** Fixed public diagnostic. Never attach raw provider output or captured text. */
export class MemoryReconciliationRequiredError extends Error {
  constructor(message = 'Memory store requires provider reconciliation before new writes') {
    super(message);
    this.name = 'MemoryReconciliationRequiredError';
  }
}
