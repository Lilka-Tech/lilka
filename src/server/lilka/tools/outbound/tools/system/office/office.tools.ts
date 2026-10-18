import { readFile, writeFile } from 'node:fs/promises';
import { extname } from 'node:path';
import { Injectable } from '@nestjs/common';
import type { ToolDefinition } from '@server/lilka/tools/domain/types/tool.types';
import { FileValidationService } from '@/server/shared/modules/filesystem/file-validation.service';
import { OfficeConversionService, type SpreadsheetCell, type SpreadsheetData } from '../../../../domain/services/office-conversion.service';

const OFFICE_GROUP = 'office';
const MAX_PREVIEW_ROWS = 1000;

function documentFormatFor(path: string): 'docx' | 'pptx' | null {
  const ext = extname(path).toLowerCase();
  if (ext === '.docx') return 'docx';
  if (ext === '.pptx') return 'pptx';
  return null;
}

@Injectable()
export class OfficeToolsProvider {
  constructor(
    private readonly fileValidator: FileValidationService,
    private readonly office: OfficeConversionService,
  ) {}

  build(): Record<string, ToolDefinition> {
    const fileValidator = this.fileValidator;
    const office = this.office;

    return {
      spreadsheet_read: {
        name: 'spreadsheet_read',
        description:
          'Read a spreadsheet (.xlsx/.xls/.csv) and return its sheets as JSON (array of rows per sheet). Use before editing cells so you know the current values and layout.',
        group: OFFICE_GROUP,
        parametersSchema: {
          type: 'object',
          properties: {
            path: { type: 'string', description: 'Absolute or workspace-relative path to the spreadsheet file.' },
            sheet: { type: 'string', description: 'Optional sheet name to read; defaults to all sheets.' },
          },
          required: ['path'],
        },
        async execute({ path, sheet }) {
          const validatedPath = await fileValidator.validatePath(String(path));
          const buffer = await readFile(validatedPath);
          const data = await office.readSpreadsheet(buffer);
          const selected = sheet ? data.sheets.filter((s) => s.name === sheet) : data.sheets;
          if (sheet && selected.length === 0) {
            return { error: `Sheet "${sheet}" not found. Available: ${data.sheets.map((s) => s.name).join(', ')}` };
          }
          return JSON.stringify({
            sheets: selected.map((s) => ({ name: s.name, rows: s.rows.slice(0, MAX_PREVIEW_ROWS), totalRows: s.rows.length })),
          });
        },
      },

      spreadsheet_write: {
        name: 'spreadsheet_write',
        description:
          'Create or fully overwrite a spreadsheet (.xlsx/.csv) from provided sheet data (array of sheets, each with a name and rows of cell values). Replaces the entire file. For targeted cell edits prefer spreadsheet_set_cells.',
        group: OFFICE_GROUP,
        parametersSchema: {
          type: 'object',
          properties: {
            path: { type: 'string', description: 'Destination spreadsheet path.' },
            sheets: {
              type: 'array',
              description: 'Sheets to write.',
              items: {
                type: 'object',
                properties: {
                  name: { type: 'string' },
                  rows: { type: 'array', items: { type: 'array', items: {} } },
                },
                required: ['name', 'rows'],
              },
            },
          },
          required: ['path', 'sheets'],
        },
        async execute({ path, sheets }) {
          const validatedPath = await fileValidator.validateWritablePath(String(path));
          const data = toSpreadsheetData(sheets);
          const bookType = extname(validatedPath).toLowerCase() === '.csv' ? 'csv' : 'xlsx';
          const buffer = await office.writeSpreadsheet(data, bookType);
          await writeFile(validatedPath, buffer);
          return `Wrote spreadsheet ${path} (${data.sheets.length} sheet(s)).`;
        },
      },

      spreadsheet_set_cells: {
        name: 'spreadsheet_set_cells',
        description:
          'Update specific cells while preserving the parsed workbook, formulas, and merges. The file is serialized with SheetJS; complex Excel features may not round-trip. Formulas are not evaluated. Provide 0-based row/col indices and new values for a target sheet.',
        group: OFFICE_GROUP,
        parametersSchema: {
          type: 'object',
          properties: {
            path: { type: 'string', description: 'Path to an existing spreadsheet.' },
            sheet: { type: 'string', description: 'Sheet name to modify. Defaults to the first sheet.' },
            cells: {
              type: 'array',
              description: 'Cells to set.',
              items: {
                type: 'object',
                properties: {
                  row: { type: 'number', description: '0-based row index.' },
                  col: { type: 'number', description: '0-based column index.' },
                  value: {},
                },
                required: ['row', 'col', 'value'],
              },
            },
          },
          required: ['path', 'cells'],
        },
        async execute({ path, sheet, cells }) {
          const validatedPath = await fileValidator.validateWritablePath(String(path));
          const buffer = await readFile(validatedPath);
          const edits = asCellEdits(cells);
          const bookType =
            extname(validatedPath).toLowerCase() === ".csv" ? "csv" : "xlsx";
          const updated = await office.setSpreadsheetCells(
            buffer,
            typeof sheet === "string" ? sheet : undefined,
            edits,
            bookType,
          );
          await writeFile(validatedPath, updated);
          return `Updated ${edits.length} cell(s) in ${path}. Formulas are preserved, not evaluated; cached results may be stale until recalculated in Excel. Complex workbook features may not round-trip through SheetJS.`;
        },
      },

      document_read: {
        name: 'document_read',
        description:
          'Read a Word (.docx) or PowerPoint (.pptx) document and return its content as markdown. Use before editing so you can produce a full, correct markdown replacement.',
        group: OFFICE_GROUP,
        parametersSchema: {
          type: 'object',
          properties: { path: { type: 'string', description: 'Path to the .docx or .pptx file.' } },
          required: ['path'],
        },
        async execute({ path }) {
          const format = documentFormatFor(String(path));
          if (!format) {
            return { error: 'document_read supports only .docx and .pptx files. Use file_read for plain text.' };
          }
          const validatedPath = await fileValidator.validatePath(String(path));
          const buffer = await readFile(validatedPath);
          return await office.documentToMarkdown(buffer, format);
        },
      },

      document_write: {
        name: 'document_write',
        description:
          'Create or overwrite a Word (.docx) or PowerPoint (.pptx) document from markdown content. The markdown is converted with pandoc. For PowerPoint, use level-1 headings and horizontal rules to delimit slides.',
        group: OFFICE_GROUP,
        parametersSchema: {
          type: 'object',
          properties: {
            path: { type: 'string', description: 'Destination .docx or .pptx path.' },
            markdown: { type: 'string', description: 'Full markdown content to render into the document.' },
          },
          required: ['path', 'markdown'],
        },
        async execute({ path, markdown }) {
          const format = documentFormatFor(String(path));
          if (!format) {
            return { error: 'document_write supports only .docx and .pptx files.' };
          }
          const validatedPath = await fileValidator.validateWritablePath(String(path));
          const buffer = await office.markdownToDocument(String(markdown), format);
          await writeFile(validatedPath, buffer);
          return `Wrote ${format} document ${path}.`;
        },
      },
    };
  }
}

