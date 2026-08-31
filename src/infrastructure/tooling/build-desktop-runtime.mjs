import { spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, rmSync } from 'node:fs';
import path from 'node:path';

const projectRoot = process.cwd();
const outputRoot = path.join(projectRoot, 'dist-lilka-runtime');
const bunName = process.platform === 'win32' ? 'bun.exe' : 'bun';

rmSync(outputRoot, { recursive: true, force: true });
mkdirSync(path.join(outputRoot, 'bin'), { recursive: true });
mkdirSync(path.join(outputRoot, 'server'), { recursive: true });
mkdirSync(path.join(outputRoot, 'modules'), { recursive: true });

const build = spawnSync(
  process.execPath,
  [
    'build',
    '--target=bun',
    `--outfile=${path.join(outputRoot, 'server', 'main.js')}`,
    '--external',
    'pino-pretty',
    '--external',
    'sqlite3',
    '--external',
    '@nestjs/websockets',
    '--external',
    '@nestjs/microservices',
    '--external',
    '@fastify/view',
    '--external',
    '@nestjs/platform-express',
    '--external',
    'class-transformer',
    '--external',
    'class-validator',
    'src/server/lilka/main.ts',
  ],
  { cwd: projectRoot, stdio: 'inherit' },
);
if (build.status !== 0) process.exit(build.status ?? 1);

cpSync(process.execPath, path.join(outputRoot, 'bin', bunName));
for (const dependency of ['sqlite3', 'bindings', 'file-uri-to-path']) {
  cpSync(path.join(projectRoot, 'node_modules', dependency), path.join(outputRoot, 'modules', dependency), { recursive: true });
}
cpSync(path.join(projectRoot, 'src/infrastructure/repo/desktop-runtime-stubs'), path.join(outputRoot, 'modules'), { recursive: true });
