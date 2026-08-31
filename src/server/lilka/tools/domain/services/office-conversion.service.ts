import { execFile } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { BadRequestException, Injectable } from '@nestjs/common';
import type JSZip from 'jszip';
import { loadJsZip } from '@/server/shared/helpers/jszip-runtime.helper';
import type { BookType } from 'xlsx';
import { lazyModule } from '@/server/shared/helpers/lazy-module.helper';

const execFileAsync = promisify(execFile);
const loadXlsx = lazyModule(() => import('xlsx'));

export type SpreadsheetCell = string | number | boolean | null;

export interface SpreadsheetSheet {
  name: string;
  rows: SpreadsheetCell[][];
}

export interface SpreadsheetData {
  sheets: SpreadsheetSheet[];
}

export type OfficeDocumentFormat = 'docx' | 'pptx';

/**
 * Local, offline conversion engine for office documents. Spreadsheets are
 * handled fully in-process with SheetJS; Word/PowerPoint use `pandoc`
 * (docx <-> markdown, markdown -> pptx). PPTX reading extracts the textual
 * OOXML slide content directly, keeping this path independent of a platform
 * LibreOffice filter.
 */
@Injectable()
export class OfficeConversionService {
  private pandocPathPromise: Promise<string> | null = null;

  // --- Spreadsheets (SheetJS, in-process) ---

  async readSpreadsheet(buffer: Buffer): Promise<SpreadsheetData> {
    const Xlsx = await loadXlsx();
    const workbook = Xlsx.read(buffer, { type: 'buffer' });
    const sheets: SpreadsheetSheet[] = workbook.SheetNames.map((name) => {
      const worksheet = workbook.Sheets[name];
      const rows = worksheet ? (Xlsx.utils.sheet_to_json(worksheet, { header: 1, defval: '', raw: false }) as SpreadsheetCell[][]) : [];
      return { name, rows };
    });
    return { sheets };
  }

  async writeSpreadsheet(data: SpreadsheetData, bookType: BookType = 'xlsx'): Promise<Buffer> {
    const Xlsx = await loadXlsx();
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

  /** Converts a docx or pptx file to GitHub-flavoured markdown. */
  async documentToMarkdown(buffer: Buffer, format: OfficeDocumentFormat): Promise<string> {
    if (format === 'docx') {
      return this.pandocConvert(buffer, '.docx', ['-f', 'docx', '-t', 'gfm', '--wrap=none', '--extract-media', '.']);
    }
    return this.pptxToMarkdown(buffer);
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

  private async pptxToMarkdown(buffer: Buffer): Promise<string> {
    let archive: JSZip;
    try {
      archive = await (await loadJsZip()).loadAsync(buffer);
    } catch {
      throw new BadRequestException('The PowerPoint file is not a valid .pptx archive.');
    }

    const slideEntries = Object.values(archive.files)
      .filter((entry) => /^ppt\/slides\/slide\d+\.xml$/.test(entry.name))
      .sort((left, right) => slideNumber(left.name) - slideNumber(right.name));
    if (slideEntries.length === 0) {
      throw new BadRequestException('The PowerPoint file does not contain readable slides.');
    }

    const slides = await Promise.all(
      slideEntries.map(async (entry, index) => {
        const xml = await entry.async('string');
        const text = pptxSlideText(xml);
        return `## Slide ${index + 1}${text ? `\n\n${text}` : ''}`;
      }),
    );
    return slides.join('\n\n---\n\n');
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

function slideNumber(path: string): number {
  return Number(path.match(/slide(\d+)\.xml$/)?.[1] ?? 0);
}

function pptxSlideText(xml: string): string {
  const paragraphs = xml.match(/<a:p(?:\s[^>]*)?>[\s\S]*?<\/a:p>/g) ?? [];
  return paragraphs
    .map((paragraph) => [...paragraph.matchAll(/<a:t(?:\s[^>]*)?>([\s\S]*?)<\/a:t>/g)].map((match) => decodeXmlText(match[1])).join(''))
    .filter(Boolean)
    .join('\n\n');
}

function decodeXmlText(value: string): string {
  return value
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&')
    .replace(/&#(\d+);/g, (_, code: string) => String.fromCodePoint(Number(code)))
    .replace(/&#x([\da-f]+);/gi, (_, code: string) => String.fromCodePoint(Number.parseInt(code, 16)));
}
