/**
 * Port for the native vector-search extension loader. Keeps the knowledge-labs domain decoupled from
 * the infrastructure `database` module (satisfies the no-cross-module-domain rule). The concrete
 * implementation loads `sqlite-vec` into the active SQLite connection and must be idempotent.
 */
export abstract class VectorExtensionContract {
  /** Ensures the native vector extension is loaded. Throws if it cannot be loaded. */
  abstract ensureLoaded(): Promise<void>;
}
