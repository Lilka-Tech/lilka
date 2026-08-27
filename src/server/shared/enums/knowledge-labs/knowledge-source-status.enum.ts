export enum KnowledgeSourceStatus {
  PENDING = 'pending',
  EXTRACTING = 'extracting',
  INDEXING = 'indexing',
  READY = 'ready',
  DISABLED = 'disabled',
  // Kept while legacy rows are migrated.
  PROCESSING = 'processing',
  INDEXED = 'indexed',
  FAILED = 'failed',
  STALE = 'stale',
}
