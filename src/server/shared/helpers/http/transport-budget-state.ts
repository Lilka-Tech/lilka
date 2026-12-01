/**  Independent metadata counters: deliberately imports no budgets/owners. */
const maxOwners = 1024,
  maxConnections = 1024,
  maxPackets = 65536;
let owners = 0,
  connections = 0,
  queuedPackets = 0,
  acknowledgedWrites = 0,
  disposedWrites = 0;
const ownerIds = new Set<string>();
function capacity(message: string): never {
  const error = new Error(message);
  Object.assign(error, { code: 'LOCAL_RESOURCE_CAPACITY_EXCEEDED' });
  throw error;
}
export function reserveTransportOwner() {
  if (owners >= maxOwners) capacity('Transport owner count exceeded');
  owners++;
  let held = true,
    id: string | undefined;
  return {
    bind(ownerId: string) {
      if (!held || id) capacity('Transport owner identity invalid');
      id = ownerId;
      ownerIds.add(ownerId);
    },
    release() {
      if (!held) return;
      held = false;
      owners--;
      if (id) ownerIds.delete(id);
    },
  };
}
export function reserveTransportConnection(): () => void {
  if (connections >= maxConnections) capacity('Transport connection count exceeded');
  connections++;
  let held = true;
  return () => {
    if (held) {
      held = false;
      connections--;
    }
  };
}
export function reserveTransportPacket(): () => void {
  if (queuedPackets >= maxPackets) capacity('Transport queued packet count exceeded');
  queuedPackets++;
  let held = true;
  return () => {
    if (held) {
      held = false;
      queuedPackets--;
    }
  };
}
export function recordTransportWriteSettlement(kind: 'ack' | 'disposed') {
  if (kind === 'ack') acknowledgedWrites = Math.min(Number.MAX_SAFE_INTEGER, acknowledgedWrites + 1);
  else disposedWrites = Math.min(Number.MAX_SAFE_INTEGER, disposedWrites + 1);
}

/** Exclude only the exact currently executing isolated observer identity. */
export function transportOwnerUsage(observerOwnerId?: string) {
  return {
    owners,
    maxOwners,
    activeResultOwners: owners - (observerOwnerId && ownerIds.has(observerOwnerId) ? 1 : 0),
    connections,
    maxConnections,
    liveConnectionMetadataBytes: connections * 4096,
    queuedPackets,
    acknowledgedWrites,
    disposedWrites,
  };
}
