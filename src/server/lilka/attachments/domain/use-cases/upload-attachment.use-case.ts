import { createHash, randomUUID } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { BadRequestException, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { PinoLogger } from 'nestjs-pino';
import { Repository } from 'typeorm';
import { UserProfileEntity } from '@/server/lilka/user-profile/domain/entities/user-profile.entity';
import { AttachmentDto, type UploadAttachmentInput } from '../dtos/attachment.dto';
import type { AttachmentEntity } from '../entities/attachment.entity';
import { AttachmentRepository } from '../repositories/attachment.repository';
import { MimeSniffer } from '../services/mime-sniffer';

const BASE_DIR = join(homedir(), '.lilka', 'attachments');

/**
 * Stores uploads on disk under ~/.lilka/attachments/<uuid>/<name> and
 * persists metadata. Rejects payloads over MAX_UPLOAD_SIZE_BYTES (10MB)
 * so a malicious base64 blob can't OOM the server. Multimodal feeding
 * into the AI stream is a separate follow-up — the current pipeline
 * only persists; the model does not yet read the file bytes.
 */
@Injectable()
export class UploadAttachmentUseCase {
  constructor(
    private readonly logger: PinoLogger,
    private readonly repo: AttachmentRepository,
    @InjectRepository(UserProfileEntity)
    private readonly userProfileRepo: Repository<UserProfileEntity>,
  ) {}

  async execute(input: UploadAttachmentInput): Promise<AttachmentEntity> {
    this.logger.info(`input=${JSON.stringify({ name: input.name, mimeType: input.mimeType, base64Length: input.dataBase64.length })}`);
    const buffer = Buffer.from(input.dataBase64, 'base64');
    if (buffer.length === 0) throw new BadRequestException('Base64 inválido ou vazio');
    if (buffer.length > AttachmentDto.MAX_UPLOAD_SIZE_BYTES) {
      throw new BadRequestException(`Upload excede o limite de ${AttachmentDto.MAX_UPLOAD_SIZE_BYTES} bytes`);
    }

    // Magic-bytes sniff — rejeita quando os primeiros bytes contradizem o
    // mimeType declarado. Formatos sem assinatura conhecida passam livres.
    const sniff = MimeSniffer.sniff(buffer, input.mimeType);
    if (!sniff.ok) {
      this.logger.warn(`mime-sniff rejected name="${input.name}" declared="${input.mimeType}" detected="${sniff.detected}"`);
      throw new BadRequestException(sniff.reason);
    }

    const id = randomUUID();
    const profile = await this.userProfileRepo.findOne({ where: {} });
    const safeName = sanitizeFilename(input.name);
    const dir = join(BASE_DIR, id);
    await mkdir(dir, { recursive: true });
    const filePath = join(dir, safeName);
    await writeFile(filePath, buffer);

    const entity = await this.repo.create({
      name: safeName,
      mimeType: input.mimeType,
      size: buffer.length,
      filePath,
      storagePath: filePath,
      sha256: createHash('sha256').update(buffer).digest('hex'),
      userProfileId: profile?.id,
    });
    this.logger.info(`completed id=${entity.id} size=${entity.size}`);
    return entity;
  }
}

function sanitizeFilename(raw: string): string {
  // Strip path separators and any parent-dir tricks. Keeps unicode letters.
  return raw
    .replace(/[\\/]+/g, '_')
    .replace(/\.\./g, '_')
    .slice(0, 260);
}
