/** Deterministic metadata for oracle negative tests only. */
export function transportDiagnosticsFixture() {
  return {
    observerRequest: { ownerId: 'fixture-observer', reservedBytesAtSnapshot: 4352, stage: 'transport' },
    backendProcessMemory: {
      status: 'available',
      runtime: 'bun',
      pid: 123,
      observedAt: '2026-10-21T00:00:00.000Z',
      rss: 100,
      heapUsed: 20,
      heapTotal: 40,
      external: 5,
      logicalPayloadAccounting: false,
    },
  };
}
export function transportCounterFixture() {
  return {
    usedBytes: 8448,
    peakBytes: 8448,
    maxBytes: 16 * 1024 * 1024,
    owners: 1,
    maxOwners: 1024,
    activeResultOwners: 0,
    connections: 1,
    maxConnections: 1024,
    liveConnectionMetadataBytes: 4096,
    queuedPackets: 0,
    acknowledgedWrites: 0,
    disposedWrites: 0,
  };
}
