import { describe, expect, it } from 'bun:test';
import { projectCapabilityPath, projectSettingsPath, projectWorkspacePath } from '@/client/lilka/features/projects/projectWorkspaceStorage';
import {
  canInstallProjectCapability,
  capabilityKindLabel,
  isSharedProject,
  readManifestSlug,
  resolveCapabilityUpgradeAvailable,
} from '@/client/lilka/features/projects/types';
import { CapabilityKind } from '@/server/shared/enums/capabilities/capability-kind.enum';

describe('project capability paths', () => {
  it('builds capabilities and settings routes', () => {
    expect(projectWorkspacePath('project-1', 'capabilities')).toBe('/projects/project-1/capabilities');
    expect(projectCapabilityPath('project-1')).toBe('/projects/project-1/capabilities');
    expect(projectCapabilityPath('project-1', 'cap-1')).toBe('/projects/project-1/capabilities/cap-1');
    expect(projectSettingsPath('project-1')).toBe('/projects/project-1/settings');
  });
});

describe('isSharedProject', () => {
  it('returns true only when remoteId exists', () => {
    expect(isSharedProject(null)).toBe(false);
    expect(isSharedProject(undefined)).toBe(false);
    expect(isSharedProject('remote-abc')).toBe(true);
  });
});

describe('canInstallProjectCapability', () => {
  it('allows owners regardless of policy', () => {
    expect(canInstallProjectCapability({ defaultAllowMemberDownload: false }, true)).toBe(true);
  });

  it('blocks members when defaultAllowMemberDownload is false', () => {
    expect(canInstallProjectCapability({ defaultAllowMemberDownload: false }, false)).toBe(false);
    expect(canInstallProjectCapability({ defaultAllowMemberDownload: true }, false)).toBe(true);
  });
});

describe('resolveCapabilityUpgradeAvailable', () => {
  it('detects upgrade when installed version is older than latest', () => {
    expect(resolveCapabilityUpgradeAvailable({ installedVersion: 1, latestVersion: 2 })).toBe(true);
    expect(resolveCapabilityUpgradeAvailable({ installedVersion: 2, latestVersion: 2 })).toBe(false);
    expect(resolveCapabilityUpgradeAvailable({ installedVersion: null, latestVersion: 2 })).toBe(false);
  });

  it('respects explicit upgradeAvailable flag', () => {
    expect(resolveCapabilityUpgradeAvailable({ installedVersion: 1, latestVersion: 1, upgradeAvailable: true })).toBe(true);
  });
});

describe('capabilityKindLabel', () => {
  it('maps known kinds to UI labels', () => {
    expect(capabilityKindLabel(CapabilityKind.SKILL)).toBe('Skill');
    expect(capabilityKindLabel(CapabilityKind.MCP)).toBe('MCP');
  });
});

describe('readManifestSlug', () => {
  it('reads slug from manifest when present', () => {
    expect(readManifestSlug({ slug: 'my-skill' })).toBe('my-skill');
    expect(readManifestSlug({ name: 'x' })).toBeNull();
    expect(readManifestSlug(null)).toBeNull();
  });
});
