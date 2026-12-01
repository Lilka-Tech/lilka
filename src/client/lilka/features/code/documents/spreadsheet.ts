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

export function buildWorkbookBytes(sheets: EditableSheet[], bookType: Xlsx.BookType, original?: ArrayBuffer): Uint8Array {
  const wb = original ? Xlsx.read(original, { type: 'array', cellStyles: true, cellNF: true }) : Xlsx.utils.book_new();
  const baseline = original ? parseWorkbook(original) : [];
  for (const sheet of sheets) {
    const existing = wb.Sheets[sheet.name];
    if (!existing) {
      Xlsx.utils.book_append_sheet(wb, Xlsx.utils.aoa_to_sheet(sheet.rows.length > 0 ? sheet.rows : [[]]), sanitizeSheetName(sheet.name));
      continue;
    }
    const before = baseline.find((item) => item.name === sheet.name)?.rows ?? [];
    let range = existing['!ref'] ? Xlsx.utils.decode_range(existing['!ref']) : null;
    sheet.rows.forEach((row, r) => {
      row.forEach((value, c) => {
        if (formatCell(before[r]?.[c] ?? '') === formatCell(value)) return;
        const address = Xlsx.utils.encode_cell({ r, c });
        const prior = existing[address];
        const next = { ...prior };
        delete next.f;
        delete next.F;
        delete next.w;
        delete next.h;
        delete next.r;
        // Text inputs should retain a numeric cell's type when the new text is numeric.
        const numeric = typeof value === 'string' && value.trim() !== '' && prior?.t === 'n' && Number.isFinite(Number(value));
        const typed = numeric ? Number(value) : value;
        next.t = typed === null ? 'z' : typeof typed === 'number' ? 'n' : typeof typed === 'boolean' ? 'b' : 's';
        next.v = typed ?? undefined;
        existing[address] = next;
        range = range
          ? { s: { r: Math.min(range.s.r, r), c: Math.min(range.s.c, c) }, e: { r: Math.max(range.e.r, r), c: Math.max(range.e.c, c) } }
          : { s: { r, c }, e: { r, c } };
      });
    });
    if (range) existing['!ref'] = Xlsx.utils.encode_range(range);
  }
  // SheetJS preserves the parsed structure, but cannot guarantee fidelity of every Excel feature.
  const output = Xlsx.write(wb, { type: 'array', bookType, cellStyles: true }) as ArrayBuffer | Uint8Array | number[];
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
