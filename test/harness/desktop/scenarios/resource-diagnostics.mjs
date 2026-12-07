/** Validate measured product counters; unavailable or malformed never means zero. */
export function assertGenerationResourceDiagnostics(value) {
  if (!value?.streams || value.storage?.status !== 'available') throw new Error('GENERATION_RESOURCE_DIAGNOSTICS_UNAVAILABLE');
  const limitsMiB = {
    aggregate: 32,
    channels: 8,
    conversationLive: 4,
    journal: 4,
    replay: 16,
    runRetention: 32,
    dialogue: 8,
    contextSource: 32,
    transport: 16,
    acpRawReader: 16,
  };
  for (const [stage, limitMiB] of Object.entries(limitsMiB)) {
    const counter = value.streams[stage];
    if (
      !counter ||
      ['usedBytes', 'peakBytes', 'maxBytes'].some((key) => !Number.isSafeInteger(counter[key]) || counter[key] < 0) ||
      counter.maxBytes !== limitMiB * 1024 * 1024 ||
      counter.usedBytes > counter.peakBytes ||
      counter.peakBytes > counter.maxBytes
    )
      throw new Error(`GENERATION_RESOURCE_COUNTER_INVALID:${stage}`);
  }
  const transport = value.streams.transport;
  for (const key of [
    'owners',
    'maxOwners',
    'activeResultOwners',
    'connections',
    'maxConnections',
    'liveConnectionMetadataBytes',
    'queuedPackets',
    'acknowledgedWrites',
    'disposedWrites',
  ])
    if (!Number.isSafeInteger(transport[key]) || transport[key] < 0) throw Error(`GENERATION_TRANSPORT_COUNTER_INVALID:${key}`);
  if (
    transport.maxOwners !== 1024 ||
    transport.maxConnections !== 1024 ||
    transport.owners > 1024 ||
    transport.connections > 1024 ||
    transport.activeResultOwners > transport.owners ||
    transport.queuedPackets > 65536 ||
    transport.liveConnectionMetadataBytes !== transport.connections * 4096
  )
    throw Error('GENERATION_TRANSPORT_COUNTER_INVALID');
  const observer = value.observerRequest;
  if (
    observer !== null &&
    (!observer ||
      typeof observer.ownerId !== 'string' ||
      !observer.ownerId ||
      observer.stage !== 'transport' ||
      !Number.isSafeInteger(observer.reservedBytesAtSnapshot) ||
      observer.reservedBytesAtSnapshot < 4096 ||
      observer.reservedBytesAtSnapshot > transport.usedBytes ||
      transport.activeResultOwners !== transport.owners - 1)
  )
    throw Error('GENERATION_TRANSPORT_OBSERVER_INVALID');
  const memory = value.backendProcessMemory;
  if (
    !memory ||
    !['bun', 'node'].includes(memory.runtime) ||
    !Number.isSafeInteger(memory.pid) ||
    memory.pid <= 0 ||
    typeof memory.observedAt !== 'string' ||
    !Number.isFinite(Date.parse(memory.observedAt))
  )
    throw Error('GENERATION_PROCESS_MEMORY_INVALID');
  if (memory.status === 'available') {
    if (
      memory.logicalPayloadAccounting !== false ||
      ['rss', 'heapUsed', 'heapTotal', 'external', ...(Object.hasOwn(memory, 'arrayBuffers') ? ['arrayBuffers'] : [])].some(
        (key) => typeof memory[key] !== 'number' || !Number.isFinite(memory[key]) || memory[key] < 0,
      )
    )
      throw Error('GENERATION_PROCESS_MEMORY_INVALID');
  } else if (
    memory.status !== 'unavailable' ||
    !['runtime-memory-api-unavailable', 'runtime-memory-sample-failed', 'runtime-memory-sample-invalid'].includes(memory.reason)
  )
    throw Error('GENERATION_PROCESS_MEMORY_INVALID');
  const dialogue = value.streams.dialogue;
  if (Object.keys(dialogue).some((key) => !['usedBytes', 'peakBytes', 'maxBytes', 'liveScopes', 'liveQuestions'].includes(key)))
    throw Error('GENERATION_DIALOGUE_RAW_PAYLOAD_OR_UNKNOWN_FIELD');
  for (const key of ['liveScopes', 'liveQuestions'])
    if (!Number.isSafeInteger(dialogue[key]) || dialogue[key] < 0 || dialogue[key] > 1024) throw Error(`GENERATION_DIALOGUE_COUNTER_INVALID:${key}`);
  const retained = value.dialogueStorage;
  if (retained?.status !== 'available') throw Error('GENERATION_DIALOGUE_STORAGE_UNAVAILABLE');
  if (Object.keys(retained).some((key) => !['status', 'logicalBytes', 'logicalRows', 'maxLogicalBytes', 'maxLogicalRows', 'physicalFileQuota'].includes(key)))
    throw Error('GENERATION_DIALOGUE_RAW_PAYLOAD_OR_UNKNOWN_FIELD');
  if (
    retained.maxLogicalBytes !== 64 * 1024 * 1024 ||
    retained.maxLogicalRows !== 100000 ||
    retained.physicalFileQuota !== false ||
    !Number.isSafeInteger(retained.logicalBytes) ||
    !Number.isSafeInteger(retained.logicalRows) ||
    retained.logicalBytes < 0 ||
    retained.logicalRows < 0 ||
    retained.logicalBytes > retained.maxLogicalBytes ||
    retained.logicalRows > retained.maxLogicalRows
  )
    throw Error('GENERATION_DIALOGUE_STORAGE_COUNTER_INVALID');
  const storage = value.storage;
  for (const key of ['logicalBytes', 'logicalRows', 'maxLogicalBytes', 'maxLogicalRows'])
    if (!Number.isSafeInteger(storage[key]) || storage[key] < 0) throw new Error(`GENERATION_STORAGE_COUNTER_INVALID:${key}`);
  if (!storage.maxLogicalBytes || !storage.maxLogicalRows || storage.logicalBytes > storage.maxLogicalBytes || storage.logicalRows > storage.maxLogicalRows)
    throw new Error('GENERATION_STORAGE_BUDGET_EXCEEDED');
  if (storage.physicalFileQuota !== false) throw new Error('GENERATION_STORAGE_PHYSICAL_CLAIM_INVALID');
  return value;
}
export function assertTransportResourcesSettled(value) {
  assertGenerationResourceDiagnostics(value);
  const transport = value.streams.transport,
    observer = value.observerRequest;
  if (!observer) throw Error('TRANSPORT_QUIET_INCONCLUSIVE_BATCH_OBSERVER');
  if (
    transport.activeResultOwners !== 0 ||
    transport.queuedPackets !== 0 ||
    transport.usedBytes !== observer.reservedBytesAtSnapshot + transport.liveConnectionMetadataBytes
  )
    throw Error('TRANSPORT_RESOURCES_NOT_SETTLED');
  return value;
}
export function assertDialogueResourcesSettled(value) {
  assertGenerationResourceDiagnostics(value);
  assertTransportResourcesSettled(value);
  const counters = value.streams.dialogue;
  if (counters.usedBytes !== 0 || counters.liveScopes !== 0 || counters.liveQuestions !== 0) throw Error('DIALOGUE_RESOURCES_NOT_SETTLED');
  return value;
}
export async function observeGenerationResources(context) {
  const generation = assertGenerationResourceDiagnostics(await context.client.messageRouter.queryGenerationResourceDiagnostics.query());
  return { generation, processes: await context.observeResources() };
}
