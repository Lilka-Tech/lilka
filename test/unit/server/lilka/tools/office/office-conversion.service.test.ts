import { describe, expect, it } from 'bun:test';
import { OfficeConversionService } from '@/server/lilka/tools/domain/services/office-conversion.service';

const service = new OfficeConversionService();

describe('OfficeConversionService — spreadsheets (SheetJS, in-process)', () => {
  it('round-trips sheet data through write/read', async () => {
    const data = {
      sheets: [
        {
          name: 'Dados',
          rows: [
            ['Nome', 'Idade'],
            ['Ana', '30'],
            ['Bruno', '25'],
          ],
        },
        { name: 'Resumo', rows: [['Total', '2']] },
      ],
    };
    const buffer = await service.writeSpreadsheet(data, 'xlsx');
    expect(Buffer.isBuffer(buffer)).toBe(true);

    const parsed = await service.readSpreadsheet(buffer);
    expect(parsed.sheets.map((s) => s.name)).toEqual(['Dados', 'Resumo']);
    expect(parsed.sheets[0].rows).toEqual([
      ['Nome', 'Idade'],
      ['Ana', '30'],
      ['Bruno', '25'],
    ]);
    expect(parsed.sheets[1].rows).toEqual([['Total', '2']]);
  });

  it('throws when writing a workbook with no sheets', async () => {
    await expect(service.writeSpreadsheet({ sheets: [] })).rejects.toThrow();
  });
});

describe('OfficeConversionService — documents (pandoc/LibreOffice)', () => {
  it('reports pandoc availability', async () => {
    // pandoc is expected to be installed in this environment.
    expect(await service.isPandocAvailable()).toBe(true);
  });

  it('round-trips markdown through docx', async () => {
    if (!(await service.isPandocAvailable())) return;
    const markdown = '# Título\n\nParágrafo de **teste** com uma lista:\n\n- item um\n- item dois\n';
    const docx = await service.markdownToDocument(markdown, 'docx');
    expect(docx.length).toBeGreaterThan(0);

    const back = await service.documentToMarkdown(docx, 'docx');
    expect(back).toContain('Título');
    expect(back).toContain('item um');
    expect(back).toContain('item dois');
  });

  it('round-trips markdown through pptx without requiring LibreOffice', async () => {
    if (!(await service.isPandocAvailable())) return;
    const pptx = await service.markdownToDocument('# Slide 1\n\nConteúdo\n', 'pptx');
    expect(pptx.length).toBeGreaterThan(0);

    const md = await service.documentToMarkdown(pptx, 'pptx');
    expect(md).toContain('Slide 1');
    expect(md).toContain('Conteúdo');
  });

  it('rejects an invalid pptx archive with a clear error', async () => {
    await expect(service.documentToMarkdown(Buffer.from('not a pptx'), 'pptx')).rejects.toThrow(/valid .pptx archive/i);
  });
});
