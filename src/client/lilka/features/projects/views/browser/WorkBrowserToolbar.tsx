import { type CSSProperties, type KeyboardEvent, useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { inputStyle as sharedInputStyle } from '@/client/lilka/components/molecules/inputStyle';
import { t as uiText } from '@/client/lilka/i18n';
import { WorkBrowserFavoritesDropdown } from './WorkBrowserFavoritesDropdown';
import { collectWorkBrowserBookmarkEntries, readWorkBrowserFavorites, type WorkBrowserFavoritesSnapshot } from './workBrowserFavoritesStorage';

const compactIconButtonStyle: CSSProperties = {
  width: 26,
  height: 26,
  minWidth: 26,
  minHeight: 26,
  borderRadius: 5,
  border: 0,
  background: 'transparent',
  color: 'var(--lk-fg-3)',
  display: 'inline-flex',
  alignItems: 'center',
  justifyContent: 'center',
  cursor: 'pointer',
  flexShrink: 0,
  padding: 0,
};

const fieldWrapStyle: CSSProperties = {
  position: 'relative',
  flex: 1,
  minWidth: 0,
};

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
  pageTitle,
  favoritesOpen,
  tabUrls,
  currentPageUrl,
  favoritesPlacement = 'up',
  onFavoritesOpenChange,
  onUrlValueChange,
  onNavigate,
}: {
  projectId: string;
  urlValue: string;
  pageTitle: string;
  favoritesOpen: boolean;
  tabUrls: string[];
  currentPageUrl: string | null;
  favoritesPlacement?: 'up' | 'down';
  onFavoritesOpenChange: (open: boolean) => void;
  onUrlValueChange: (value: string) => void;
  onNavigate: (url: string) => 'invalid' | 'ok' | 'empty';
}) {
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const listId = useId();
  const [urlInvalid, setUrlInvalid] = useState(false);
  const [favoritesSnapshot, setFavoritesSnapshot] = useState<WorkBrowserFavoritesSnapshot>(() => readWorkBrowserFavorites(projectId));

  useEffect(() => {
    setFavoritesSnapshot(readWorkBrowserFavorites(projectId));
  }, [projectId]);

  useEffect(() => {
    if (!favoritesOpen) return;
    const onPointerDown = (event: MouseEvent) => {
      if (!wrapRef.current?.contains(event.target as Node)) onFavoritesOpenChange(false);
    };
    document.addEventListener('mousedown', onPointerDown);
    return () => document.removeEventListener('mousedown', onPointerDown);
  }, [favoritesOpen, onFavoritesOpenChange]);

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
    return options;
  }, [favoritesSnapshot.homeUrl, favoritesSnapshot.lastUrl, favoritesSnapshot.roots, tabUrls]);

  const submitUrl = useCallback(() => {
    const status = onNavigate(urlValue);
    setUrlInvalid(status === 'invalid');
  }, [onNavigate, urlValue]);

  const handleKeyDown = useCallback(
    (event: KeyboardEvent<HTMLInputElement>) => {
      if (event.key === 'Enter') {
        event.preventDefault();
        submitUrl();
        return;
      }
      if (event.key === 'Escape' && favoritesOpen) {
        event.preventDefault();
        onFavoritesOpenChange(false);
      }
    },
    [favoritesOpen, onFavoritesOpenChange, submitUrl],
  );

  const handleSnapshotChange = useCallback((snapshot: WorkBrowserFavoritesSnapshot) => {
    setFavoritesSnapshot(snapshot);
  }, []);

  return (
    <div
      ref={wrapRef}
      style={{
        display: 'flex',
        alignItems: 'center',
        gap: 6,
        minWidth: 0,
        width: '100%',
        flex: 1,
        height: 30,
        padding: 2,
        border: urlInvalid ? '1px solid var(--lk-danger, #e5484d)' : '1px solid var(--lk-border)',
        borderRadius: 7,
        background: 'var(--lk-bg)',
        boxShadow: 'inset 0 1px 0 color-mix(in srgb, var(--lk-fg) 4%, transparent)',
      }}
    >
      <button
        type="button"
        aria-pressed={favoritesOpen}
        aria-label={uiText('projects.work.browser.favorites.a8c306')}
        title={uiText('projects.work.browser.favorites.a8c306')}
        onClick={() => onFavoritesOpenChange(!favoritesOpen)}
        style={{
          ...compactIconButtonStyle,
          height: '100%',
          alignSelf: 'center',
          color: favoritesOpen ? 'var(--lk-accent)' : 'var(--lk-fg-3)',
          background: favoritesOpen ? 'var(--lk-accent-soft)' : 'transparent',
        }}
      >
        <Icon name="Folder" size="sm" />
      </button>
      <button
        type="button"
        aria-label={uiText('projects.work.browser.home.label.a8c313')}
        title={uiText('projects.work.browser.home.label.a8c313')}
        style={compactIconButtonStyle}
        disabled={!favoritesSnapshot.homeUrl}
        onClick={() => {
          if (favoritesSnapshot.homeUrl) onNavigate(favoritesSnapshot.homeUrl);
        }}
      >
        <Icon name="Home" size="sm" />
      </button>
      <div style={fieldWrapStyle}>
        <Icon
          name="Web"
          size="sm"
          style={{
            position: 'absolute',
            left: 7,
            top: '50%',
            transform: 'translateY(-50%)',
            color: 'var(--lk-fg-4)',
            pointerEvents: 'none',
          }}
        />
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
          style={{
            ...urlInputStyle,
            color: urlInvalid ? 'var(--lk-danger, #e5484d)' : undefined,
          }}
          spellCheck={false}
        />
        {urlInvalid ? (
          <p
            id={`${listId}-url-error`}
            role="alert"
            style={{
              position: 'absolute',
              left: 0,
              right: 0,
              top: '100%',
              margin: '2px 0 0',
              padding: 0,
              fontSize: 10,
              lineHeight: 1.3,
              color: 'var(--lk-danger, #e5484d)',
              pointerEvents: 'none',
            }}
          >
            {uiText('projects.work.browser.invalid.url.a8c318')}
          </p>
        ) : null}
        <WorkBrowserFavoritesDropdown
          projectId={projectId}
          open={favoritesOpen}
          currentUrl={currentPageUrl}
          currentTitle={pageTitle}
          placement={favoritesPlacement}
          onClose={() => onFavoritesOpenChange(false)}
          onNavigate={onNavigate}
          onSnapshotChange={handleSnapshotChange}
        />
      </div>
    </div>
  );
}
