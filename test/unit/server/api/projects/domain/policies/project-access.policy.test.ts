import { describe, expect, it } from 'bun:test';
import { ProjectAccessPolicy, type ProjectPermission } from '@/server/api/projects/domain/policies/project-access.policy';

const ALL_PERMISSIONS: ProjectPermission[] = ['project:read', 'project:manage', 'members:manage', 'secrets:read', 'secrets:write', 'resources:write'];

describe('ProjectAccessPolicy', () => {
  describe('manager', () => {
    for (const permission of ALL_PERMISSIONS) {
      it(`allows ${permission}`, () => {
        expect(ProjectAccessPolicy.allows('manager', permission)).toBe(true);
      });
    }
  });

  describe('non_manager', () => {
    it('allows project:read', () => {
      expect(ProjectAccessPolicy.allows('non_manager', 'project:read')).toBe(true);
    });

    it('allows resources:write', () => {
      expect(ProjectAccessPolicy.allows('non_manager', 'resources:write')).toBe(true);
    });

    it('denies project:manage', () => {
      expect(ProjectAccessPolicy.allows('non_manager', 'project:manage')).toBe(false);
    });

    it('denies members:manage', () => {
      expect(ProjectAccessPolicy.allows('non_manager', 'members:manage')).toBe(false);
    });

    it('denies secrets:read', () => {
      expect(ProjectAccessPolicy.allows('non_manager', 'secrets:read')).toBe(false);
    });

    it('denies secrets:write', () => {
      expect(ProjectAccessPolicy.allows('non_manager', 'secrets:write')).toBe(false);
    });
  });
});
