import type { SnapshotData } from '../dtos/agency-version.dto';

export abstract class AgencyRestorerContract {
  abstract restoreSnapshot(agencyId: string, snapshot: SnapshotData): Promise<void>;
}
