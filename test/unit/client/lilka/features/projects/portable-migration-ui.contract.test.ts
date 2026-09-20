import { describe, expect, it } from 'bun:test';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

describe('portable migration UI contract', () => {
  it('wires v0 harness sharing adoption instead of legacy portable migration UI', async () => {
    const source = await readFile(join(process.cwd(), 'src/client/lilka/features/projects/harness/sections/HarnessGeneralContent.tsx'), 'utf8');
    expect(source).toContain('ensureSharingFromDisk.useMutation');
    expect(source).toContain('setSharing.useMutation');
    expect(source).toContain('harnessSharingEnabled');
    expect(source).not.toContain('previewPortableMigration.useQuery');
    expect(source).not.toContain('executePortableMigration.useMutation');
  });
});