function toSpreadsheetData(sheets: unknown): SpreadsheetData {
  if (!Array.isArray(sheets)) {
    return { sheets: [] };
  }
  return {
    sheets: sheets.map((sheet) => {
      const record = (sheet ?? {}) as { name?: unknown; rows?: unknown };
      const rows = Array.isArray(record.rows) ? record.rows.map((row) => (Array.isArray(row) ? (row as SpreadsheetCell[]) : [])) : [];
      return { name: typeof record.name === 'string' ? record.name : 'Sheet', rows };
    }),
  };
}

function asCellEdits(
  cells: unknown,
): Array<{ row: number; col: number; value: SpreadsheetCell }> {
  if (!Array.isArray(cells)) throw new Error("cells must be an array.");
  return cells.map((cell) => {
    if (!cell || typeof cell !== "object")
      throw new Error("Each cell must include row, col, and value.");
    const record = cell as { row?: unknown; col?: unknown; value?: unknown };
    if (
      typeof record.row !== "number" ||
      typeof record.col !== "number" ||
      !Object.hasOwn(record, "value")
    ) {
      throw new Error(
        "Each cell must include numeric row and col and an explicit value.",
      );
    }
    return {
      row: record.row,
      col: record.col,
      value: record.value as SpreadsheetCell,
    };
  });
}
