import { BadRequestException, Injectable } from '@nestjs/common';
import Ajv from 'ajv';
import { loadJsZip } from '@/server/shared/helpers/jszip-runtime.helper';
import { MarketplaceToolArtifactSchema } from '@/server/shared/schemas/custom-tool.schema';
import type { MarketplaceArtifactMetadata, MarketplaceArtifactType } from '../entities/marketplace.entities';
import { assertMarketplaceZipSafe } from './marketplace-zip-safety';

const MAX_FILES = 1_000;
const MAX_EXTRACTED_BYTES = 32 * 1024 * 1024;
const MAX_DEPTH = 12;
const SECRET_PATTERN =
  /(-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----|gh[pousr]_[A-Za-z0-9]{20,}|AKIA[0-9A-Z]{16}|(?:api[_-]?key|password|token)\s*[:=]\s*['"][^'"$]{8,})/i;
const PRIVATE_LOCK_URL = /(?:https?|git\+ssh):\/\/(?:localhost|127\.|10\.|192\.168\.|172\.(?:1[6-9]|2\d|3[01])\.)/i;

@Injectable()
export class MarketplaceToolValidatorService {
  async validate(
    bytes: Uint8Array,
    type: Exclude<MarketplaceArtifactType, 'plugin'>,
    declared: MarketplaceArtifactMetadata,
    identity: { artifactRef: string; version: string },
  ): Promise<MarketplaceArtifactMetadata> {
    if (!declared.redistributionAttested) throw new BadRequestException('Tool redistribution rights must be attested');
    await assertMarketplaceZipSafe(bytes, { files: MAX_FILES, extractedBytes: MAX_EXTRACTED_BYTES, fileBytes: 2 * 1024 * 1024, depth: MAX_DEPTH });
    const JSZip = await loadJsZip();
    const zip = await JSZip.loadAsync(bytes, {
      checkCRC32: true,
      createFolders: false,
    });
    const entries = Object.values(zip.files);
    if (entries.length > MAX_FILES) throw new BadRequestException(`Tool package exceeds ${MAX_FILES} files`);
    let extractedBytes = 0;
    let manifest: unknown;
    for (const entry of entries) {
      const path = entry.name.replaceAll('\\', '/');
      if (path.startsWith('/') || path.startsWith('../') || path.includes('/../') || path.split('/').length > MAX_DEPTH)
        throw new BadRequestException(`Package path is unsafe: ${entry.name}`);
      const mode = entry.unixPermissions;
      if (typeof mode === 'number' && (mode & 0o170000) === 0o120000) throw new BadRequestException(`Symlinks are forbidden: ${entry.name}`);
      if (entry.dir) continue;
      const content = await entry.async('uint8array');
      if (content.byteLength > 2 * 1024 * 1024) throw new BadRequestException(`Tool package file exceeds 2 MiB: ${entry.name}`);
      extractedBytes += content.byteLength;
      if (extractedBytes > MAX_EXTRACTED_BYTES) throw new BadRequestException('Tool package extracted content exceeds 32 MiB');
      const text = new TextDecoder().decode(content);
      if (content.includes(0)) throw new BadRequestException(`Binary files are forbidden in tool packages: ${entry.name}`);
      if (SECRET_PATTERN.test(text)) throw new BadRequestException(`Potential credential detected in ${entry.name}`);
      if (/lock(?:\.json|\.yaml|\.lock)$/.test(path) && PRIVATE_LOCK_URL.test(text)) throw new BadRequestException(`Private dependency URL in ${entry.name}`);
      if (path === 'tool.json' || path === 'tool-pack.json' || path === 'package.json') manifest = JSON.parse(text);
    }
    if (!manifest) throw new BadRequestException('tool.json, tool-pack.json or package.json is required');
    const embedded = (manifest as { artifact?: unknown }).artifact;
    const artifactInput =
      embedded ??
      Object.fromEntries(
        [
          'schemaVersion',
          'type',
          'ref',
          'name',
          'runtimeName',
          'description',
          'version',
          'inputSchema',
          'outputSchema',
          'executor',
          'permissions',
          'compatibility',
          'publisher',
          'source',
          'tools',
        ].flatMap((key) => (key in (manifest as Record<string, unknown>) ? [[key, (manifest as Record<string, unknown>)[key]] as const] : [])),
      );
    const artifact = MarketplaceToolArtifactSchema.parse(artifactInput);
    if (artifact.version !== identity.version) throw new BadRequestException('Declared artifact version does not match package manifest');
    if (artifact.ref !== identity.artifactRef) throw new BadRequestException('Declared artifact ref does not match package manifest');
    if ((type === 'tool' && artifact.type !== 'tool') || (type === 'toolPack' && artifact.type !== 'toolPack'))
      throw new BadRequestException('Declared artifact type does not match package manifest');
    const tools = artifact.type === 'tool' ? [artifact] : artifact.tools;
    const refs = new Set(tools.map((tool) => tool.ref));
    const ajv = new Ajv({ allErrors: true, strict: false });
    for (const tool of tools) {
      try {
        ajv.compile(tool.inputSchema);
        if (tool.outputSchema) ajv.compile(tool.outputSchema);
      } catch (error) {
        throw new BadRequestException(`Invalid JSON Schema in ${tool.ref}: ${error instanceof Error ? error.message : String(error)}`);
      }
      if (tool.executor.type === 'composition') {
        if (artifact.type === 'tool') throw new BadRequestException('Public composition tools must be published inside a pack with their dependencies');
        const missing = tool.executor.nodes.map((node) => node.toolRef).filter((ref) => !refs.has(ref));
        if (missing.length) throw new BadRequestException(`Composition ${tool.ref} references tools outside its pack: ${[...new Set(missing)].join(', ')}`);
      }
      if (tool.executor.type === 'http') {
        const host = new URL(tool.executor.url.replace(/\$\{[^}]+\}/g, 'placeholder')).hostname.toLowerCase();
        if (!tool.permissions.network.hosts.some((allowed) => allowed === host || (allowed.startsWith('*.') && host.endsWith(allowed.slice(1)))))
          throw new BadRequestException(`HTTP executor host is not declared: ${host}`);
      }
      if (tool.executor.type !== 'script') continue;
      const source = Object.values(tool.executor.files).join('\n');
      const infersNetwork = /\b(fetch|axios|https?\.|urllib|requests)\b/.test(source);
      const infersSubprocess = /\b(child_process|spawn|execFile|subprocess|os\.system)\b/.test(source);
      const infersFilesystem = /\b(node:fs|from ['"]fs|open\s*\(|pathlib|shutil)\b/.test(source);
      if (infersNetwork && tool.permissions.network.hosts.length === 0)
        throw new BadRequestException(`Script ${tool.ref} appears to use network without declared hosts`);
      if (infersSubprocess && !tool.permissions.subprocess) throw new BadRequestException(`Script ${tool.ref} appears to spawn processes without permission`);
      if (infersFilesystem && tool.permissions.filesystem === 'none')
        throw new BadRequestException(`Script ${tool.ref} appears to use filesystem without permission`);
    }
    return {
      ...declared,
      artifactType: type,
      reportVersion: 1,
      compatibilityReport: {
        ...declared.compatibilityReport,
        validated: true,
        fileCount: entries.length,
        extractedBytes,
      },
      permissionSummary: artifact.permissions,
    };
  }
}
