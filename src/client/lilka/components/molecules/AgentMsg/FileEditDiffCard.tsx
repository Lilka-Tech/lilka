import { Fragment, useState } from 'react';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { t as uiText } from '@/client/lilka/i18n';
import styles from './FileEditDiffCard.module.css';
import type { DiffRenderLine, FileEditDiffPresentation } from './file-edit-diff.helpers';

function renderLineContent(line: DiffRenderLine) {
  if (!line.segments || line.segments.length === 0) {
    return line.text.length > 0 ? line.text : ' ';
  }
  const emphClass = line.kind === 'add' ? styles.emphAdd : styles.emphRemove;
  return line.segments.map((segment, index) =>
    segment.emphasis ? (
      // biome-ignore lint/suspicious/noArrayIndexKey: diff segments are immutable per render
      <mark key={index} className={emphClass}>
        {segment.text}
      </mark>
    ) : (
      // biome-ignore lint/suspicious/noArrayIndexKey: diff segments are immutable per render
      <Fragment key={index}>{segment.text}</Fragment>
    ),
  );
}

export function FileEditDiffCard({
  presentation,
  defaultOpen = true,
  hasError = false,
}: {
  presentation: FileEditDiffPresentation;
  defaultOpen?: boolean;
  hasError?: boolean;
}) {
  const [open, setOpen] = useState(defaultOpen);

  return (
    <div className={styles.card} data-file-edit-diff-card="true" data-error={hasError ? 'true' : 'false'}>
      <button
        type="button"
        className={styles.header}
        data-collapsed={!open}
        aria-expanded={open}
        aria-label={uiText('chat.fileEdit.toggle', { path: presentation.filePath })}
        onClick={() => setOpen((value) => !value)}
      >
        <span className={styles.langBadge} data-tone={presentation.languageTone} aria-hidden="true">
          {presentation.languageBadge}
        </span>
        <span className={styles.filePrefix}>{uiText('chat.fileEdit.fileLabel')}</span>
        <span className={styles.filePath} title={presentation.filePath}>
          {presentation.filePath}
        </span>
        <span className={styles.stats} aria-hidden="true">
          {presentation.additions > 0 ? <span className={styles.statAdd}>+{presentation.additions}</span> : null}
          {presentation.deletions > 0 ? <span className={styles.statDel}>-{presentation.deletions}</span> : null}
        </span>
        <Icon name="Chev" size="sm" className={styles.chevron} data-open={open} />
      </button>

      {open ? (
        <section className={styles.body} aria-label={presentation.filePath}>
          {presentation.hunks.map((hunk, hunkIndex) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: diff hunks are immutable snapshots
            <Fragment key={hunkIndex}>
              {hunkIndex > 0 ? <hr className={styles.hunkDivider} /> : null}
              {hunk.lines.map((line, lineIndex) => (
                // biome-ignore lint/suspicious/noArrayIndexKey: diff lines are immutable snapshots
                <code key={lineIndex} className={styles.line} data-kind={line.kind}>
                  {renderLineContent(line)}
                </code>
              ))}
            </Fragment>
          ))}
          {presentation.truncated ? <div className={styles.truncatedNotice}>{uiText('chat.fileEdit.truncated')}</div> : null}
        </section>
      ) : null}
    </div>
  );
}
