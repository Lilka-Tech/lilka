import { spawnSync } from 'node:child_process';

export function resolveAcpPlatformKey(): string {
  const arch = process.arch === 'arm64' ? 'aarch64' : process.arch === 'x64' ? 'x86_64' : process.arch;
  switch (process.platform) {
    case 'darwin':
      return `darwin-${arch}`;
    case 'linux':
      return `linux-${arch}`;
    case 'win32':
      return `windows-${arch}`;
    default:
      throw new Error(`Plataforma não suportada para instalação ACP: ${process.platform}`);
  }
}

export function commandExists(command: string): boolean {
  const checker = process.platform === 'win32' ? 'where' : 'which';
  const result = spawnSync(checker, [command], { stdio: 'ignore' });
  return result.status === 0;
}
