import { readFile } from 'node:fs/promises';
import { extname } from 'node:path';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { Input, Mutation, Query, Router } from 'nestjs-trpc';
import { FileValidationService } from '@/server/shared/modules/filesystem/file-validation.service';
import { OfficeConversionService } from '../../domain/services/office-conversion.service';
import type { OfficeDocumentToMarkdownInput, OfficeMarkdownToDocumentInput } from '../dtos/office.dto';
import { OfficeBinaryResponseSchema, OfficeDocumentToMarkdownSchema, OfficeMarkdownResponseSchema, OfficeMarkdownToDocumentSchema } from '../dtos/office.dto';

@Router()
export class OfficeRouter {
  constructor(
    @InjectPinoLogger(OfficeRouter.name)
    private readonly logger: PinoLogger,
    private readonly fileValidation: FileValidationService,
    private readonly office: OfficeConversionService,
  ) {}

  @Query({ input: OfficeDocumentToMarkdownSchema, output: OfficeMarkdownResponseSchema })
  async documentToMarkdown(@Input() data: OfficeDocumentToMarkdownInput) {
    this.logger.info(`Converting document to markdown: path=${data.path}`);
    const validatedPath = await this.fileValidation.validatePath(data.path, data.projectRoot);
    const buffer = await readFile(validatedPath);
    const format = extname(validatedPath).toLowerCase() === '.pptx' ? 'pptx' : 'docx';
    const markdown = await this.office.documentToMarkdown(buffer, format);
    this.logger.debug('completed');
    return { markdown };
  }

  @Mutation({ input: OfficeMarkdownToDocumentSchema, output: OfficeBinaryResponseSchema })
  async markdownToDocument(@Input() data: OfficeMarkdownToDocumentInput) {
    this.logger.info(`Converting markdown to document: format=${data.format}`);
    const buffer = await this.office.markdownToDocument(data.markdown, data.format);
    this.logger.debug('completed');
    return { base64: buffer.toString('base64') };
  }
}
