import { useEffect, useState } from 'react';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import type { PublicCollabState } from '@/client/lilka/electron/work-browser-collab';
import { t as uiText } from '@/client/lilka/i18n';
import styles from './WorkBrowserCollabBanner.module.css';

function formatElapsed(startedAt: string, nowMs: number): string {
  const start = Date.parse(startedAt);
  if (!Number.isFinite(start)) return '0:00';
  const totalSeconds = Math.max(0, Math.floor((nowMs - start) / 1000));
  const mins = Math.floor(totalSeconds / 60);
  const secs = totalSeconds % 60;
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}

export function WorkBrowserCollabBanner({
  collab,
  busy = false,
  onPrimaryAction,
  onCancel,
}: {
  collab: PublicCollabState;
  busy?: boolean;
  onPrimaryAction: () => void;
  onCancel: () => void;
}) {
  const [nowMs, setNowMs] = useState(() => Date.now());
  const isDemonstrate = collab.mode === 'demonstrate';

  useEffect(() => {
    const timer = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);

  return (
    <div
      role="status"
      aria-live="polite"
      data-browser-collab-banner={collab.mode}
      className={isDemonstrate ? `${styles.banner} ${styles.bannerDemonstrate}` : styles.banner}
    >
      <div className={styles.lead}>
        <Icon
          name={isDemonstrate ? 'Activity' : 'TriangleAlert'}
          size="sm"
          className={isDemonstrate ? `${styles.icon} ${styles.iconDemonstrate}` : styles.icon}
        />
        <div className={styles.body}>
          <div className={styles.titleRow}>
            <span className={styles.title}>{isDemonstrate ? uiText('browser.collab.demonstrate.title') : uiText('browser.collab.handoff.title')}</span>
            <span className={styles.badge}>{formatElapsed(collab.startedAt, nowMs)}</span>
            {isDemonstrate ? (
              <span className={styles.badge}>{uiText('browser.collab.demonstrate.stepCount', { value0: String(collab.stepCount) })}</span>
            ) : null}
          </div>
          <span className={styles.message}>{collab.message}</span>
          {isDemonstrate ? <span className={styles.privacyNote}>{uiText('browser.collab.demonstrate.privacyNote')}</span> : null}
        </div>
      </div>

      <div className={styles.actions}>
        <button type="button" className={styles.primaryBtn} disabled={busy} onClick={onPrimaryAction} data-browser-collab-action="primary">
          <Icon name={isDemonstrate ? 'Check' : 'Play'} size="sm" />
          <span>{isDemonstrate ? uiText('browser.collab.demonstrate.finish') : uiText('browser.collab.handoff.continue')}</span>
        </button>
        <button type="button" className={styles.secondaryBtn} disabled={busy} onClick={onCancel} data-browser-collab-action="cancel">
          <Icon name="X" size="sm" />
          <span>{uiText('browser.collab.cancel')}</span>
        </button>
      </div>
    </div>
  );
}
