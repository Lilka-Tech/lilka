import { describe, expect, it } from 'bun:test';
import { getWorkBrowserFavoritesStorageKey } from '@/client/lilka/features/projects/views/browser/workBrowserFavoritesStorage';
import {
  extractWorkBrowserProjectId,
  getLegacyWorkBrowserPartition,
  getWorkBrowserPartition,
  isWorkBrowserPartition,
} from '@/client/lilka/features/projects/views/browser/workBrowserPartition';

describe('workBrowserPartition', () => {
  it('uses a persistent lilka project browser partition per project', () => {
    expect(getWorkBrowserPartition('abc-123')).toBe('persist:lilka-project-browser:abc-123');
    expect(getWorkBrowserPartition('abc-123').startsWith('persist:')).toBe(true);
  });

  it('recognizes current and legacy work browser partitions', () => {
    expect(isWorkBrowserPartition('persist:lilka-project-browser:abc')).toBe(true);
    expect(isWorkBrowserPartition('persist:lilka-browser-abc')).toBe(true);
    expect(isWorkBrowserPartition('persist:other')).toBe(false);
  });

  it('extracts the project id embedded in a work browser partition', () => {
    expect(extractWorkBrowserProjectId('persist:lilka-project-browser:abc-123')).toBe('abc-123');
    expect(extractWorkBrowserProjectId('persist:lilka-browser-legacy-id')).toBe('legacy-id');
    expect(extractWorkBrowserProjectId('persist:other')).toBeNull();
  });

  it('maps legacy test partitions to the canonical per-project profile id', () => {
    expect(getLegacyWorkBrowserPartition('abc')).toBe('persist:lilka-browser-abc');
    expect(getWorkBrowserPartition('abc')).toBe('persist:lilka-project-browser:abc');
    expect(getLegacyWorkBrowserPartition('abc')).not.toBe(getWorkBrowserPartition('abc'));
  });

  it('maps each project to a distinct browser profile (partition + Lilka favorites key)', () => {
    const projectA = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
    const projectB = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb';
    expect(getWorkBrowserPartition(projectA)).not.toBe(getWorkBrowserPartition(projectB));
    expect(getWorkBrowserFavoritesStorageKey(projectA)).not.toBe(getWorkBrowserFavoritesStorageKey(projectB));
  });
});
