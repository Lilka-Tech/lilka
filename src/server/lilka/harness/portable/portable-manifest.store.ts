import { createHash } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { PortableFilesystem } from './portable-filesystem.service';
import { type PortableManifest, PortableManifestSchema } from './portable-manifest.schema';

function canonical(value: unknown): string {
  const sort = (item: unknown): unknown => {
    if (Array.isArray(item)) return item.map(sort);
    if (item && typeof item === 'object')
      return Object.fromEntries(
        Object.entries(item as Record<string, unknown>)
          .sort(([left], [right]) => left.localeCompare(right))
          .map(([key, child]) => [key, sort(child)]),
      );
    return item;
  };
  return `${JSON.stringify(sort(value), null, 2)}\n`;
}

@Injectable()
export class PortableManifestStore {
  constructor(private readonly filesystem: PortableFilesystem) {}

  private readonly observedSources = new WeakMap<PortableManifest, string>();

  async read(root: string): Promise<PortableManifest> {
    const source = await this.filesystem.readText(root, 'lilka.json');
    const manifest = PortableManifestSchema.parse(JSON.parse(source));
    this.observedSources.set(manifest, source);
    return manifest;
  }

  async write(
    root: string,
    value: PortableManifest,
    options: { expected?: PortableManifest | null } = {},
  ): Promise<{ manifest: PortableManifest; digest: string }> {
    const manifest = PortableManifestSchema.parse(value);
    const source = canonical(manifest);
    const current = await this.filesystem.readText(root, 'lilka.json').catch((error: NodeJS.ErrnoException) => {
      if (error.code === 'ENOENT') return null;
      throw error;
    });
    // Never replace unsupported or malformed content, even for callers that
    // initialize a manifest rather than derive it from an earlier read.
    if (current !== null) PortableManifestSchema.parse(JSON.parse(current));
    if (source !== current) {
      if (options.expected !== undefined) {
        const expected = options.expected === null ? null : (this.observedSources.get(options.expected) ?? canonical(options.expected));
        if (expected !== current) throw new Error('Portable manifest changed during reconciliation; preserving the external version');
      }
      await this.filesystem.writeTextAtomic(root, 'lilka.json', source, { expectedText: current });
    }
    this.observedSources.set(manifest, source);
    return { manifest, digest: createHash('sha256').update(source).digest('hex') };
  }
}
