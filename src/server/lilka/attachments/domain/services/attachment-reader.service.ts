import { readFile } from 'node:fs/promises';
import { Injectable, NotFoundException } from '@nestjs/common';
import { AttachmentRepository } from '../repositories/attachment.repository';

export interface AttachmentReadResult {
  id: string;
  name: string;
  mimeType: string;
  size: number;
  bytes: Buffer;
  dataUrl: string;
  textPreview?: string;
}

@Injectable()
export class AttachmentReaderService {
  constructor(private readonly repo: AttachmentRepository) {}

  async readMany(ids: string[], userProfileId?: string): Promise<AttachmentReadResult[]> {
    const rows = await this.repo.findByIds([...new Set(ids)], userProfileId);
    const byId = new Map(rows.map((row) => [row.id, row]));
    const results: AttachmentReadResult[] = [];
    for (const id of ids) {
      const attachment = byId.get(id);
      if (!attachment) throw new NotFoundException(`Attachment ${id} not found`);
      const filePath = attachment.storagePath ?? attachment.filePath;
      const bytes = await readFile(filePath);
      results.push({
        id: attachment.id,
        name: attachment.name,
        mimeType: attachment.mimeType,
        size: attachment.size,
        bytes,
        dataUrl: `data:${attachment.mimeType};base64,${bytes.toString('base64')}`,
        textPreview: this.toTextPreview(bytes, attachment.mimeType),
      });
    }
    return results;
  }

  private toTextPreview(bytes: Buffer, mimeType: string): string | undefined {
    if (!mimeType.startsWith('text/') && !['application/json', 'application/xml', 'application/javascript'].includes(mimeType)) return undefined;
    return bytes.toString('utf8').slice(0, 20_000);
  }
}
