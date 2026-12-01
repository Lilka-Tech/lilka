/** Required Windows SDK build. Never substitutes a host stub for a Windows executable. */
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { validateWindowsPeArchitecture } from '../../server/shared/helpers/windows-job-process';

if (process.platform !== 'win32') throw Error('Windows Job launcher requires a Windows SDK build host');
if (!['x64', 'arm64'].includes(process.arch)) throw Error('Windows Job launcher architecture unsupported');
const source = resolve('src/server/shared/native/windows-job-launcher.c'),
  root = resolve('output/native/windows-job');
mkdirSync(root, { recursive: true });
const binary = join(root, 'windows-job-launcher.exe');
const result = spawnSync(
  'cl.exe',
  [
    '/nologo',
    '/std:c11',
    '/O2',
    '/W4',
    '/DUNICODE',
    '/D_UNICODE',
    `/Fo:${join(root, 'windows-job-launcher.obj')}`,
    `/Fe:${binary}`,
    source,
    '/link',
    'advapi32.lib',
  ],
  { cwd: root, stdio: 'inherit', shell: false },
);
if (result.error || result.status !== 0)
  throw new Error('Windows Job native build failed; run from the matching Windows SDK developer environment', { cause: result.error });
const bytes = readFileSync(binary);
validateWindowsPeArchitecture(bytes, process.arch);
writeFileSync(
  `${binary}.json`,
  JSON.stringify(
    {
      protocol: 1,
      platform: 'win32',
      arch: process.arch,
      binarySha256: createHash('sha256').update(bytes).digest('hex'),
      sourceSha256: createHash('sha256').update(readFileSync(source)).digest('hex'),
    },
    null,
    2,
  ),
);
