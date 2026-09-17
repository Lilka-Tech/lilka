import { describe, expect, it } from 'bun:test';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

describe('portable migration UI contract', () => {
  it('connects preview and execution procedures to a visible migration action', async () => {
    const source = await readFile(join(process.cwd(), 'src/client/lilka/features/projects/harness/sections/HarnessGeneralContent.tsx'), 'utf8');
    expect(source).toContain('previewPortableMigration.useQuery');
    expect(source).toContain('executePortableMigration.useMutation');
    expect(source).toContain('portableMigrationPreview.data.sourceRoot');
    expect(source).toContain('portableMigrationPreview.data.destinationRoot');
    expect(source).toContain('disabled={requiresPortableMigration');
  });
});
