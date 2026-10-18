import { describe, expect, it } from 'bun:test';
import {
  bookTypeForExtension,
  buildWorkbookBytes,
  columnLetter,
  formatCell,
  parseWorkbook,
  sanitizeSheetName,
} from '@/client/lilka/features/code/documents/spreadsheet';

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
}

describe('spreadsheet helpers', () => {
  it('round-trips sheet data through build/parse', () => {
    const sheets = [
      {
        name: 'Dados',
        rows: [
          ['Nome', 'Idade'],
          ['Ana', '30'],
        ],
      },
      { name: 'Resumo', rows: [['Total', '1']] },
    ];
    const bytes = buildWorkbookBytes(sheets, 'xlsx');
    const parsed = parseWorkbook(toArrayBuffer(bytes));
    expect(parsed.map((s) => s.name)).toEqual(['Dados', 'Resumo']);
    expect(parsed[0].rows).toEqual([
      ['Nome', 'Idade'],
      ['Ana', '30'],
    ]);
  });

  it('formats cell values as display strings', () => {
    expect(formatCell(null)).toBe('');
    expect(formatCell(true)).toBe('TRUE');
    expect(formatCell(false)).toBe('FALSE');
    expect(formatCell(42)).toBe('42');
    expect(formatCell('texto')).toBe('texto');
  });

  it('computes spreadsheet column letters', () => {
    expect(columnLetter(0)).toBe('A');
    expect(columnLetter(25)).toBe('Z');
    expect(columnLetter(26)).toBe('AA');
    expect(columnLetter(27)).toBe('AB');
    expect(columnLetter(51)).toBe('AZ');
    expect(columnLetter(52)).toBe('BA');
  });

  it('sanitizes invalid sheet names', () => {
    expect(sanitizeSheetName('Plan/1')).toBe('Plan 1');
    expect(sanitizeSheetName('')).toBe('Sheet');
    expect(sanitizeSheetName('a'.repeat(40)).length).toBeLessThanOrEqual(31);
  });

  it('maps file extensions to workbook types', () => {
    expect(bookTypeForExtension('.csv')).toBe('csv');
    expect(bookTypeForExtension('.tsv')).toBe('csv');
    expect(bookTypeForExtension('.xlsx')).toBe('xlsx');
    expect(bookTypeForExtension('.xls')).toBe('xlsx');
  });
});

describe('existing workbook edits', () => {
  it('preserves unchanged formulas and merges instead of flattening displayed values', async () => {
    const Xlsx = await import('xlsx');
    const workbook = Xlsx.utils.book_new();
    const sheet = Xlsx.utils.aoa_to_sheet([['Name', 'Count', 'Cost'], ['Synthetic', 3, 42], ['Merged']]);
    sheet.C2 = { t: 'n', f: 'B2*14', v: 42, z: '0.00' };
    sheet.B2.z = '0.000';
    sheet['!merges'] = [{ s: { r: 2, c: 0 }, e: { r: 2, c: 1 } }];
    Xlsx.utils.book_append_sheet(workbook, sheet, 'Dados');
    Xlsx.utils.book_append_sheet(workbook, Xlsx.utils.aoa_to_sheet([['Untouched', true]]), 'Resumo');
    const original = Xlsx.write(workbook, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer;
    const sheets = parseWorkbook(original);
    sheets[0].rows[1][1] = '4';
    const bytes = buildWorkbookBytes(sheets, 'xlsx', original);
    const saved = Xlsx.read(bytes, { type: 'array', cellNF: true });
    expect(saved.Sheets.Dados.C2.f).toBe('B2*14');
    expect(saved.Sheets.Dados.C2.z).toBe('0.00');
    expect(saved.Sheets.Dados.B2.v).toBe(4);
    expect(saved.Sheets.Dados.B2.z).toBe('0.000');
    expect(saved.Sheets.Dados['!merges']).toEqual(sheet['!merges']);
    expect(saved.Sheets.Resumo.B1.v).toBe(true);
  });
});
