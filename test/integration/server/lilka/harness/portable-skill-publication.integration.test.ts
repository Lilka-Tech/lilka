import { expect, it } from 'bun:test';
import { spawn } from 'node:child_process';
import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { PortableFilesystem } from '@/server/lilka/harness/portable/portable-filesystem.service';
import { PortableConfigurationImportService } from '@/server/lilka/harness/portable-resources/portable-configuration-import.service';
import { PortableConfigurationStore } from '@/server/lilka/harness/portable-resources/portable-configuration-store.service';

for (const phase of ['staging', 'journal', 'backup', 'published', 'committed', 'deletion']) {
  it(`recovers a complete Skill after the publishing process receives SIGKILL at ${phase}`, async () => {
    const root = await mkdtemp(join(tmpdir(), 'lilka-skill-crash-'));
    try {
      const filesystem = new PortableFilesystem();
      const store = new PortableConfigurationStore(filesystem);
      await store.writeSkill(root, {
        id: 'release',
        files: [
          { path: 'SKILL.md', content: '# Old package' },
          { path: 'nested/script.txt', content: 'old script' },
          { path: 'obsolete.txt', content: 'old only' },
        ],
      });
      const child = spawn(process.execPath, ['run', resolve(import.meta.dir, 'fixtures/portable-skill-publication.worker.ts')], {
        env: { ...process.env, SKILL_CRASH_ROOT: root, SKILL_CRASH_PHASE: phase },
        stdio: ['ignore', 'ignore', 'pipe'],
      });
      let diagnostics = '';
      child.stderr.on('data', (data) => {
        diagnostics += data.toString();
      });
      const stopped = await new Promise<{ code: number | null; signal: NodeJS.Signals | null }>((resolve, reject) => {
        child.once('error', reject);
        child.once('exit', (code, signal) => resolve({ code, signal }));
      });
      expect({ ...stopped, diagnostics }).toEqual({ code: null, signal: 'SIGKILL', diagnostics: '' });
      // A distinct reader uses the normal product import path. Kernel locking
      // and recovery run before it inspects any package file.
      const imports = await new PortableConfigurationImportService(new PortableFilesystem()).inspect(root);
      if (phase === 'deletion') {
        expect(imports).toEqual([]);
        expect(await readdir(root)).not.toContain('.lilka-skill-transactions');
        return;
      }
      expect(imports).toHaveLength(1);
      const value = imports[0];
      if (value.kind !== 'skill') throw new Error('Expected one imported Skill');
      const expected =
        phase === 'staging'
          ? [
              { path: 'nested/script.txt', content: 'old script' },
              { path: 'obsolete.txt', content: 'old only' },
              { path: 'skill.md', content: '# Old package' },
            ]
          : [
              { path: 'nested/script.txt', content: 'new script' },
              { path: 'skill.md', content: '# New package' },
            ];
      expect(value.files).toEqual(expected);
      expect((await new PortableConfigurationStore(new PortableFilesystem()).readSkill(root, 'release')).files).toEqual(expected);
      expect(await readdir(root)).not.toContain('.lilka-skill-publication.json');
      expect(await readdir(root)).not.toContain('.lilka-skill-transactions');
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  }, 20_000);
}
