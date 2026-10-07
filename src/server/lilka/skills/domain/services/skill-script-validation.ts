import { spawn } from 'node:child_process';
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { z } from 'zod';
import { isolateMemoryProcess } from '@/server/lilka/memories/domain/services/memory-process-isolation';
import { SkillFilePathPolicy } from './skill-file-path.policy';
import { type SkillPackageFile, validateLearningSkillPackage } from './skill-learning-package';

const SmokeSchema = z
  .object({
    args: z.array(z.string().max(2000)).max(20).default([]),
    inputFiles: z
      .array(z.object({ path: z.string(), content: z.string().max(64000) }).strict())
      .max(20)
      .default([]),
    expectedStdout: z.string().max(64000),
    expectedFiles: z
      .array(z.object({ path: z.string(), content: z.string().max(64000) }).strict())
      .max(20)
      .default([]),
  })
  .strict();
export type SkillScriptSmokeResult = {
  name: string;
  passed: boolean;
  reason?: string;
};

/** Real subprocesses, synthetic inputs, scrubbed environment and OS isolation.
 * Never fall back to executing untrusted scripts without the isolation boundary. */
export async function validateSkillScripts(files: SkillPackageFile[]): Promise<SkillScriptSmokeResult[]> {
  const { scripts } = validateLearningSkillPackage(files);
  const results: SkillScriptSmokeResult[] = [];
  for (const script of scripts) {
    let root: string | undefined;
    try {
      if (process.platform !== 'darwin') throw new Error('Script validation requires a filesystem and network isolation backend; unavailable on this platform');
      if (script.effects.includes('network')) throw new Error('Network-dependent validation requires an authorized isolated fixture');
      if (script.dependencies.length) throw new Error('Declared dependencies are unavailable in the isolated validation runtime');
      const smoke = SmokeSchema.parse(script.smoke);
      const interpreter = script.entrypoint.endsWith('.sh') ? '/bin/sh' : script.entrypoint.endsWith('.py') ? '/usr/bin/python3' : null;
      if (!interpreter) throw new Error('Validation supports shell and Python scripts only');
      root = await mkdtemp(join(tmpdir(), 'lilka-skill-smoke-'));
      if (smoke.inputFiles.some((file) => files.some((existing) => existing.path === file.path))) throw new Error('Fixture input cannot replace package files');
      for (const file of [...files, ...smoke.inputFiles]) {
        SkillFilePathPolicy.assertSkillFilePath(file.path);
        await mkdir(dirname(join(root, file.path)), { recursive: true });
        await writeFile(join(root, file.path), file.content, { mode: 0o600 });
      }
      const isolated = isolateMemoryProcess({ command: interpreter, installRoot: '/usr/bin' }, root, [join(root, script.entrypoint), ...smoke.args]);
      // The memory probe allows networking. Script smoke must not.
      isolated.args[1] += ' (deny network*)';
      const output = await new Promise<{ stdout: string }>((resolve, reject) => {
        const child = spawn(isolated.command, isolated.args, {
          cwd: isolated.cwd,
          env: isolated.env,
          detached: true,
          stdio: ['ignore', 'pipe', 'pipe'],
        });
        let stdout = '',
          bytes = 0;
        const kill = () => {
          if (child.pid)
            try {
              process.kill(-child.pid, 'SIGKILL');
            } catch {}
        };
        const timer = setTimeout(() => {
          kill();
          reject(new Error('Isolated script timed out'));
        }, 5000);
        child.stdout.on('data', (chunk) => {
          bytes += chunk.length;
          if (bytes > 64000) {
            kill();
            reject(new Error('Script output budget exceeded'));
          } else stdout += chunk;
        });
        child.stderr.on('data', (chunk) => {
          bytes += chunk.length;
          if (bytes > 64000) {
            kill();
            reject(new Error('Script output budget exceeded'));
          }
        });
        child.on('error', () => {
          clearTimeout(timer);
          kill();
          reject(new Error('Isolated script execution unavailable'));
        });
        child.on('close', (code) => {
          clearTimeout(timer);
          kill();
          if (code !== 0) reject(new Error('Isolated script execution failed'));
          else resolve({ stdout });
        });
      });
      if (output.stdout.trimEnd() !== smoke.expectedStdout.trimEnd()) throw new Error('Script stdout differs from declared fixture');
      for (const expected of smoke.expectedFiles) {
        SkillFilePathPolicy.assertSkillFilePath(expected.path);
        if ((await readFile(join(root, expected.path), 'utf8')) !== expected.content) throw new Error('Script output file differs from declared fixture');
      }
      if (!script.effects.includes('write-local') && smoke.expectedFiles.length) throw new Error('Undeclared write effect');
      const allowedFiles = new Map([...files, ...smoke.inputFiles].map((file) => [file.path, file.content]));
      for (const expected of smoke.expectedFiles) allowedFiles.set(expected.path, expected.content);
      const inspect = async (directory: string, prefix = ''): Promise<void> => {
        for (const entry of await readdir(directory, { withFileTypes: true })) {
          const relative = prefix + entry.name;
          if (entry.isSymbolicLink()) throw new Error('Script created a symlink');
          if (entry.isDirectory()) await inspect(join(directory, entry.name), relative + '/');
          else if (!allowedFiles.has(relative) || (await readFile(join(directory, entry.name), 'utf8')) !== allowedFiles.get(relative))
            throw new Error('Script produced an undeclared file effect');
        }
      };
      await inspect(root);
      // Scripts are not allowed to modify their own package during validation.
      for (const file of files) if ((await readFile(join(root, file.path), 'utf8')) !== file.content) throw new Error('Script modified package contents');
      results.push({ name: script.name, passed: true });
    } catch (error) {
      // Do not persist subprocess stdout/stderr: source-controlled scripts can print secrets.
      results.push({
        name: script.name,
        passed: false,
        reason:
          error instanceof z.ZodError
            ? 'Missing or invalid script smoke fixture'
            : error instanceof Error && !('cmd' in error)
              ? error.message
              : 'Isolated script execution failed',
      });
    } finally {
      if (root) await rm(root, { recursive: true, force: true });
    }
  }
  return results;
}
