/** Process-local ownership only; a restart intentionally leaves durable running receipts unknown. */
export const activeAcpDelegationInvocations = new Set<string>();
