import { type CSSProperties, useCallback, useEffect, useMemo, useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { LinkButton } from '@/client/lilka/components/atoms/LinkButton';
import { Inline } from '@/client/lilka/components/ui/layout';
import { Text } from '@/client/lilka/components/ui/text';
import { UI_LOCALE, t as uiText } from '@/client/lilka/i18n';
import { bookTypeForExtension, buildWorkbookBytes, columnLetter, type EditableSheet, formatCell, parseWorkbook } from '../../spreadsheet';
import type { DocumentViewerProps } from '../../types';
import { buildWorkspaceAssetUrl } from '../../useWorkspaceAssetUrl';

const INITIAL_ROW_LIMIT = 500;
const ROW_LIMIT_STEP = 500;

const rootStyle: CSSProperties = { display: 'flex', flexDirection: 'column', height: '100%', minHeight: 0, background: 'var(--lk-bg)', color: 'var(--lk-fg)' };
const toolbarStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: 8,
  padding: '6px 10px',
  borderBottom: '1px solid var(--lk-border)',
  background: 'var(--lk-bg-2)',
  flexWrap: 'wrap',
};
const tabsBarStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'stretch',
  gap: 2,
  padding: '0 8px',
  borderBottom: '1px solid var(--lk-border)',
  background: 'var(--lk-bg-2)',
  overflowX: 'auto',
  minHeight: 32,
};
const tableWrapStyle: CSSProperties = { flex: 1, minHeight: 0, overflow: 'auto', background: 'var(--lk-bg)' };
const tableStyle: CSSProperties = { borderCollapse: 'collapse', fontFamily: 'var(--lk-ff-mono)', fontSize: 12, width: 'max-content', minWidth: '100%' };
const headCellStyle: CSSProperties = {
  position: 'sticky',
  top: 0,
  zIndex: 'var(--lk-z-sticky)',
  background: 'var(--lk-bg-3)',
  color: 'var(--lk-fg-3)',
  border: '1px solid var(--lk-border)',
  padding: '3px 8px',
  fontWeight: 600,
  textAlign: 'center',
  minWidth: 48,
};
const rowHeadStyle: CSSProperties = {
  background: 'var(--lk-bg-3)',
  color: 'var(--lk-fg-3)',
  border: '1px solid var(--lk-border)',
  padding: '3px 8px',
  textAlign: 'right',
  fontWeight: 600,
  position: 'sticky',
  left: 0,
  zIndex: 'var(--lk-z-sticky)',
};
const cellStyle: CSSProperties = { border: '1px solid var(--lk-border)', padding: 0, minWidth: 80, maxWidth: 360 };
const cellTextStyle: CSSProperties = { padding: '3px 8px', whiteSpace: 'pre', overflow: 'hidden', textOverflow: 'ellipsis', color: 'var(--lk-fg-2)' };
const inputStyle: CSSProperties = {
  width: '100%',
  minWidth: 80,
  border: 0,
  background: 'transparent',
  color: 'var(--lk-fg)',
  fontFamily: 'var(--lk-ff-mono)',
  fontSize: 12,
  padding: '3px 8px',
};
const messageStyle: CSSProperties = { margin: 'auto', maxWidth: 420, textAlign: 'center', padding: 24, fontSize: 13, color: 'var(--lk-fg-3)' };

