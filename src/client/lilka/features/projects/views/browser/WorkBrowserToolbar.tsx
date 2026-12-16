import { type CSSProperties, type KeyboardEvent, useCallback, useEffect, useId, useMemo, useState } from 'react';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { inputStyle as sharedInputStyle } from '@/client/lilka/components/molecules/inputStyle';
import { t as uiText } from '@/client/lilka/i18n';
import styles from './WorkBrowserToolbar.module.css';
import {
  collectWorkBrowserBookmarkEntries,
  readWorkBrowserFavorites,
  subscribeWorkBrowserFavorites,
  type WorkBrowserFavoritesSnapshot,
} from './workBrowserFavoritesStorage';
import type { WorkBrowserHistoryEntry } from './workBrowserProfile.types';

const urlInputStyle: CSSProperties = {
  ...sharedInputStyle,
  height: 26,
  minHeight: 26,
  padding: '0 8px 0 23px',
  fontSize: 11,
  fontFamily: 'var(--lk-ff-mono)',
  borderRadius: 5,
  lineHeight: '26px',
  border: 'none',
  background: 'transparent',
};

export function WorkBrowserToolbar({
  projectId,
  urlValue,
  tabUrls,
  historyRevision = 0,
  onUrlValueChange,
  onNavigate,
  onGoBack,
  onGoForward,
  onReload,
}: {
  projectId: string;
  urlValue: string;
  tabUrls: string[];
  historyRevision?: number;
  onUrlValueChange: (value: string) => void;
  onNavigate: (url: string) => 'invalid' | 'ok' | 'empty';
  onGoBack?: () => void;
  onGoForward?: () => void;
  onReload?: () => void;
}) {
  const listId = useId();
  const [urlInvalid, setUrlInvalid] = useState(false);
  const [favoritesSnapshot, setFavoritesSnapshot] = useState<WorkBrowserFavoritesSnapshot>(() => readWorkBrowserFavorites(projectId));
  const [historyEntries, setHistoryEntries] = useState<WorkBrowserHistoryEntry[]>([]);

  useEffect(() => {
    void historyRevision;
    setFavoritesSnapshot(readWorkBrowserFavorites(projectId));
    return subscribeWorkBrowserFavorites(projectId, setFavoritesSnapshot);
  }, [historyRevision, projectId]);

  useEffect(() => {
    void historyRevision;
    let cancelled = false;
    void window.electronAPI?.workBrowserProfile
      ?.listHistory(projectId, { limit: 150 })
      .then((entries) => {
        if (!cancelled) setHistoryEntries(entries);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [historyRevision, projectId]);

  const autocompleteOptions = useMemo(() => {
    const seen = new Set<string>();
    const options: Array<{ value: string; label: string }> = [];
    const push = (value: string, label: string) => {
      const key = value.trim();
      if (!key || seen.has(key)) return;
      seen.add(key);
      options.push({ value: key, label });
    };
    for (const entry of collectWorkBrowserBookmarkEntries(favoritesSnapshot.roots)) {
      push(entry.url, entry.title);
    }
    if (favoritesSnapshot.homeUrl) push(favoritesSnapshot.homeUrl, uiText('projects.work.browser.home.label.a8c313'));
    if (favoritesSnapshot.lastUrl) push(favoritesSnapshot.lastUrl, uiText('projects.work.browser.last.visited.a8c314'));
    for (const url of tabUrls) push(url, url);
    for (const entry of historyEntries) push(entry.url, entry.title);
    return options;
  }, [favoritesSnapshot.homeUrl, favoritesSnapshot.lastUrl, favoritesSnapshot.roots, historyEntries, tabUrls]);

  const submitUrl = useCallback(() => {
    const status = onNavigate(urlValue);
    setUrlInvalid(status === 'invalid');
  }, [onNavigate, urlValue]);

  const handleKeyDown = useCallback(
    (event: KeyboardEvent<HTMLInputElement>) => {
      if (event.key === 'Enter') {
        event.preventDefault();
        submitUrl();
      }
    },
    [submitUrl],
  );

  return (
    <div className={urlInvalid ? `${styles.toolbar} ${styles.toolbarInvalid}` : styles.toolbar}>
      {onGoBack ? (
        <button
          type="button"
          aria-label={uiText('browser.nav.back')}
          title={uiText('browser.nav.back')}
          className={styles.compactIconButton}
          onClick={onGoBack}
        >
          <Icon name="ChevL" size="sm" />
        </button>
      ) : null}
      {onGoForward ? (
        <button
          type="button"
          aria-label={uiText('browser.nav.forward')}
          title={uiText('browser.nav.forward')}
          className={styles.compactIconButton}
          onClick={onGoForward}
        >
          <Icon name="ChevR" size="sm" />
        </button>
      ) : null}
      {onReload ? (
        <button
          type="button"
          aria-label={uiText('browser.nav.reload')}
          title={uiText('browser.nav.reload')}
          className={styles.compactIconButton}
          onClick={onReload}
        >
          <Icon name="Refresh" size="sm" />
        </button>
      ) : null}
      <div className={styles.fieldWrap}>
        <Icon name="Web" size="sm" className={styles.urlIcon} />
        <datalist id={listId}>
          {autocompleteOptions.map((option) => (
            <option key={option.value} value={option.value} label={option.label} />
          ))}
        </datalist>
        <input
          value={urlValue}
          list={listId}
          onChange={(event) => {
            if (urlInvalid) setUrlInvalid(false);
            onUrlValueChange(event.target.value);
          }}
          onKeyDown={handleKeyDown}
          placeholder={uiText('projects.work.browser.url.placeholder.a8c30b')}
          aria-label={uiText('projects.work.browser.url.placeholder.a8c30b')}
          aria-invalid={urlInvalid || undefined}
          aria-describedby={urlInvalid ? `${listId}-url-error` : undefined}
          style={urlInputStyle}
          className={urlInvalid ? styles.urlInputInvalid : undefined}
          spellCheck={false}
        />
        {urlInvalid ? (
          <p id={`${listId}-url-error`} role="alert" className={styles.urlError}>
            {uiText('projects.work.browser.invalid.url.a8c318')}
          </p>
        ) : null}
      </div>
    </div>
  );
}
