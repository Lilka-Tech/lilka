import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { OfficeConversionService } from '@/server/lilka/tools/domain/services/office-conversion.service';
import { OfficeRouter } from '@/server/lilka/tools/inbound/routers/office.router';
import { FileValidationService } from '@/server/shared/modules/filesystem/file-validation.service';

const noopLogger = {
  debug() {},
  info() {},
  warn() {},
  error() {},
  trace() {},
  fatal() {},
} as unknown as ConstructorParameters<typeof FileValidationService>[0];

const office = new OfficeConversionService();
const router = new OfficeRouter(noopLogger as never, new FileValidationService(noopLogger), office);

let baseDir: string;

beforeAll(() => {
  baseDir = realpathSync(mkdtempSync(join(tmpdir(), 'lilka-office-router-')));
});

afterAll(() => {
  rmSync(baseDir, { recursive: true, force: true });
});

describe('OfficeRouter', () => {
  it('converts a docx file to markdown', async () => {
    if (!(await office.isPandocAvailable())) return;
    const path = join(baseDir, 'doc.docx');
    writeFileSync(path, await office.markdownToDocument('# Cabeçalho\n\nTexto do corpo.\n', 'docx'));

    const result = await router.documentToMarkdown({ path });
    expect(result.markdown).toContain('Cabeçalho');
    expect(result.markdown).toContain('Texto do corpo');
  });

  it('renders markdown into a base64 docx buffer', async () => {
    if (!(await office.isPandocAvailable())) return;
    const result = await router.markdownToDocument({ markdown: '# Novo\n\nConteúdo\n', format: 'docx' });
    expect(result.base64.length).toBeGreaterThan(0);
    const buffer = Buffer.from(result.base64, 'base64');
    // .docx is a zip archive, which starts with the "PK" magic bytes.
    expect(buffer.subarray(0, 2).toString('latin1')).toBe('PK');
  });

  it('rejects paths outside the workspace boundary', async () => {
    const boundary = join(baseDir, 'bounded');
    mkdirSync(boundary, { recursive: true });
    const outside = join(baseDir, 'outside.docx');
    writeFileSync(outside, 'x');
    await expect(router.documentToMarkdown({ path: outside, projectRoot: boundary })).rejects.toBeDefined();
  });
});
