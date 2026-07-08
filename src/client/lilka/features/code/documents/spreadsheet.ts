import * as Xlsx from 'xlsx';

export type SpreadsheetCell = string | number | boolean | null;

export interface EditableSheet {
  name: string;
  rows: SpreadsheetCell[][];
}

export function parseWorkbook(data: ArrayBuffer): EditableSheet[] {
  const wb = Xlsx.read(data, { type: 'array' });
  return wb.SheetNames.map((name) => {
    const ws = wb.Sheets[name];
    const rows = ws ? (Xlsx.utils.sheet_to_json<SpreadsheetCell[]>(ws, { header: 1, defval: '', raw: false }) as SpreadsheetCell[][]) : [];
    return { name, rows };
  });
}

export function sanitizeSheetName(name: string): string {
  const cleaned = (name || 'Sheet')
    .replace(/[\\/?*[\]:]/g, ' ')
    .slice(0, 31)
    .trim();
  return cleaned || 'Sheet';
}

export function buildWorkbookBytes(sheets: EditableSheet[], bookType: Xlsx.BookType): Uint8Array {
  const wb = Xlsx.utils.book_new();
  for (const sheet of sheets) {
    const ws = Xlsx.utils.aoa_to_sheet(sheet.rows.length > 0 ? sheet.rows : [[]]);
    Xlsx.utils.book_append_sheet(wb, ws, sanitizeSheetName(sheet.name));
  }
  // SheetJS `type: 'array'` returns an ArrayBuffer (or byte array); normalize to Uint8Array.
  const output = Xlsx.write(wb, { type: 'array', bookType }) as ArrayBuffer | Uint8Array | number[];
  return output instanceof Uint8Array ? output : new Uint8Array(output as ArrayBufferLike);
}

export function formatCell(value: SpreadsheetCell): string {
  if (value === null || value === undefined) return '';
  if (typeof value === 'boolean') return value ? 'TRUE' : 'FALSE';
  return String(value);
}

export function columnLetter(index: number): string {
  let n = index;
  let label = '';
  do {
    label = String.fromCharCode(65 + (n % 26)) + label;
    n = Math.floor(n / 26) - 1;
  } while (n >= 0);
  return label;
}

/** Chooses the workbook output type from a file extension. */
export function bookTypeForExtension(extension: string): Xlsx.BookType {
  return extension === '.csv' || extension === '.tsv' ? 'csv' : 'xlsx';
}
