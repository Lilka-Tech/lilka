import { expect, test } from 'bun:test';
import { TypeOrmCloudProjectMembershipAdapter } from '@/server/apps/coding-agents/cloud-tasks/outbound/typeorm-cloud-project-membership.adapter';

const projectId = '00000000-0000-4000-8000-000000000001';
test('cloud viewer/editor requirements map to canonical manager/non_manager roles', async () => {
  let role = 'manager';
  const membership = new TypeOrmCloudProjectMembershipAdapter({
    findById: async (_id: string, tenant: string) => (tenant === 'tenant' ? { id: projectId } : null),
    findMember: async () => ({ role }),
  } as any);
  await membership.assertProjectMember('user', projectId, 'editor', 'tenant');
  await membership.assertProjectMember('user', projectId, 'viewer', 'tenant');
  role = 'non_manager';
  await membership.assertProjectMember('user', projectId, 'viewer', 'tenant');
  await expect(membership.assertProjectMember('user', projectId, 'editor', 'tenant')).rejects.toThrow('Insufficient project role');
  role = 'unknown';
  await expect(membership.assertProjectMember('user', projectId, 'viewer', 'tenant')).rejects.toThrow('Insufficient project role');
  role = 'manager';
  await expect(membership.assertProjectMember('user', projectId, 'editor', 'foreign')).rejects.toThrow('Project not found');
});
