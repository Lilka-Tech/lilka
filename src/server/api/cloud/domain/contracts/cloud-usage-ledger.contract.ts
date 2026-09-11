export abstract class CloudUsageLedgerContract {
  abstract recordAttemptCompute(input: { attemptId: string; runId: string; tenantId: string; durationMs: number; occurredAt: Date }): Promise<void>;
}
