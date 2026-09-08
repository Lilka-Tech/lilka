import { expect, it } from 'bun:test';
import { AgencyVersionResponseSchema } from '@/server/lilka/agency-versions/inbound/dtos/agency-version.dto';

it('reads legacy snapshots containing persisted identity without exposing it as editable snapshot data', () => {
  const id = crypto.randomUUID();
  const result = AgencyVersionResponseSchema.parse({
    id: crypto.randomUUID(),
    agencyId: id,
    version: 0,
    isCurrent: true,
    snapshotJson: { id, name: 'Agency', description: 'QA snapshot', projectId: crypto.randomUUID(), originProjectId: null, outputFormat: 'md' },
  });
  expect(result.snapshotJson.name).toBe('Agency');
  expect(result.snapshotJson).not.toHaveProperty('id');
  expect(result.snapshotJson).not.toHaveProperty('originProjectId');
});
