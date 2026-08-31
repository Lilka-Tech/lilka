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
          'Update specific cells in an existing spreadsheet without rewriting the whole file. Provide 0-based row/col indices and the new values for a target sheet.',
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
          const data = await office.readSpreadsheet(buffer);
          if (data.sheets.length === 0) {
            return { error: 'The spreadsheet has no sheets to edit.' };
          }
          const target = sheet ? data.sheets.find((s) => s.name === sheet) : data.sheets[0];
          if (!target) {
            return { error: `Sheet "${sheet}" not found. Available: ${data.sheets.map((s) => s.name).join(', ')}` };
          }
          for (const cell of asCellEdits(cells)) {
            while (target.rows.length <= cell.row) target.rows.push([]);
            const row = target.rows[cell.row];
            while (row.length <= cell.col) row.push('');
            row[cell.col] = cell.value;
          }
          const bookType = extname(validatedPath).toLowerCase() === '.csv' ? 'csv' : 'xlsx';
          await writeFile(validatedPath, await office.writeSpreadsheet(data, bookType));
          return `Updated ${asCellEdits(cells).length} cell(s) in ${path}.`;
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

function asCellEdits(cells: unknown): Array<{ row: number; col: number; value: SpreadsheetCell }> {
  if (!Array.isArray(cells)) return [];
  return cells
    .map((cell) => {
      const record = (cell ?? {}) as { row?: unknown; col?: unknown; value?: unknown };
      return {
        row: Number(record.row),
        col: Number(record.col),
        value: (record.value ?? '') as SpreadsheetCell,
      };
    })
    .filter((cell) => Number.isInteger(cell.row) && cell.row >= 0 && Number.isInteger(cell.col) && cell.col >= 0);
}
