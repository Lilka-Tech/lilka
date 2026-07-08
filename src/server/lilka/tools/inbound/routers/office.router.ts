import { readFile } from 'node:fs/promises';
import { extname } from 'node:path';
import { Input, Mutation, Query, Router } from 'nestjs-trpc';
import { FileValidationService } from '@/server/shared/modules/filesystem/file-validation.service';
import { OfficeConversionService } from '../../domain/services/office-conversion.service';
import type { OfficeDocumentToMarkdownInput, OfficeMarkdownToDocumentInput } from '../dtos/office.dto';
import { OfficeBinaryResponseSchema, OfficeDocumentToMarkdownSchema, OfficeMarkdownResponseSchema, OfficeMarkdownToDocumentSchema } from '../dtos/office.dto';

@Router()
export class OfficeRouter {
  constructor(
    private readonly fileValidation: FileValidationService,
    private readonly office: OfficeConversionService,
  ) {}

  @Query({ input: OfficeDocumentToMarkdownSchema, output: OfficeMarkdownResponseSchema })
  async documentToMarkdown(@Input() data: OfficeDocumentToMarkdownInput) {
    const validatedPath = await this.fileValidation.validatePath(data.path, data.projectRoot);
    const buffer = await readFile(validatedPath);
    const format = extname(validatedPath).toLowerCase() === '.pptx' ? 'pptx' : 'docx';
    const markdown = await this.office.documentToMarkdown(buffer, format);
    return { markdown };
  }

  @Mutation({ input: OfficeMarkdownToDocumentSchema, output: OfficeBinaryResponseSchema })
  async markdownToDocument(@Input() data: OfficeMarkdownToDocumentInput) {
    const buffer = await this.office.markdownToDocument(data.markdown, data.format);
    return { base64: buffer.toString('base64') };
  }
}
