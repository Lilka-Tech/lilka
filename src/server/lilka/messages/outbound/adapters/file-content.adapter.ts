import { resolve } from 'node:path';
import { BadRequestException, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import type { Repository } from 'typeorm';
import { GetFileStatUseCase } from '@/server/lilka/filesystem/domain/use-cases/get-file-stat.use-case';
import { ReadFileUseCase } from '@/server/lilka/filesystem/domain/use-cases/read-file.use-case';
import { ReadFileBinaryUseCase } from '@/server/lilka/filesystem/domain/use-cases/read-file-binary.use-case';
import { ProjectEntity } from '@/server/lilka/projects/domain/entities/project.entity';
import { MimeHelper } from '@/server/shared/helpers/mime.helper';
import type { BinaryFileContent } from '../../domain/contracts/file-content.contract';
import { FileContentContract } from '../../domain/contracts/file-content.contract';

@Injectable()
export class FileContentAdapter implements FileContentContract {
  constructor(
    @InjectPinoLogger(FileContentAdapter.name)
    private readonly logger: PinoLogger,
    private readonly readFileUseCase: ReadFileUseCase,
    private readonly readFileBinaryUseCase: ReadFileBinaryUseCase,
    private readonly getFileStatUseCase: GetFileStatUseCase,
    @InjectRepository(ProjectEntity) private readonly projects: Repository<ProjectEntity>,
  ) {}

  async readText(path: string, projectId?: string | null): Promise<string> {
    this.logger.debug(`input=${JSON.stringify({ path })}`);
    try {
      const scoped = await this.resolveProjectPath(path, projectId);
      const file = await this.readFileUseCase.execute(scoped.path, scoped.root);
      const result = typeof file.content === 'string' ? file.content : (file.stringContent ?? '');
      this.logger.debug('completed');
      return result;
    } catch (err) {
      this.logError(err);
      throw err;
    }
  }

  async readBinary(path: string, projectId?: string | null): Promise<BinaryFileContent> {
    this.logger.debug(`input=${JSON.stringify({ path })}`);
    try {
      const scoped = await this.resolveProjectPath(path, projectId);
      const file = await this.readFileBinaryUseCase.execute(scoped.path, scoped.root);
      const content = Buffer.isBuffer(file.content) ? file.content.toString('base64') : (file.base64 ?? '');
      const result = { base64: content, mimeType: MimeHelper.normalize(file.mimeType) };
      this.logger.debug('completed');
      return result;
    } catch (err) {
      this.logError(err);
      throw err;
    }
  }

  async stat(path: string, projectId?: string | null): Promise<{ size: number; isFile: boolean }> {
    this.logger.debug(`input=${JSON.stringify({ path })}`);
    try {
      const scoped = await this.resolveProjectPath(path, projectId);
      const stat = await this.getFileStatUseCase.execute(scoped.path, scoped.root);
      const result = { size: stat.size, isFile: stat.isFile === true };
      this.logger.debug('completed');
      return result;
    } catch (err) {
      this.logError(err);
      throw err;
    }
  }

  private async resolveProjectPath(path: string, projectId?: string | null): Promise<{ path: string; root?: string }> {
    if (!projectId) return { path };
    const project = await this.projects.findOne({ where: { id: projectId }, select: { id: true, localFolderPath: true } });
    if (!project?.localFolderPath?.trim()) throw new BadRequestException('A valid project folder is required for file mentions');
    return { path: resolve(project.localFolderPath, path), root: project.localFolderPath };
  }

  private logError(error: unknown): void {
    const message = error instanceof Error ? error.message : String(error);
    this.logger.error(`error=${message}`);
  }
}
