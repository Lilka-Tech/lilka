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

  async read(root: string): Promise<PortableManifest> {
    return PortableManifestSchema.parse(JSON.parse(await this.filesystem.readText(root, 'lilka.json')));
  }

  async write(root: string, value: PortableManifest): Promise<{ manifest: PortableManifest; digest: string }> {
    const manifest = PortableManifestSchema.parse(value);
    const source = canonical(manifest);
    await this.filesystem.writeTextAtomic(root, 'lilka.json', source);
    return { manifest, digest: createHash('sha256').update(source).digest('hex') };
  }
}
