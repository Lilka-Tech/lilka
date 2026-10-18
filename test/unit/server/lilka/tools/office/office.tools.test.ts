import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import { mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { OfficeConversionService } from '@/server/lilka/tools/domain/services/office-conversion.service';
import { OfficeToolsProvider } from '@/server/lilka/tools/outbound/tools/system/office/office.tools';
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
const tools = new OfficeToolsProvider(new FileValidationService(noopLogger), office).build();

let baseDir: string;

beforeAll(() => {
  baseDir = realpathSync(mkdtempSync(join(tmpdir(), 'lilka-office-tools-')));
});

afterAll(() => {
  rmSync(baseDir, { recursive: true, force: true });
});

describe('OfficeToolsProvider — spreadsheet tools', () => {
  it('writes, reads, and edits cells of a spreadsheet', async () => {
    const path = join(baseDir, 'planilha.xlsx');

    const writeResult = await tools.spreadsheet_write.execute?.(
      {
        path,
        sheets: [
          {
            name: 'Plan1',
            rows: [
              ['A', 'B'],
              ['1', '2'],
            ],
          },
        ],
      },
      undefined,
    );
    expect(String(writeResult)).toContain('Wrote spreadsheet');

    const readResult = await tools.spreadsheet_read.execute?.({ path }, undefined);
    const parsed = JSON.parse(String(readResult)) as { sheets: Array<{ name: string; rows: string[][] }> };
    expect(parsed.sheets[0].name).toBe('Plan1');
    expect(parsed.sheets[0].rows).toEqual([
      ['A', 'B'],
      ['1', '2'],
    ]);

    await tools.spreadsheet_set_cells.execute?.({ path, sheet: 'Plan1', cells: [{ row: 1, col: 1, value: '99' }] }, undefined);
    const afterEdit = JSON.parse(String(await tools.spreadsheet_read.execute?.({ path }, undefined))) as {
      sheets: Array<{ rows: string[][] }>;
    };
    expect(afterEdit.sheets[0].rows[1][1]).toBe('99');
  });

  it('rejects reading a missing sheet', async () => {
    const path = join(baseDir, 'planilha2.xlsx');
    writeFileSync(path, await office.writeSpreadsheet({ sheets: [{ name: 'Only', rows: [['x']] }] }));
    const result = (await tools.spreadsheet_read.execute?.({ path, sheet: 'Missing' }, undefined)) as { error?: string };
    expect(result.error).toContain('not found');
  });
});

describe('OfficeToolsProvider — document tools', () => {
  it('writes a docx from markdown and reads it back as markdown', async () => {
    if (!(await office.isPandocAvailable())) return;
    const path = join(baseDir, 'documento.docx');

    const writeResult = await tools.document_write.execute?.({ path, markdown: '# Relatório\n\nCorpo do documento.\n' }, undefined);
    expect(String(writeResult)).toContain('Wrote docx');
    expect(readFileSync(path).length).toBeGreaterThan(0);

    const readResult = await tools.document_read.execute?.({ path }, undefined);
    expect(String(readResult)).toContain('Relatório');
  });

  it('rejects unsupported document extensions', async () => {
    const result = (await tools.document_read.execute?.({ path: join(baseDir, 'nota.txt') }, undefined)) as { error?: string };
    expect(result.error).toContain('.docx');
  });
});

describe("OfficeToolsProvider — non-destructive targeted edits", () => {
  it("preserves formulas, merged cells, number formats, and other sheets", async () => {
    const Xlsx = await import("xlsx");
    const book = Xlsx.utils.book_new();
    const data = Xlsx.utils.aoa_to_sheet([
      ["Name", "Quantity", "Price", "Total"],
      ["Synthetic", 3, 14, 42],
      ["Merged"],
    ]);
    data.D2 = { t: "n", f: "B2*C2", v: 42, z: "0.00" };
    data.B2.z = "0.000";
    data["!merges"] = [{ s: { r: 2, c: 0 }, e: { r: 2, c: 1 } }];
    Xlsx.utils.book_append_sheet(book, data, "Dados");
    Xlsx.utils.book_append_sheet(
      book,
      Xlsx.utils.aoa_to_sheet([["Untouched", true, 56]]),
      "Resumo",
    );
    const path = join(baseDir, "preserve.xlsx");
    writeFileSync(
      path,
      Xlsx.write(book, { type: "buffer", bookType: "xlsx", cellStyles: true }),
    );
    await tools.spreadsheet_set_cells.execute?.(
      { path, sheet: "Dados", cells: [{ row: 1, col: 1, value: 4 }] },
      undefined,
    );
    const updated = Xlsx.read(readFileSync(path), {
      type: "buffer",
      cellStyles: true,
    });
    expect(updated.SheetNames).toEqual(["Dados", "Resumo"]);
    expect(updated.Sheets.Dados.B2.v).toBe(4);
    expect(updated.Sheets.Dados.B2.z).toBe("0.000");
    expect(updated.Sheets.Dados.D2.f).toBe("B2*C2");
    expect(updated.Sheets.Dados.D2.z).toBe("0.00");
    expect(updated.Sheets.Dados["!merges"]).toEqual([
      { s: { r: 2, c: 0 }, e: { r: 2, c: 1 } },
    ]);
    expect(updated.Sheets.Resumo.B1.v).toBe(true);
    expect(updated.Sheets.Resumo.C1.v).toBe(56);
    // SheetJS does not evaluate formulas: preserve the formula and request recalculation.
    expect(String(updated.Workbook?.CalcPr?.fullCalcOnLoad)).toBe("1");
  });

  it("rejects invalid coordinates atomically without writing any prior valid edits", async () => {
    const path = join(baseDir, "invalid-edit.xlsx");
    writeFileSync(
      path,
      await office.writeSpreadsheet({
        sheets: [{ name: "Only", rows: [["original"]] }],
      }),
    );
    const before = readFileSync(path);
    for (const row of [-1, 1.5, 1048576]) {
      await expect(
        tools.spreadsheet_set_cells.execute?.(
          {
            path,
            cells: [
              { row: 0, col: 0, value: "changed" },
              { row, col: 0, value: "bad" },
            ],
          },
          undefined,
        ),
      ).rejects.toThrow();
      expect(readFileSync(path).equals(before)).toBe(true);
    }
  });
});
