import type { SnapshotData } from '../types/snapshot.type';

export abstract class AgencySnapshotterContract {
  abstract takeSnapshot(agencyId: string): Promise<SnapshotData>;
}
