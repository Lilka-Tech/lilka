import type { SnapshotData } from '../types/snapshot.type';

export abstract class AgencyRestorerContract {
  abstract restoreSnapshot(agencyId: string, snapshot: SnapshotData): Promise<void>;
}
