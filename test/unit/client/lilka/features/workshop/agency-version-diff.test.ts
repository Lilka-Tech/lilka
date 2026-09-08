import { expect, it } from 'bun:test';
import { compareAgencyVersionSnapshots } from '@/client/lilka/features/console/views/AgenciesView/VersionsTab';

it('compares persisted configuration and excludes project ownership from restoration', () => {
  const diff = compareAgencyVersionSnapshots(
    { name: 'Original', description: 'Same', projectId: 'a' },
    { name: 'Edited', description: 'Same', projectId: 'b' },
  );
  expect(diff.metadataChanges).toEqual([{ field: 'name', from: 'Original', to: 'Edited' }]);
  expect(diff.additions).toEqual([]);
});
