import { Icon } from '@/client/lilka/components/atoms/Icon';
import { useAutoUpdate } from '@/client/lilka/hooks/useAutoUpdate';
import { t as uiText } from '@/client/lilka/i18n';
import type { AutoUpdateState, AutoUpdateStatus } from '@/client/lilka/types/electron';
import styles from './HomeUpdateButton.module.css';

const HIDDEN_STATUSES = new Set<AutoUpdateStatus>(['unavailable', 'idle', 'checking']);

interface HomeUpdatePresentation {
  readonly icon: 'Download' | 'Refresh' | 'Check' | 'Flag';
  readonly title: string;
  readonly subtitle: string;
  readonly disabled: boolean;
  readonly showDot: boolean;
  readonly progressPercent?: number;
}

function formatReadyCopy(version: string | undefined, restarting: boolean): HomeUpdatePresentation {
  if (restarting) {
    return {
      icon: 'Refresh',
      title: uiText('home.update.installingTitle'),
      subtitle: uiText('home.update.installingSubtitle'),
      disabled: true,
      showDot: false,
    };
  }
  return {
    icon: 'Download',
    title: version ? uiText('home.update.readyTitle', { version }) : uiText('home.update.readyTitleGeneric'),
    subtitle: uiText('home.update.readySubtitle'),
    disabled: false,
    showDot: true,
  };
}

function formatDownloadingCopy(version: string | undefined, percent: number | undefined): HomeUpdatePresentation {
  const safePercent = Math.max(0, Math.min(100, percent ?? 0));
  return {
    icon: 'Download',
    title: version ? uiText('home.update.downloadingTitleVersion', { version }) : uiText('home.update.downloadingTitle'),
    subtitle: uiText('home.update.downloadingSubtitle', { percent: safePercent }),
    disabled: true,
    showDot: false,
    progressPercent: safePercent,
  };
}

export function describeHomeUpdate(state: AutoUpdateState, version: string | undefined, restarting: boolean): HomeUpdatePresentation | null {
  if (HIDDEN_STATUSES.has(state.status)) return null;
  if (state.status === 'ready') return formatReadyCopy(version, restarting);
  if (state.status === 'installing') return formatReadyCopy(version, true);
  if (state.status === 'downloading') return formatDownloadingCopy(version, state.percent);
  if (state.status === 'available') {
    return {
      icon: 'Download',
      title: version ? uiText('home.update.availableTitle', { version }) : uiText('home.update.availableTitleGeneric'),
      subtitle: uiText('home.update.availableSubtitle'),
      disabled: false,
      showDot: true,
    };
  }
  return {
    icon: 'Flag',
    title: uiText('home.update.errorTitle'),
    subtitle: state.message || uiText('home.update.errorSubtitle'),
    disabled: false,
    showDot: false,
  };
}

/**
 * Codex-style Home sidebar update pill button. Surfaces available, downloading,
 * ready-to-install, and retryable update states directly inside the Home hub
 * without overlapping chat content.
 */
export function HomeUpdateButton() {
  const { state, version, restarting, restart, download, check } = useAutoUpdate();
  const presentation = describeHomeUpdate(state, version, restarting);
  if (!presentation) return null;

  const handleClick = () => {
    if (state.status === 'ready') void restart();
    else if (state.status === 'available') void download();
    else if (state.status === 'error') void check();
  };

  return (
    <div className={styles.container} aria-live="polite">
      <button
        type="button"
        className={styles.button}
        data-testid="home-update-button"
        data-status={state.status}
        disabled={presentation.disabled}
        aria-busy={state.status === 'downloading' || state.status === 'installing' || restarting}
        title={`${presentation.title} — ${presentation.subtitle}`}
        onClick={handleClick}
      >
        <span className={styles.row}>
          <span className={styles.iconWrap} aria-hidden="true">
            <Icon name={presentation.icon} size="sm" />
            {presentation.showDot ? <span className={styles.dot} /> : null}
          </span>
          <span className={styles.copy}>
            <span className={styles.title}>{presentation.title}</span>
            <span className={styles.subtitle}>{presentation.subtitle}</span>
          </span>
        </span>
        {presentation.progressPercent !== undefined ? <progress className={styles.progress} max={100} value={presentation.progressPercent} /> : null}
      </button>
    </div>
  );
}
