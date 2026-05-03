import { describe, expect, it } from 'bun:test';
import { isCoworkVisiblePath } from '@/client/lilka/features/cowork/coworkVisibility';

describe('isCoworkVisiblePath', () => {
  it('hides manual and gitignored paths by default', () => {
    const hiddenPaths = new Set(['/repo/scratch']);
    const gitIgnored = new Set(['/repo/node_modules', '/repo/.env.local']);

    expect(isCoworkVisiblePath('/repo/scratch/note.md', false, hiddenPaths, (path) => gitIgnored.has(path))).toBe(false);
    expect(isCoworkVisiblePath('/repo/node_modules', false, hiddenPaths, (path) => gitIgnored.has(path))).toBe(false);
    expect(isCoworkVisiblePath('/repo/.env.local', false, hiddenPaths, (path) => gitIgnored.has(path))).toBe(false);
    expect(isCoworkVisiblePath('/repo/src/index.ts', false, hiddenPaths, (path) => gitIgnored.has(path))).toBe(true);
  });

  it('shows manual and gitignored paths when hidden files are visible', () => {
    const hiddenPaths = new Set(['/repo/scratch']);
    const gitIgnored = new Set(['/repo/node_modules', '/repo/.env.local']);

    expect(isCoworkVisiblePath('/repo/scratch/note.md', true, hiddenPaths, (path) => gitIgnored.has(path))).toBe(true);
    expect(isCoworkVisiblePath('/repo/node_modules', true, hiddenPaths, (path) => gitIgnored.has(path))).toBe(true);
    expect(isCoworkVisiblePath('/repo/.env.local', true, hiddenPaths, (path) => gitIgnored.has(path))).toBe(true);
  });
});
