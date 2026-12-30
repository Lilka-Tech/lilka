import { ArrowUpRight, Download, Laptop, Monitor, Terminal, X } from 'lucide-react';
import { useCallback, useEffect, useRef } from 'react';
import type { WebsiteConfig } from '../config';
import { landingCopy } from '../copy/landing.pt';
import { LilkaMark } from './LandingBrand';

export type PlatformId = 'mac' | 'windows' | 'linux';

let cachedDisplayTransitionSupport: boolean | undefined;

function canTransitionDisplay(): boolean {
  if (cachedDisplayTransitionSupport !== undefined) return cachedDisplayTransitionSupport;
  if (typeof window === 'undefined' || !window.CSS?.supports?.('transition-behavior', 'allow-discrete') || !document.body) {
    return false;
  }
  const probe = document.createElement('div');
  probe.style.cssText = 'transition: display 1s allow-discrete !important; display: block;';
  document.body.appendChild(probe);
  void getComputedStyle(probe).display;
  probe.style.display = 'none';
  cachedDisplayTransitionSupport = getComputedStyle(probe).display === 'block';
  probe.remove();
  return cachedDisplayTransitionSupport;
}

function supportsTopLayerExit(): boolean {
  return typeof window !== 'undefined' && Boolean(window.CSS?.supports?.('overlay', 'auto')) && canTransitionDisplay();
}

function PlatformIcon({ id }: { id: PlatformId }) {
  if (id === 'mac') return <Laptop aria-hidden="true" />;
  if (id === 'windows') return <Monitor aria-hidden="true" />;
  return <Terminal aria-hidden="true" />;
}

/**
 * Modern native `<dialog>` platform chooser styled in dark architectural frosted glass.
 * Uses `@starting-style`, `transition-behavior: allow-discrete`, and `overlay` with the
 * `data-closing` exit fallback for browsers that lack discrete `display` transitions.
 */
export function DownloadDialog({
  open,
  onClose,
  downloads,
  recommended,
}: {
  open: boolean;
  onClose: () => void;
  downloads: WebsiteConfig;
  recommended: PlatformId;
}) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const { modal, platforms } = landingCopy.download;

  const requestClose = useCallback(async () => {
    const dialog = dialogRef.current;
    if (!dialog || !dialog.open) {
      onClose();
      return;
    }

    if (!supportsTopLayerExit()) {
      dialog.setAttribute('data-closing', '');
      const animations = typeof dialog.getAnimations === 'function' ? dialog.getAnimations({ subtree: true }) : [];
      if (animations.length > 0) {
        await Promise.race([Promise.allSettled(animations.map((animation) => animation.finished)), new Promise((resolve) => setTimeout(resolve, 400))]);
      }
      if (!dialog.hasAttribute('data-closing')) return;
      dialog.removeAttribute('data-closing');
    }

    if (typeof dialog.close === 'function') dialog.close();
    else dialog.removeAttribute('open');
    onClose();
  }, [onClose]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (open) {
      dialog.removeAttribute('data-closing');
      if (!dialog.open) {
        if (typeof dialog.showModal === 'function') dialog.showModal();
        else dialog.setAttribute('open', '');
      }
    } else if (dialog.open) {
      if (typeof dialog.close === 'function') dialog.close();
      else dialog.removeAttribute('open');
    }
  }, [open]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    const handleCancel = (event: Event) => {
      event.preventDefault();
      void requestClose();
    };
    dialog.addEventListener('cancel', handleCancel);
    return () => dialog.removeEventListener('cancel', handleCancel);
  }, [requestClose]);

  const items: { id: PlatformId; url: string; name: string; arch: string; detail: string }[] = [
    { id: 'mac', url: downloads.lilkaDownloadUrl, ...platforms.mac },
    { id: 'windows', url: downloads.lilkaWindowsDownloadUrl, ...platforms.windows },
    { id: 'linux', url: downloads.lilkaLinuxDownloadUrl, ...platforms.linux },
  ];

  return (
    <dialog
      ref={dialogRef}
      className="lk-modal"
      aria-labelledby="lk-download-modal-title"
      aria-describedby="lk-download-modal-desc"
      onMouseDown={(event) => {
        if (event.target === dialogRef.current) {
          void requestClose();
        }
      }}
    >
      <div className="lk-modal-panel">
        <header className="lk-modal-head">
          <div className="lk-modal-title-group">
            <div className="lk-modal-eyebrow">
              <LilkaMark size="sm" tone="chartreuse" />
              <span>{modal.tag}</span>
            </div>
            <h3 id="lk-download-modal-title">{modal.title}</h3>
            <p id="lk-download-modal-desc">{modal.subtitle}</p>
          </div>
          <button type="button" className="lk-modal-close" aria-label={modal.closeLabel} onClick={() => void requestClose()}>
            <X size={16} aria-hidden="true" />
          </button>
        </header>

        <div className="lk-modal-grid">
          {items.map((item) => {
            const isRecommended = item.id === recommended;
            return (
              <a key={item.id} href={item.url} className={`lk-modal-option${isRecommended ? ' is-recommended' : ''}`}>
                <span className="lk-modal-option-icon">
                  <PlatformIcon id={item.id} />
                </span>
                <span className="lk-modal-option-body">
                  <span className="lk-modal-option-head">
                    <strong>{item.name}</strong>
                    <span className="lk-modal-option-arch">{item.arch}</span>
                    {isRecommended && <span className="lk-modal-badge">{modal.recommendedBadge}</span>}
                  </span>
                  <span className="lk-modal-option-detail">{item.detail}</span>
                </span>
                <span className="lk-modal-option-action" aria-hidden="true">
                  <Download size={15} />
                </span>
              </a>
            );
          })}
        </div>

        <footer className="lk-modal-foot">
          <span>{modal.footnote}</span>
          <a href={landingCopy.footer.changelogUrl} rel="noreferrer" className="lk-modal-changelog">
            <span>{landingCopy.footer.changelog}</span>
            <ArrowUpRight size={13} aria-hidden="true" />
          </a>
        </footer>
      </div>
    </dialog>
  );
}
