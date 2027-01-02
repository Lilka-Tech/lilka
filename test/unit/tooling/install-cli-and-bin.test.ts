import { describe, expect, it } from 'bun:test';
import { createHash } from 'node:crypto';
import {
  chmodSync,
  copyFileSync,
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readlinkSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const REPO_ROOT = path.resolve(import.meta.dir, '../../..');
const INSTALL_SCRIPT = path.join(REPO_ROOT, 'src/infrastructure/tooling/install-cli.sh');
const BIN_ENTRY = path.join(REPO_ROOT, 'bin/lilka');

function createSyntheticCliTarball(workDir: string, versionLabel: string): { tarballPath: string; checksumPath: string; sha256: string } {
  const payloadDir = path.join(workDir, 'payload');
  const payloadBinDir = path.join(payloadDir, 'bin');
  mkdirSync(payloadBinDir, { recursive: true });

  const stubBin = path.join(payloadBinDir, 'lilka');
  writeFileSync(
    stubBin,
    `#!/usr/bin/env sh
set -eu
if [ "\${1:-}" = "--version" ]; then
  printf '%s\\n' '${versionLabel}'
  exit 0
fi
printf 'synthetic-lilka:%s\\n' "$*"
`,
    'utf8',
  );
  chmodSync(stubBin, 0o755);

  const tarballPath = path.join(workDir, 'lilka-cli-synthetic.tar.gz');
  const tarResult = Bun.spawnSync(['tar', '-czf', tarballPath, '-C', payloadDir, '.']);
  if (tarResult.exitCode !== 0) {
    throw new Error(`Failed to create synthetic tarball: ${tarResult.stderr.toString()}`);
  }

  const sha256 = createHash('sha256').update(readFileSync(tarballPath)).digest('hex');
  const checksumPath = `${tarballPath}.sha256`;
  writeFileSync(checksumPath, `${sha256}  ${path.basename(tarballPath)}\n`, 'utf8');

  return { tarballPath, checksumPath, sha256 };
}

describe('CLI distribution scripts syntax and permissions', () => {
  it('passes bash -n on install-cli.sh and marks it executable', () => {
    const syntax = Bun.spawnSync(['bash', '-n', INSTALL_SCRIPT]);
    expect(syntax.exitCode).toBe(0);
    expect(syntax.stderr.toString()).toBe('');
    expect(statSync(INSTALL_SCRIPT).mode & 0o111).not.toBe(0);
  });

  it('passes sh -n on bin/lilka and marks it executable', () => {
    const syntax = Bun.spawnSync(['sh', '-n', BIN_ENTRY]);
    expect(syntax.exitCode).toBe(0);
    expect(syntax.stderr.toString()).toBe('');
    expect(statSync(BIN_ENTRY).mode & 0o111).not.toBe(0);
  });
});

describe('bin/lilka entrypoint', () => {
  it('runs from source with LILKA_CLI_USE_SOURCE=1 and displays usage on --help', () => {
    const result = Bun.spawnSync([BIN_ENTRY, '--help'], {
      cwd: REPO_ROOT,
      env: { ...process.env, LILKA_CLI_USE_SOURCE: '1' },
    });
    expect(result.exitCode).toBe(0);
    const stdout = result.stdout.toString();
    expect(stdout).toContain('Usage: lilka');
    expect(stdout).toContain('run, exec');

    // Zero-argument invocation must also succeed cleanly under `set -eu`
    const zeroArgs = Bun.spawnSync([BIN_ENTRY], {
      cwd: REPO_ROOT,
      env: { ...process.env, LILKA_CLI_USE_SOURCE: '1' },
    });
    expect(zeroArgs.exitCode).toBe(0);
    expect(zeroArgs.stdout.toString()).toContain('Usage: lilka');
  });

  it('resolves symlinked invocations from outside the repository root', () => {
    const tempDir = mkdtempSync(path.join(tmpdir(), 'lilka-bin-link-'));
    try {
      const linkPath = path.join(tempDir, 'lilka');
      symlinkSync(BIN_ENTRY, linkPath);
      const result = Bun.spawnSync([linkPath, '--help'], {
        cwd: tempDir,
        env: { ...process.env, LILKA_CLI_USE_SOURCE: '1' },
      });
      expect(result.exitCode).toBe(0);
      expect(result.stdout.toString()).toContain('Usage: lilka');
    } finally {
      rmSync(tempDir, { recursive: true, force: true });
    }
  });

  it('prefers dist-lilka-cli/bin/lilka when present unless LILKA_CLI_USE_SOURCE=1', () => {
    const tempDir = mkdtempSync(path.join(tmpdir(), 'lilka-bin-dist-'));
    try {
      mkdirSync(path.join(tempDir, 'bin'), { recursive: true });
      mkdirSync(path.join(tempDir, 'dist-lilka-cli/bin'), { recursive: true });
      mkdirSync(path.join(tempDir, 'src/cli'), { recursive: true });

      const copiedEntry = path.join(tempDir, 'bin/lilka');
      copyFileSync(BIN_ENTRY, copiedEntry);
      chmodSync(copiedEntry, 0o755);

      const fakeDistBin = path.join(tempDir, 'dist-lilka-cli/bin/lilka');
      writeFileSync(fakeDistBin, '#!/usr/bin/env sh\nprintf "from-dist:%s\\n" "$*"\n', 'utf8');
      chmodSync(fakeDistBin, 0o755);
      writeFileSync(path.join(tempDir, 'src/cli/main.ts'), 'console.log("from-source");\n', 'utf8');

      const distRun = Bun.spawnSync([copiedEntry, '--version'], {
        cwd: tempDir,
        env: { ...process.env, LILKA_CLI_USE_SOURCE: '0' },
      });
      expect(distRun.exitCode).toBe(0);
      expect(distRun.stdout.toString().trim()).toBe('from-dist:--version');

      const sourceRun = Bun.spawnSync([copiedEntry], {
        cwd: tempDir,
        env: { ...process.env, LILKA_CLI_USE_SOURCE: '1' },
      });
      expect(sourceRun.exitCode).toBe(0);
      expect(sourceRun.stdout.toString().trim()).toBe('from-source');
    } finally {
      rmSync(tempDir, { recursive: true, force: true });
    }
  });

  it('exits 127 with a clear error message when bun is missing from PATH in source mode', () => {
    const tempDir = mkdtempSync(path.join(tmpdir(), 'lilka-no-bun-'));
    try {
      const minimalBinDir = path.join(tempDir, 'minimal-bin');
      mkdirSync(minimalBinDir, { recursive: true });
      for (const tool of ['dirname', 'basename', 'readlink', 'pwd']) {
        const located = Bun.which(tool);
        if (located) {
          symlinkSync(located, path.join(minimalBinDir, tool));
        }
      }

      const result = Bun.spawnSync(['/bin/sh', BIN_ENTRY, '--help'], {
        cwd: REPO_ROOT,
        env: {
          PATH: minimalBinDir,
          LILKA_CLI_USE_SOURCE: '1',
        },
      });
      expect(result.exitCode).toBe(127);
      expect(result.stderr.toString()).toContain('bun');
    } finally {
      rmSync(tempDir, { recursive: true, force: true });
    }
  });
});

describe('install-cli.sh offline installer flow', () => {
  it('verifies SHA256 checksum, installs atomically, symlinks binary, runs --version smoke check, and prints PATH hint', () => {
    const workDir = mkdtempSync(path.join(tmpdir(), 'lilka-install-ok-'));
    try {
      const { tarballPath } = createSyntheticCliTarball(workDir, '0.2.0-smoke');
      const installDir = path.join(workDir, 'share/lilka-cli');
      const binDir = path.join(workDir, 'local-bin');

      const result = Bun.spawnSync(['bash', INSTALL_SCRIPT], {
        env: {
          ...process.env,
          LILKA_CLI_TARBALL: tarballPath,
          LILKA_CLI_INSTALL_DIR: installDir,
          LILKA_CLI_BIN_DIR: binDir,
        },
      });

      expect(result.exitCode).toBe(0);
      const stdout = result.stdout.toString();
      expect(stdout).toContain('Verified SHA256 checksum');
      expect(stdout).toContain('0.2.0-smoke');
      expect(stdout).toContain(`export PATH="${binDir}:$PATH"`);

      const symlinkPath = path.join(binDir, 'lilka');
      expect(existsSync(symlinkPath)).toBe(true);
      expect(lstatSync(symlinkPath).isSymbolicLink()).toBe(true);
      expect(readlinkSync(symlinkPath)).toBe(path.join(installDir, 'bin/lilka'));

      const smoke = Bun.spawnSync([symlinkPath, '--version']);
      expect(smoke.exitCode).toBe(0);
      expect(smoke.stdout.toString().trim()).toBe('0.2.0-smoke');

      // Re-running with binDir on PATH performs atomic upgrade and omits PATH hint
      const { tarballPath: upgradedTarball } = createSyntheticCliTarball(path.join(workDir, 'v2'), '0.2.1-upgraded');
      const upgradeResult = Bun.spawnSync(['bash', INSTALL_SCRIPT], {
        env: {
          ...process.env,
          PATH: `${binDir}:${process.env.PATH ?? ''}`,
          LILKA_CLI_TARBALL: upgradedTarball,
          LILKA_CLI_INSTALL_DIR: installDir,
          LILKA_CLI_BIN_DIR: binDir,
        },
      });
      expect(upgradeResult.exitCode).toBe(0);
      expect(upgradeResult.stdout.toString()).toContain('0.2.1-upgraded');
      expect(upgradeResult.stdout.toString()).not.toContain('is not in your PATH');

      const upgradedSmoke = Bun.spawnSync([symlinkPath, '--version']);
      expect(upgradedSmoke.exitCode).toBe(0);
      expect(upgradedSmoke.stdout.toString().trim()).toBe('0.2.1-upgraded');
    } finally {
      rmSync(workDir, { recursive: true, force: true });
    }
  });

  it('rejects a corrupted SHA256 checksum without modifying the target install directory', () => {
    const workDir = mkdtempSync(path.join(tmpdir(), 'lilka-install-bad-sha-'));
    try {
      const { tarballPath, checksumPath } = createSyntheticCliTarball(workDir, '0.2.0-corrupt');
      writeFileSync(checksumPath, `${'0'.repeat(64)}  ${path.basename(tarballPath)}\n`, 'utf8');

      const installDir = path.join(workDir, 'share/lilka-cli');
      const binDir = path.join(workDir, 'local-bin');

      const rejected = Bun.spawnSync(['bash', INSTALL_SCRIPT], {
        env: {
          ...process.env,
          LILKA_CLI_TARBALL: tarballPath,
          LILKA_CLI_INSTALL_DIR: installDir,
          LILKA_CLI_BIN_DIR: binDir,
        },
      });

      expect(rejected.exitCode).not.toBe(0);
      expect(rejected.stderr.toString()).toContain('SHA256 checksum mismatch');
      expect(existsSync(installDir)).toBe(false);
      expect(existsSync(path.join(binDir, 'lilka'))).toBe(false);

      // Explicit opt-out via LILKA_CLI_SKIP_VERIFY=1 bypasses checksum check
      const bypassed = Bun.spawnSync(['bash', INSTALL_SCRIPT], {
        env: {
          ...process.env,
          LILKA_CLI_TARBALL: tarballPath,
          LILKA_CLI_INSTALL_DIR: installDir,
          LILKA_CLI_BIN_DIR: binDir,
          LILKA_CLI_SKIP_VERIFY: '1',
        },
      });

      expect(bypassed.exitCode).toBe(0);
      expect(bypassed.stdout.toString()).toContain('Skipping SHA256 verification');
      expect(existsSync(path.join(binDir, 'lilka'))).toBe(true);
    } finally {
      rmSync(workDir, { recursive: true, force: true });
    }
  });

  it('rejects unsupported operating systems and architectures clearly', () => {
    const badOs = Bun.spawnSync(['bash', INSTALL_SCRIPT], {
      env: { ...process.env, LILKA_CLI_OS: 'FreeBSD' },
    });
    expect(badOs.exitCode).not.toBe(0);
    expect(badOs.stderr.toString()).toContain('unsupported operating system');

    const badArch = Bun.spawnSync(['bash', INSTALL_SCRIPT], {
      env: { ...process.env, LILKA_CLI_OS: 'Linux', LILKA_CLI_ARCH: 'riscv64' },
    });
    expect(badArch.exitCode).not.toBe(0);
    expect(badArch.stderr.toString()).toContain('unsupported architecture');
  });
});
