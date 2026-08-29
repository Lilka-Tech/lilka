import { Injectable } from '@nestjs/common';
import { parseDocument, stringify } from 'yaml';
import {
  type HarnessLockV1,
  HarnessLockV1Schema,
  type HarnessManifestV1,
  HarnessManifestV1Schema,
  type WorkspaceManifestV1,
  WorkspaceManifestV1Schema,
} from '@/server/shared/schemas/harness-git.schema';
import { HarnessSecurityService } from './harness-security.service';

@Injectable()
export class HarnessManifestParser {
  constructor(private readonly security: HarnessSecurityService) {}

  parseManifest(source: string): HarnessManifestV1 {
    return this.parse(source, HarnessManifestV1Schema, 'manifest.yaml');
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

  stringify(value: HarnessManifestV1 | WorkspaceManifestV1 | HarnessLockV1): string {
    return this.stringifyUnknown(value);
  }

  stringifyUnknown(value: unknown): string {
    this.security.assertSafeDocument(value);
    return stringify(value, { aliasDuplicateObjects: false, lineWidth: 120, sortMapEntries: true });
  }

  private parse<T>(source: string, schema: { parse(value: unknown): T }, label: string): T {
    if (Buffer.byteLength(source, 'utf8') > this.security.maxDocumentBytes) throw new Error(`${label} exceeds the harness document limit`);
    return schema.parse(this.parseUnknown(source, label));
  }
}
