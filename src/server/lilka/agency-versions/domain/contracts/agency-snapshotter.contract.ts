import type { SnapshotData } from '../dtos/agency-version.dto';

export abstract class AgencySnapshotterContract {
  abstract takeSnapshot(agencyId: string): Promise<SnapshotData>;
}
