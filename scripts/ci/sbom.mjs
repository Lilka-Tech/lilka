import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { encodeSbom } from '../publish-ci-sbom.mjs';

const output = resolve(process.argv[2] ?? 'cloud-sbom.json');
const directory = mkdtempSync(join(tmpdir(), 'lilka-sbom-'));
function run(command, args, cwd) {
  const result = spawnSync(command, args, { cwd, stdio: 'inherit' });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(`${command} failed: ${result.status}`);
}
try {
  copyFileSync('package.json', join(directory, 'package.json'));
  copyFileSync('bun.lock', join(directory, 'bun.lock'));
  mkdirSync(resolve(output, '..'), { recursive: true });
  run('bunx', ['--bun', '@cdxgen/cdxgen@13.1.0', '-t', 'bun', '--no-babel', '--no-install-deps', '-o', output, directory], process.cwd());
  const { components } = encodeSbom(readFileSync(output));
  console.log(`Validated CycloneDX SBOM: ${components} components.`);
} finally {
  rmSync(directory, { recursive: true, force: true });
}
