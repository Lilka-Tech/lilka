import { execFile } from 'node:child_process';
import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { BadRequestException, Injectable } from '@nestjs/common';
import * as Xlsx from 'xlsx';

const execFileAsync = promisify(execFile);

export type SpreadsheetCell = string | number | boolean | null;

export interface SpreadsheetSheet {
  name: string;
  rows: SpreadsheetCell[][];
}

export interface SpreadsheetData {
  sheets: SpreadsheetSheet[];
}

export type OfficeDocumentFormat = 'docx' | 'pptx';

const SOFFICE_CANDIDATES = ['soffice', 'libreoffice', '/Applications/LibreOffice.app/Contents/MacOS/soffice'];

/**
 * Local, offline conversion engine for office documents. Spreadsheets are
 * handled fully in-process with SheetJS; Word/PowerPoint use `pandoc`
 * (docx <-> markdown, markdown -> pptx) and, when available, LibreOffice
 * (`soffice`) for reading PowerPoint. Missing binaries degrade with a clear
 * message instead of crashing, mirroring the ffmpeg/whisper approach.
 */
@Injectable()
export class OfficeConversionService {
  private pandocPathPromise: Promise<string> | null = null;
  private sofficePathPromise: Promise<string | null> | null = null;

  // --- Spreadsheets (SheetJS, in-process) ---

  readSpreadsheet(buffer: Buffer): SpreadsheetData {
    const workbook = Xlsx.read(buffer, { type: 'buffer' });
    const sheets: SpreadsheetSheet[] = workbook.SheetNames.map((name) => {
      const worksheet = workbook.Sheets[name];
      const rows = worksheet ? (Xlsx.utils.sheet_to_json(worksheet, { header: 1, defval: '', raw: false }) as SpreadsheetCell[][]) : [];
      return { name, rows };
    });
    return { sheets };
  }

  writeSpreadsheet(data: SpreadsheetData, bookType: Xlsx.BookType = 'xlsx'): Buffer {
    if (data.sheets.length === 0) {
      throw new BadRequestException('A spreadsheet must contain at least one sheet.');
    }
    const workbook = Xlsx.utils.book_new();
    for (const sheet of data.sheets) {
      const worksheet = Xlsx.utils.aoa_to_sheet(sheet.rows.length > 0 ? sheet.rows : [[]]);
      Xlsx.utils.book_append_sheet(workbook, worksheet, sanitizeSheetName(sheet.name));
    }
    const output = Xlsx.write(workbook, { type: 'buffer', bookType }) as Buffer;
    return Buffer.isBuffer(output) ? output : Buffer.from(output);
  }

  // --- Word / PowerPoint (pandoc + optional LibreOffice) ---

  /** Converts a docx (or pptx via LibreOffice) file to GitHub-flavoured markdown. */
  async documentToMarkdown(buffer: Buffer, format: OfficeDocumentFormat): Promise<string> {
    if (format === 'docx') {
      return this.pandocConvert(buffer, '.docx', ['-f', 'docx', '-t', 'gfm', '--wrap=none', '--extract-media', '.']);
    }
    // pptx: pandoc cannot read pptx, so rely on LibreOffice text extraction.
    return this.pptxToMarkdownViaLibreOffice(buffer);
  }

  /** Renders markdown back into a docx or pptx buffer using pandoc. */
  async markdownToDocument(markdown: string, format: OfficeDocumentFormat): Promise<Buffer> {
    const pandoc = await this.resolvePandocPath();
    const workDir = await mkdtemp(join(tmpdir(), 'lilka-office-'));
    try {
      const inputPath = join(workDir, 'input.md');
      const outputPath = join(workDir, `output.${format}`);
      await writeFile(inputPath, markdown, 'utf-8');
      await this.runCommand(pandoc, [inputPath, '-f', 'gfm', '-o', outputPath], { timeout: 120_000 });
      return await readFile(outputPath);
    } finally {
      await rm(workDir, { recursive: true, force: true }).catch(() => {});
    }
  }

