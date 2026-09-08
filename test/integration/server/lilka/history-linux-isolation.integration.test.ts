import { expect, it } from 'bun:test';
import { spawnSync } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { isolateMemoryProcess } from '@/server/lilka/memories/domain/services/memory-process-isolation';

it.skipIf(process.platform !== 'linux' || process.env.LILKA_HISTORY_LINUX_ISOLATION !== '1')(
  'enforces the current launcher on a process and its descendant',
  async () => {
    const root = await mkdtemp(join(tmpdir(), 'lilka-linux-isolation-'));
    try {
      const scope = join(root, 'owned'),
        foreign = join(root, 'foreign.txt');
      await mkdir(scope);
      await writeFile(foreign, 'FOREIGN_UNCHANGED');
      const probe = `import json, os\np=${JSON.stringify(foreign)}\nr=[]\nfor mode in ['r','w']:\n try:\n  f=open(p,mode); f.close(); r.append(False)\n except PermissionError: r.append(True)\nprint(json.dumps(r))`;
      const code = `import subprocess,sys\n${probe}\nresult=subprocess.run([sys.executable,'-c',${JSON.stringify(probe)}],capture_output=True,text=True,check=True)\nprint(result.stdout.strip())\nopen('owned.txt','w').write('OWNED_ALLOWED')`;
      const isolated = isolateMemoryProcess({ backend: 'operational', installRoot: '/usr', command: '/usr/bin/python3' } as any, scope, ['-c', code]);
      const result = spawnSync(isolated.command, isolated.args, {
        cwd: isolated.cwd,
        env: isolated.env,
        encoding: 'utf8',
        timeout: 10_000,
        maxBuffer: 64 * 1024,
      });
      expect(result.error).toBeUndefined();
      expect(result.status).toBe(0);
      expect(
        result.stdout
          .trim()
          .split('\n')
          .map((line) => JSON.parse(line)),
      ).toEqual([
        [true, true],
        [true, true],
      ]);
      expect(await readFile(foreign, 'utf8')).toBe('FOREIGN_UNCHANGED');
      expect(await readFile(join(scope, 'owned.txt'), 'utf8')).toBe('OWNED_ALLOWED');
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  },
);
