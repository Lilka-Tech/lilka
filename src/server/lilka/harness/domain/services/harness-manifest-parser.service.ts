import { Injectable } from '@nestjs/common';
import { parseDocument, stringify } from 'yaml';
import {
  type HarnessLockV1,
  HarnessLockV1Schema,
  HarnessManifestSchema,
  type HarnessManifestV2,
  type WorkspaceManifestV1,
  WorkspaceManifestV1Schema,
} from '@/server/shared/schemas/harness-git.schema';
import { HarnessSecurityService } from './harness-security.service';

@Injectable()
export class HarnessManifestParser {
  constructor(private readonly security: HarnessSecurityService) {}

  parseManifest(source: string): HarnessManifestV2 {
    return this.parse(source, HarnessManifestSchema, 'manifest.yaml');
  }

  parseWorkspace(source: string): WorkspaceManifestV1 {
    return this.parse(source, WorkspaceManifestV1Schema, 'workspace.yaml');
  }

  parseLock(source: string): HarnessLockV1 {
    return this.parse(source, HarnessLockV1Schema, 'lock.yaml');
  }

  parseUnknown(source: string, label: string): unknown {
    if (Buffer.byteLength(source, 'utf8') > this.security.maxDocumentBytes) throw new Error(`${label} exceeds the harness document limit`);
    const document = parseDocument(source, { prettyErrors: true, strict: true });
    if (document.errors.length) throw new Error(`${label}: ${document.errors.map((error) => error.message).join('; ')}`);
    const value = document.toJS({ maxAliasCount: 0 });
    this.security.assertSafeDocument(value, label);
    return value;
  }

  stringify(value: HarnessManifestV2 | WorkspaceManifestV1 | HarnessLockV1): string {
    return this.stringifyUnknown(value);
  }

  stringifyUnknown(value: unknown): string {
    this.security.assertSafeDocument(value);
    return stringify(value, { aliasDuplicateObjects: false, lineWidth: 120, sortMapEntries: true });
  }

  /**
   * Returns the value as it will exist after a write→read cycle: `stringifyUnknown`
   * then `parseUnknown`. Digesting THIS instead of the raw in-memory value closes
   * the gap that let a projection digest (taken from the DB value) drift from the
   * verify digest (taken from the reparsed file), which used to make the projection
   * fail forever with "changed outside projection" without any real external edit.
   */
  canonicalizeUnknown(value: unknown, label = 'resource'): unknown {
    return this.parseUnknown(this.stringifyUnknown(value), label);
  }

  private parse<T>(source: string, schema: { parse(value: unknown): T }, label: string): T {
    if (Buffer.byteLength(source, 'utf8') > this.security.maxDocumentBytes) throw new Error(`${label} exceeds the harness document limit`);
    return schema.parse(this.parseUnknown(source, label));
  }
}
