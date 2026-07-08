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