export function SpreadsheetViewer({ ctx }: DocumentViewerProps) {
  const [sheets, setSheets] = useState<EditableSheet[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [activeSheet, setActiveSheet] = useState(0);
  const [rowLimit, setRowLimit] = useState(INITIAL_ROW_LIMIT);
  const [editing, setEditing] = useState(false);

  const bookType = bookTypeForExtension(ctx.descriptor.extension);
  const downloadUrl = buildWorkspaceAssetUrl(ctx.descriptor.path, ctx.projectRoot, { download: true });

  useEffect(() => {
    if (!(ctx.data instanceof ArrayBuffer)) {
      setLoading(ctx.data === null);
      setSheets(null);
      setError(ctx.data === null ? null : uiText('code.unexpected.spreadsheet.data.format.a596b6'));
      return;
    }
    try {
      setSheets(parseWorkbook(ctx.data));
      setError(null);
    } catch (err) {
      setSheets(null);
      setError(err instanceof Error ? err.message : uiText('code.could.not.read.the.spreadsheet.9482f9'));
    } finally {
      setLoading(false);
    }
  }, [ctx.data]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: reset view state when a new workbook is parsed
  useEffect(() => {
    setActiveSheet(0);
    setRowLimit(INITIAL_ROW_LIMIT);
  }, [sheets]);

  const activeRows = sheets?.[activeSheet]?.rows ?? [];
  const columnCount = useMemo(
    () =>
      Math.max(
        1,
        activeRows.reduce((max, row) => Math.max(max, row.length), 0),
      ),
    [activeRows],
  );
  const columns = useMemo(() => Array.from({ length: columnCount }, (_, i) => i), [columnCount]);
  const visibleRows = useMemo(() => activeRows.slice(0, rowLimit), [activeRows, rowLimit]);
  const remainingRows = Math.max(activeRows.length - rowLimit, 0);

  const updateCell = useCallback(
    (rowIndex: number, colIndex: number, value: string) => {
      setSheets((current) => {
        if (!current) return current;
        const next = current.map((sheet, index) => {
          if (index !== activeSheet) return sheet;
          const rows = sheet.rows.map((row) => [...row]);
          while (rows.length <= rowIndex) rows.push([]);
          const row = rows[rowIndex];
          while (row.length <= colIndex) row.push('');
          row[colIndex] = value;
          return { ...sheet, rows };
        });
        return next;
      });
      ctx.markDirty(true);
    },
    [activeSheet, ctx],
  );

  const addRow = useCallback(() => {
    setSheets(
      (current) =>
        current?.map((sheet, index) => (index === activeSheet ? { ...sheet, rows: [...sheet.rows, Array(columnCount).fill('')] } : sheet)) ?? current,
    );
    ctx.markDirty(true);
  }, [activeSheet, columnCount, ctx]);

  const addColumn = useCallback(() => {
    setSheets(
      (current) => current?.map((sheet, index) => (index === activeSheet ? { ...sheet, rows: sheet.rows.map((row) => [...row, '']) } : sheet)) ?? current,
    );
    ctx.markDirty(true);
  }, [activeSheet, ctx]);

  const handleSave = useCallback(async () => {
    if (!sheets) return;
    try {
      const bytes = buildWorkbookBytes(sheets, bookType, ctx.data instanceof ArrayBuffer ? ctx.data : undefined);
      await ctx.saveBinary(bytes);
    } catch {
      window.alert(uiText('code.could.not.save.the.spreadsheet.57ab09'));
    }
  }, [bookType, ctx, sheets]);

  useEffect(() => {
    if (!editing) return;
    const handler = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 's') {
        event.preventDefault();
        void handleSave();
      }
    };
    window.addEventListener('keydown', handler, true);
    return () => window.removeEventListener('keydown', handler, true);
  }, [editing, handleSave]);

  return (
    <div style={rootStyle}>
      <div style={toolbarStyle} role="toolbar" aria-label={uiText('code.spreadsheet.tools.02b911')}>
        <Text as="span" tone="accent" style={{ display: 'inline-flex' }}>
          <Icon name="Grid" size="sm" />
        </Text>
        <Text
          as="span" size={13} weight={600} style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', maxWidth: 260 }}
          title={ctx.descriptor.name}
        >
          {ctx.descriptor.name}
        </Text>
        <div style={{ display: 'inline-flex', border: '1px solid var(--lk-border)', borderRadius: 6, overflow: 'hidden' }}>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            style={{ borderRadius: 0, background: !editing ? 'var(--lk-accent-soft)' : 'transparent', color: !editing ? 'var(--lk-accent)' : 'var(--lk-fg-2)' }}
            onClick={() => setEditing(false)}
            aria-pressed={!editing}
          >
            <Icon name="Eye" size="sm" /> {uiText('components.read.a8af6d')}
          </Button>
          {ctx.editable && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              style={{ borderRadius: 0, background: editing ? 'var(--lk-accent-soft)' : 'transparent', color: editing ? 'var(--lk-accent)' : 'var(--lk-fg-2)' }}
              onClick={() => setEditing(true)}
              aria-pressed={editing}
            >
              <Icon name="Pencil" size="sm" /> {uiText('chat.edit.2b5f23')}
            </Button>
          )}
        </div>
        {editing && (
          <>
            <Button type="button" variant="ghost" size="sm" onClick={addRow}>
              <Icon name="Plus" size="sm" /> {uiText('components.row.85466c')}
            </Button>
            <Button type="button" variant="ghost" size="sm" onClick={addColumn}>
              <Icon name="Plus" size="sm" /> {uiText('components.column.2ab10c')}
            </Button>
            <Button type="button" size="sm" disabled={!ctx.isDirty} onClick={() => void handleSave()}>
              <Icon name="Check" size="sm" /> {uiText('chat.save.93bf2d')}
            </Button>
          </>
        )}
        <div style={{ flex: 1 }} />
        <Button
          type="button"
          variant="ghost"
          size="sm"
          onClick={() => ctx.ai.compose('Analise esta planilha e resuma os principais números e tendências.', { attachmentPath: ctx.descriptor.path })}
        >
          <Icon name="Sparkles" size="sm" /> {uiText('components.ask.ai.5d7b75')}
        </Button>
        <LinkButton variant="ghost" size="sm" href={downloadUrl} download={ctx.descriptor.name}>
          <Icon name="Download" size="sm" /> {uiText('components.download.aaf7c7')}
        </LinkButton>
      </div>

      {editing && (
        <Text role="note" as="div" size={12} tone="muted" style={{ padding: '8px 12px' }}>
          {uiText('code.spreadsheet.formulaLimitations')}
        </Text>
      )}

      {sheets && sheets.length > 0 && !error ? (
        <div style={tabsBarStyle} role="tablist" aria-label={uiText('components.spreadsheets.20bd38')}>
          {sheets.map((sheet, index) => {
            const active = index === activeSheet;
            return (
              <button
                key={sheet.name}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setActiveSheet(index)}
                title={sheet.name}
                style={{
                  border: 0,
                  borderTop: active ? '2px solid var(--lk-accent)' : '2px solid transparent',
                  background: active ? 'var(--lk-bg)' : 'transparent',
                  color: active ? 'var(--lk-fg)' : 'var(--lk-fg-3)',
                  padding: '0 14px',
                  cursor: 'pointer',
                  fontSize: 12,
                  fontWeight: active ? 600 : 400,
                  maxWidth: 220,
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  whiteSpace: 'nowrap',
                }}
              >
                {sheet.name || uiText('code.sheet.1e8665', { value0: index + 1 })}
              </button>
            );
          })}
        </div>
      ) : null}

      {loading ? (
        <div style={messageStyle}>{uiText('code.loading.spreadsheet.1cd2a5')}</div>
      ) : error ? (
        <div style={{ ...messageStyle, color: 'var(--lk-err)' }}>{error}</div>
      ) : !sheets || sheets.length === 0 ? (
        <div style={messageStyle}>{uiText('code.this.spreadsheet.is.empty.58bbb8')}</div>
      ) : (
        <div style={tableWrapStyle}>
          <table style={tableStyle}>
            <thead>
              <tr>
                <th style={{ ...headCellStyle, left: 0, zIndex: 'calc(var(--lk-z-sticky) + 1)', minWidth: 44 }} scope="col">
                  #
                </th>
                {columns.map((col) => (
                  <th key={`h-${col}`} style={headCellStyle} scope="col">
                    {columnLetter(col)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {visibleRows.map((row, rowIndex) => {
                const zebra = rowIndex % 2 === 1;
                return (
                  // biome-ignore lint/suspicious/noArrayIndexKey: spreadsheet rows are positional; the grid remounts per sheet
                  <tr key={`r-${rowIndex}`} style={{ background: zebra ? 'var(--lk-bg-2)' : 'transparent' }}>
                    <th scope="row" style={rowHeadStyle}>
                      {rowIndex + 1}
                    </th>
                    {columns.map((col) => (
                      <td key={`c-${col}`} style={cellStyle}>
                        {editing ? (
                          <input
                            style={inputStyle}
                            value={formatCell(row[col] ?? '')}
                            onChange={(event) => updateCell(rowIndex, col, event.target.value)}
                            aria-label={uiText('code.cell.7565cb', { value0: columnLetter(col), value1: rowIndex + 1 })}
                          />
                        ) : (
                          <div style={cellTextStyle}>{formatCell(row[col] ?? '')}</div>
                        )}
                      </td>
                    ))}
                  </tr>
                );
              })}
            </tbody>
          </table>

          {remainingRows > 0 ? (
            <Inline padding={12} justify="center" align="stretch">
              <Button type="button" variant="ghost" size="sm" onClick={() => setRowLimit((current) => current + ROW_LIMIT_STEP)}>
                <Icon name="Plus" size="sm" />
                <span>
                  {uiText('components.show.more.59ca00')}
                  {remainingRows.toLocaleString(UI_LOCALE)} {uiText('components.remaining.3a4301')}
                </span>
              </Button>
            </Inline>
          ) : null}
        </div>
      )}
    </div>
  );
}

export default SpreadsheetViewer;
