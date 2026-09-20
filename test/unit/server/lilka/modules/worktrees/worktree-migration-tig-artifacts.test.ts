import { afterEach, beforeEach, describe, expect, it } from 'bun:test';
import { join, resolve } from 'node:path';
import { isUnderLegacyTigRoot, legacyTigRoot, stripTigArtifactLines } from '@/server/lilka/worktrees/outbound/seed/worktree-migration.seed';

/**
 * The legacy tig cleanup used to treat any non-empty `git status` as "dirty",
 * which meant the scaffold files tig itself seeded (`.tig-*`, `1rbun`, `1rtouch`)
 * blocked the cleanup forever. These tests pin the artifact-stripping behavior
 * that lets a worktree holding ONLY that scaffold read as clean, while never
 * hiding real user changes or merge conflicts.
 */

const TIG_ROOT = '/tmp/lilka-tig-artifacts-test/tig';

describe('worktree migration — tig artifact handling', () => {
  let previous: string | undefined;

  beforeEach(() => {
    previous = process.env.LILKA_LEGACY_TIG_ROOT;
    process.env.LILKA_LEGACY_TIG_ROOT = TIG_ROOT;
  });

  afterEach(() => {
    if (previous === undefined) delete process.env.LILKA_LEGACY_TIG_ROOT;
    else process.env.LILKA_LEGACY_TIG_ROOT = previous;
  });

  describe('legacyTigRoot / isUnderLegacyTigRoot', () => {
    it('honors the LILKA_LEGACY_TIG_ROOT override', () => {
      expect(legacyTigRoot()).toBe(resolve(TIG_ROOT));
    });

    it('recognizes paths inside the tig root and rejects outside paths', () => {
      expect(isUnderLegacyTigRoot(TIG_ROOT)).toBe(true);
      expect(isUnderLegacyTigRoot(join(TIG_ROOT, 'abc/roots/def/terminals/xyz'))).toBe(true);
      expect(isUnderLegacyTigRoot('/Users/caleul/Documents/Work/Overlabs/ms-public-store-mw')).toBe(false);
      // A sibling directory sharing a prefix must NOT be considered inside.
      expect(isUnderLegacyTigRoot('/tmp/lilka-tig-artifacts-test/tig-other')).toBe(false);
    });
  });

  describe('stripTigArtifactLines', () => {
    it('removes deleted/modified tig scaffold entries (porcelain v2 "1 " lines)', () => {
      // Mirrors the real blocked worktree from the reported logs.
      const status = [
        '1 .D N... 100644 100644 000000 e69de29 e69de29 .tig-after',
        '1 .D N... 100644 100644 000000 417b7b5 417b7b5 .tig-bun-env',
        '1 .D N... 100644 100644 000000 8bc858c 8bc858c .tig-env',
        '1 .D N... 100644 100644 000000 a92e747 a92e747 .tig-git-out',
        '1 .D N... 100644 100644 000000 294502f 294502f .tig-git-out2',
        '1 .D N... 100644 100644 000000 e69de29 e69de29 .tig-simple',
        '1 .D N... 100644 100644 000000 57c14b5 57c14b5 .tig-smoke',
        '1 .D N... 100644 100644 000000 23953d4 23953d4 .tig-type',
      ].join('\n');
      expect(stripTigArtifactLines(status).trim()).toBe('');
    });

    it('removes untracked tig scaffold entries (porcelain v2 "? " lines)', () => {
      const status = ['? .tig-after', '? .tig-git-out', '? 1rbun', '? 1rtouch'].join('\n');
      expect(stripTigArtifactLines(status).trim()).toBe('');
    });

    it('preserves real user changes alongside tig artifacts', () => {
      const status = ['? .tig-git-out', '? src/index.ts', '1 .M N... 100644 100644 100644 abc abc README.md'].join('\n');
      const kept = stripTigArtifactLines(status);
      expect(kept).toContain('src/index.ts');
      expect(kept).toContain('README.md');
      expect(kept).not.toContain('.tig-git-out');
    });

    it('never hides unmerged (conflict) entries', () => {
      const status = ['? .tig-env', 'u UU N... 100644 100644 100644 100644 aaa bbb ccc conflicted.ts'].join('\n');
      const kept = stripTigArtifactLines(status);
      expect(kept).toContain('conflicted.ts');
      expect(/^u /m.test(kept)).toBe(true);
    });

    it('keeps a nested real file that merely lives beside artifacts', () => {
      // A file whose basename is NOT a tig artifact but whose path contains a
      // tig-like directory segment must be preserved.
      const status = ['? .tig-git-out', '? deep/.tig-not-really/keep.txt'].join('\n');
      const kept = stripTigArtifactLines(status);
      expect(kept).toContain('deep/.tig-not-really/keep.txt');
      expect(kept).not.toContain('? .tig-git-out');
    });
  });
});