  async isPandocAvailable(): Promise<boolean> {
    try {
      await this.resolvePandocPath();
      return true;
    } catch {
      return false;
    }
  }

  async isLibreOfficeAvailable(): Promise<boolean> {
    return (await this.resolveSofficePath()) !== null;
  }

  // --- internals ---

  private async pandocConvert(buffer: Buffer, inputExt: string, args: string[]): Promise<string> {
    const pandoc = await this.resolvePandocPath();
    const workDir = await mkdtemp(join(tmpdir(), 'lilka-office-'));
    try {
      const inputPath = join(workDir, `input${inputExt}`);
      await writeFile(inputPath, buffer);
      const { stdout } = await this.runCommand(pandoc, [inputPath, ...args], { timeout: 120_000, cwd: workDir, maxBuffer: 32 * 1024 * 1024 });
      return stdout;
    } finally {
      await rm(workDir, { recursive: true, force: true }).catch(() => {});
    }
  }

  private async pptxToMarkdownViaLibreOffice(buffer: Buffer): Promise<string> {
    const soffice = await this.resolveSofficePath();
    if (!soffice) {
      throw new BadRequestException(
        'Reading PowerPoint (.pptx) requires LibreOffice (soffice) to be installed. Install LibreOffice or convert the file to .docx/markdown first.',
      );
    }
    const workDir = await mkdtemp(join(tmpdir(), 'lilka-office-'));
    try {
      const inputPath = join(workDir, 'input.pptx');
      await writeFile(inputPath, buffer);
      await this.runCommand(soffice, ['--headless', '--convert-to', 'txt:Text', '--outdir', workDir, inputPath], { timeout: 120_000 });
      const produced = (await readdir(workDir)).find((name) => name.endsWith('.txt'));
      if (!produced) {
        throw new BadRequestException('LibreOffice did not produce readable text for this presentation.');
      }
      const text = await readFile(join(workDir, produced), 'utf-8');
      return text.trim();
    } finally {
      await rm(workDir, { recursive: true, force: true }).catch(() => {});
    }
  }

  private async resolvePandocPath(): Promise<string> {
    if (!this.pandocPathPromise) {
      this.pandocPathPromise = this.assertExecutable('pandoc', ['--version']).catch((error) => {
        this.pandocPathPromise = null;
        throw error;
      });
    }
    return this.pandocPathPromise;
  }

  private async resolveSofficePath(): Promise<string | null> {
    if (!this.sofficePathPromise) {
      this.sofficePathPromise = (async () => {
        for (const candidate of SOFFICE_CANDIDATES) {
          try {
            await execFileAsync(candidate, ['--version'], { timeout: 10_000 });
            return candidate;
          } catch {}
        }
        return null;
      })();
    }
    return this.sofficePathPromise;
  }

  private async assertExecutable(executable: string, args: string[]): Promise<string> {
    try {
      await execFileAsync(executable, args, { timeout: 10_000 });
      return executable;
    } catch {
      throw new BadRequestException(
        `Required tool "${executable}" was not found. Install it to enable Word/PowerPoint conversion (e.g. "brew install ${executable}").`,
      );
    }
  }

  private async runCommand(executable: string, args: string[], options?: { timeout?: number; cwd?: string; maxBuffer?: number }) {
    try {
      return await execFileAsync(executable, args, {
        timeout: options?.timeout ?? 120_000,
        cwd: options?.cwd,
        maxBuffer: options?.maxBuffer ?? 16 * 1024 * 1024,
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      throw new BadRequestException(`Office conversion failed while running ${executable}: ${message}`);
    }
  }
}

function sanitizeSheetName(name: string): string {
  const cleaned = (name || 'Sheet')
    .replace(/[\\/?*[\]:]/g, ' ')
    .slice(0, 31)
    .trim();
  return cleaned || 'Sheet';
}
