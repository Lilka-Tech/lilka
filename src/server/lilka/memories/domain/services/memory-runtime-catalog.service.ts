import { Injectable } from '@nestjs/common';
import { MemoryBackendKind } from '../memory-runtime.types';

export type MemoryRuntimeArtifact = {
  backend: MemoryBackendKind;
  version: string;
  kind: 'archive' | 'python-package';
  executable: string;
  archiveUrl?: string;
  sha256?: string;
  package?: string;
};

const AI_MEMORY_VERSION = '2.0.3';
const MEMPALACE_VERSION = '3.9.0';

/** Verified against the pinned 2.0.3 CLI/config and current upstream source.
 * Change these flags only together with a runtime probe and launch coverage. */
export const AI_MEMORY_PORTABLE_WIKI_CAPABILITY = Object.freeze({
  version: AI_MEMORY_VERSION,
  externalWikiRoot: false,
  hostManagedWikiGit: false,
});

const AI_MEMORY_RELEASE_BASE = `https://github.com/akitaonrails/ai-memory/releases/download/v${AI_MEMORY_VERSION}`;
const AI_MEMORY_ARCHIVES: Record<string, { name: string; sha256: string }> = {
  'darwin-arm64': {
    name: 'ai-memory-macos-aarch64.tar.gz',
    // Public integrity checksum for a pinned artifact/schema, not an authentication secret.
    // nestjs-doctor-ignore-next-line security/no-hardcoded-secrets
    sha256: '466498c3dfb59b495d5ec232622357215a571dccbe4494cc3a03afa98251143f',
  },
  'darwin-x64': {
    name: 'ai-memory-macos-x86_64.tar.gz',
    // Public integrity checksum for a pinned artifact/schema, not an authentication secret.
    // nestjs-doctor-ignore-next-line security/no-hardcoded-secrets
    sha256: '6a47c4078215b62fd0f190892fb07cce08b6ae88dbaed324a4310b9dffd56bd6',
  },
  'linux-arm64': {
    name: 'ai-memory-linux-aarch64.tar.gz',
    // Public integrity checksum for a pinned artifact/schema, not an authentication secret.
    // nestjs-doctor-ignore-next-line security/no-hardcoded-secrets
    sha256: 'c053935c88c0b3f22a28a9a138fdbdbc9eb3ca5aa8626a3128fb56611460d32e',
  },
  'linux-x64': {
    name: 'ai-memory-linux-x86_64.tar.gz',
    // Public integrity checksum for a pinned artifact/schema, not an authentication secret.
    // nestjs-doctor-ignore-next-line security/no-hardcoded-secrets
    sha256: 'bdc2ae7623eb3bf39eb446f4c2b51aa65e60ce4496ac2c4c9618d14f59e464c9',
  },
  'win32-x64': {
    name: 'ai-memory-windows-x86_64.zip',
    // Public integrity checksum for a pinned artifact/schema, not an authentication secret.
    // nestjs-doctor-ignore-next-line security/no-hardcoded-secrets
    sha256: 'f5614fe3da119696ef31182032dc09cb145f71efcc8a401c50a339542a52e9e8',
  },
};

@Injectable()
export class MemoryRuntimeCatalogService {
  resolve(backend: MemoryBackendKind, platform = process.platform, arch = process.arch): MemoryRuntimeArtifact {
    if (backend === MemoryBackendKind.INVESTIGATIVE) {
      return {
        backend,
        version: MEMPALACE_VERSION,
        kind: 'python-package',
        executable: platform === 'win32' ? 'Scripts/mempalace-mcp.exe' : 'bin/mempalace-mcp',
        package: `mempalace==${MEMPALACE_VERSION}`,
      };
    }

    const artifact = AI_MEMORY_ARCHIVES[`${platform}-${arch}`];
    if (!artifact) throw new Error(`ai-memory ${AI_MEMORY_VERSION} is not packaged for ${platform}/${arch}`);
    return {
      backend,
      version: AI_MEMORY_VERSION,
      kind: 'archive',
      executable: platform === 'win32' ? 'ai-memory.exe' : 'ai-memory',
      archiveUrl: `${AI_MEMORY_RELEASE_BASE}/${artifact.name}`,
      sha256: artifact.sha256,
    };
  }
}
