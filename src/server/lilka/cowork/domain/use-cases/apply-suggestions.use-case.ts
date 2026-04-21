import { dirname, join } from 'node:path';
import { Inject, Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { FilesystemContract } from '../contracts/filesystem.contract';

export interface ApplySuggestionsInput {
  picks: Array<{
    path: string;
    kind: string;
  }>;
}

export interface ApplySuggestionsResult {
  applied: Array<{ path: string; movedTo: string }>;
  failed: Array<{ path: string; error: string }>;
}

/**
 * Applies Scout classification suggestions by moving each picked file into a
 * sibling folder named after its `kind` (e.g., `.../Recibos/`). Creates the
 * target folder on demand. This is the deterministic "bucket-by-kind"
 * behavior — the layered LLM classifier pipeline (#14) feeds the `kind`
 * upstream.
 */
@Injectable()
export class ApplySuggestionsUseCase {
  constructor(
    private readonly logger: PinoLogger,
    @Inject(FilesystemContract) private readonly fs: FilesystemContract,
  ) {}

  async execute(input: ApplySuggestionsInput): Promise<ApplySuggestionsResult> {
    this.logger.info(`input=${JSON.stringify({ count: input.picks.length })}`);
    const applied: ApplySuggestionsResult['applied'] = [];
    const failed: ApplySuggestionsResult['failed'] = [];

    for (const pick of input.picks) {
      try {
        const kind = this.normalizeKind(pick.kind);
        if (!kind) {
          failed.push({ path: pick.path, error: 'kind vazio ou inválido' });
          continue;
        }
        const parent = dirname(pick.path);
        const targetFolder = join(parent, kind);
        await this.fs.ensureDirectory(targetFolder);
        const destination = join(targetFolder, this.basename(pick.path));
        await this.fs.moveFile(pick.path, destination);
        applied.push({ path: pick.path, movedTo: destination });
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        this.logger.warn(`applySuggestions failed for ${pick.path}: ${message}`);
        failed.push({ path: pick.path, error: message });
      }
    }

    this.logger.info(`completed applied=${applied.length} failed=${failed.length}`);
    return { applied, failed };
  }

  private normalizeKind(kind: string): string {
    const trimmed = kind.trim();
    if (!trimmed) return '';
    // Sanitize: strip path separators and keep just a single folder segment
    return trimmed.replace(/[\\/]+/g, '_').slice(0, 64);
  }

  private basename(path: string): string {
    const idx = path.lastIndexOf('/');
    return idx === -1 ? path : path.slice(idx + 1);
  }
}
