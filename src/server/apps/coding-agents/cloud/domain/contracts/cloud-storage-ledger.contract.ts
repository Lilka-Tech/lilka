/** Minimal usage record accepted by the billing ledger for managed project storage. */
export abstract class CloudStorageLedgerContract {
  abstract record(input: {
    idempotencyKey: string;
    tenantId: string;
    metric: 'storage_byte_hours';
    quantity: number;
    costCents: number;
    occurredAt: Date;
    metadata: { projectId: string; source: string };
  }): Promise<unknown>;
}
