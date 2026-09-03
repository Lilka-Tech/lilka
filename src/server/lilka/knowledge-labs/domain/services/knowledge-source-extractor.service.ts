import { lookup } from 'node:dns/promises';
import { realpath } from 'node:fs/promises';
import { extname, resolve, sep } from 'node:path';
import { BadRequestException, Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { KnowledgeSourceType } from '@/server/shared/enums/knowledge-labs/knowledge-source-type.enum';
import { loadJsZip } from '@/server/shared/helpers/jszip-runtime.helper';
import { lazyModule } from '@/server/shared/helpers/lazy-module.helper';
import { KnowledgeConnectorReader } from '../contracts/knowledge-connector-reader.contract';
import type { KnowledgeSourceEntity } from '../entities/knowledge-source.entity';

const MAX_BYTES = 25 * 1024 * 1024;
const loadXlsx = lazyModule(() => import('xlsx'));
const loadPdfJs = lazyModule(() => import('pdfjs-dist/legacy/build/pdf.mjs'));
const TEXT_EXTENSIONS = new Set([
  '.txt',
  '.md',
  '.markdown',
  '.json',
  '.yaml',
  '.yml',
  '.xml',
  '.css',
  '.scss',
  '.js',
  '.jsx',
  '.ts',
  '.tsx',
  '.py',
  '.java',
  '.go',
  '.rs',
  '.sql',
  '.sh',
]);

export interface ExtractedKnowledgeSource {
  content: string;
  parser: string;
  metadata: Record<string, unknown>;
}

@Injectable()
export class KnowledgeSourceExtractorService {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly connectors: KnowledgeConnectorReader,
  ) {}

  async extract(source: KnowledgeSourceEntity): Promise<ExtractedKnowledgeSource> {
    if (source.sourceType === KnowledgeSourceType.TEXT || source.sourceType === KnowledgeSourceType.CODE) {
      return { content: source.content ?? '', parser: source.sourceType, metadata: {} };
    }
    if (source.sourceType === KnowledgeSourceType.URL) return this.extractUrl(source.uri);
    if (source.sourceType === KnowledgeSourceType.FILE) return this.extractFile(source, false);
    if (source.sourceType === KnowledgeSourceType.REPOSITORY) return this.extractFile(source, true);
    if (source.sourceType === KnowledgeSourceType.CONNECTOR) return this.extractConnector(source);
    throw new BadRequestException(`Unsupported source type ${source.sourceType}`);
  }

  private async extractConnector(source: KnowledgeSourceEntity): Promise<ExtractedKnowledgeSource> {
    const connectorId = String(source.metadata?.connectorId ?? '');
    const toolName = String(source.metadata?.toolName ?? '');
    const args = { ...((source.metadata?.arguments ?? {}) as Record<string, unknown>) };
    if (!connectorId || !toolName) throw new BadRequestException('Connector sources require connectorId and toolName metadata');
    const tools = await this.connectors.tools(connectorId);
    const tool = tools.find((candidate) => candidate.name === toolName);
    if (!tool?.execute) throw new BadRequestException('Configured connector read tool is unavailable');
    const pagination = source.metadata?.pagination as { cursorArgument?: string; cursorPath?: string; maxPages?: number } | undefined;
    const pages: unknown[] = [];
    let cursor = source.metadata?.cursor;
    const maxPages = Math.min(Math.max(pagination?.maxPages ?? 1, 1), 100);
    for (let page = 0; page < maxPages; page++) {
      if (pagination?.cursorArgument && cursor) args[pagination.cursorArgument] = cursor;
      const result = await tool.execute(args);
      pages.push(result);
      if (!pagination?.cursorPath) break;
      const nextCursor = pagination.cursorPath
        .split('.')
        .reduce<unknown>((value, key) => (value && typeof value === 'object' ? (value as Record<string, unknown>)[key] : undefined), result);
      if (!nextCursor || nextCursor === cursor) break;
      cursor = nextCursor;
    }
    return {
      content: pages.map((result) => (typeof result === 'string' ? result : JSON.stringify(result, null, 2))).join('\n\n'),
      parser: `connector:${toolName}`,
      metadata: { connectorId, toolName, pageCount: pages.length, checkpoint: cursor ?? null },
    };
  }

  private async extractFile(source: KnowledgeSourceEntity, repository: boolean): Promise<ExtractedKnowledgeSource> {
    if (!source.uri) throw new BadRequestException('Source path is required');
    const rows = (await this.dataSource.query(
      `SELECT p.localFolderPath FROM knowledge_lab_entity l JOIN project_entity p ON p.id = l.projectId WHERE l.id = ?`,
      [source.labId],
    )) as Array<{ localFolderPath?: string | null }>;
    const projectRoot = rows[0]?.localFolderPath;
    if (!projectRoot) throw new BadRequestException('The project has no configured local folder');
    const root = await realpath(projectRoot);
    const candidate = await realpath(resolve(root, source.uri));
    if (candidate !== root && !candidate.startsWith(`${root}${sep}`)) throw new BadRequestException('Source path escapes the project folder');
    if (repository) return this.extractRepository(candidate);
    return this.parseBytes(candidate, await Bun.file(candidate).arrayBuffer());
  }

  private async extractRepository(folder: string): Promise<ExtractedKnowledgeSource> {
    const process = Bun.spawn(['git', '-C', folder, 'ls-files', '-co', '--exclude-standard'], { stdout: 'pipe', stderr: 'pipe' });
    const output = await new Response(process.stdout).text();
    if ((await process.exited) !== 0) throw new BadRequestException('Repository source must be a readable Git worktree');
    const files = output
      .split('\n')
      .filter(Boolean)
      .filter((file) => TEXT_EXTENSIONS.has(extname(file).toLowerCase()))
      .slice(0, 2_000);
    let total = 0;
    const sections: string[] = [];
    for (const relative of files) {
      const path = await realpath(resolve(folder, relative));
      if (!path.startsWith(`${folder}${sep}`)) continue;
      const file = Bun.file(path);
      if (file.size > 2 * 1024 * 1024 || total + file.size > MAX_BYTES) continue;
      total += file.size;
      sections.push(`# ${relative}\n\n${await file.text()}`);
    }
    return { content: sections.join('\n\n'), parser: 'git-worktree', metadata: { fileCount: sections.length, bytes: total } };
  }

  private async extractUrl(uri?: string | null): Promise<ExtractedKnowledgeSource> {
    if (!uri) throw new BadRequestException('Source URL is required');
    const url = new URL(uri);
    if (!['http:', 'https:'].includes(url.protocol)) throw new BadRequestException('Only HTTP and HTTPS URLs are supported');
    await this.assertPublicHostname(url.hostname);
    const response = await fetch(url, { redirect: 'error', signal: AbortSignal.timeout(15_000) });
    if (!response.ok) throw new BadRequestException(`Source URL returned HTTP ${response.status}`);
    const declaredLength = Number(response.headers.get('content-length') ?? 0);
    if (declaredLength > MAX_BYTES) throw new BadRequestException('Source exceeds the 25 MiB limit');
    const bytes = await response.arrayBuffer();
    if (bytes.byteLength > MAX_BYTES) throw new BadRequestException('Source exceeds the 25 MiB limit');
    const contentType = response.headers.get('content-type')?.split(';')[0] ?? 'text/html';
    const extension = contentType === 'application/pdf' ? '.pdf' : contentType.includes('html') ? '.html' : '.txt';
    return this.parseBuffer(extension, bytes, url.toString());
  }

  private async parseBytes(path: string, bytes: ArrayBuffer): Promise<ExtractedKnowledgeSource> {
    if (bytes.byteLength > MAX_BYTES) throw new BadRequestException('Source exceeds the 25 MiB limit');
    return this.parseBuffer(extname(path).toLowerCase(), bytes, path);
  }

  private async parseBuffer(extension: string, bytes: ArrayBuffer, label: string): Promise<ExtractedKnowledgeSource> {
    if (TEXT_EXTENSIONS.has(extension) || extension === '.html' || extension === '.htm') {
      const raw = new TextDecoder().decode(bytes);
      return { content: extension.startsWith('.htm') ? this.htmlToText(raw) : raw, parser: extension.startsWith('.htm') ? 'html' : 'text', metadata: {} };
    }
    if (['.csv', '.tsv', '.xls', '.xlsx', '.xlsm'].includes(extension)) {
      const Xlsx = await loadXlsx();
      const workbook = Xlsx.read(bytes, { type: 'array', cellFormula: true });
      const sections = workbook.SheetNames.map((name) => `# Sheet: ${name}\n\n${Xlsx.utils.sheet_to_csv(workbook.Sheets[name], { blankrows: false })}`);
      return { content: sections.join('\n\n'), parser: 'sheetjs', metadata: { sheets: workbook.SheetNames } };
    }
    if (extension === '.docx' || extension === '.pptx') {
      const JSZip = await loadJsZip();
      const zip = await JSZip.loadAsync(bytes);
      const pattern = extension === '.docx' ? /^word\/document\.xml$/ : /^ppt\/slides\/slide\d+\.xml$/;
      const names = Object.keys(zip.files)
        .filter((name) => pattern.test(name))
        .sort();
      const sections = await Promise.all(
        names.map(async (name, index) => {
          const entry = zip.file(name);
          if (!entry) throw new Error(`Archive entry disappeared while parsing: ${name}`);
          return `# ${extension === '.docx' ? 'Document' : `Slide ${index + 1}`}\n\n${this.xmlToText(await entry.async('string'))}`;
        }),
      );
      return { content: sections.join('\n\n'), parser: extension.slice(1), metadata: { sections: names.length } };
    }
    if (extension === '.pdf') {
      const pdfjs = await loadPdfJs();
      const document = await pdfjs.getDocument({ data: new Uint8Array(bytes), useWorkerFetch: false }).promise;
      const pages: string[] = [];
      for (let index = 1; index <= Math.min(document.numPages, 500); index++) {
        const page = await document.getPage(index);
        const text = await page.getTextContent();
        pages.push(`# Page ${index}\n\n${text.items.map((item) => ('str' in item ? item.str : '')).join(' ')}`);
      }
      return { content: pages.join('\n\n'), parser: 'pdfjs', metadata: { pages: document.numPages } };
    }
    if (['.png', '.jpg', '.jpeg', '.gif', '.webp', '.tif', '.tiff'].includes(extension)) {
      const proc = Bun.spawn(['tesseract', 'stdin', 'stdout'], { stdin: new Uint8Array(bytes), stdout: 'pipe', stderr: 'pipe' });
      const content = await new Response(proc.stdout).text();
      if ((await proc.exited) !== 0) throw new BadRequestException('Local OCR is unavailable or failed');
      return { content, parser: 'tesseract', metadata: {} };
    }
    throw new BadRequestException(`Unsupported source format for ${label}`);
  }

  private htmlToText(html: string): string {
    return this.xmlToText(html.replace(/<(script|style|nav|noscript)[^>]*>[\s\S]*?<\/\1>/gi, ' '));
  }

  private xmlToText(xml: string): string {
    return xml
      .replace(/<[^>]+>/g, ' ')
      .replace(/&amp;/g, '&')
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/\s+/g, ' ')
      .trim();
  }

  private async assertPublicHostname(hostname: string): Promise<void> {
    if (hostname === 'localhost' || hostname.endsWith('.local')) throw new BadRequestException('Private URL hosts are not allowed');
    const addresses = await lookup(hostname, { all: true });
    if (addresses.some(({ address }) => this.isPrivateAddress(address))) throw new BadRequestException('Private URL addresses are not allowed');
  }

  private isPrivateAddress(address: string): boolean {
    return /^(127\.|10\.|192\.168\.|169\.254\.|0\.|::1$|fc|fd|fe80)/i.test(address) || /^172\.(1[6-9]|2\d|3[01])\./.test(address);
  }
}
