import type { Session, WebContents } from 'electron';

export interface WorkBrowserGuestProtection {
  webContentsId: number;
  revision: number;
  ready: boolean;
  dirty: boolean;
  audible: boolean;
  downloads: number;
}
const guests = new Map<number, { guest: WebContents; host: WebContents; state: WorkBrowserGuestProtection }>();
const sessions = new WeakSet<Session>();
function publish(id: number): void {
  const entry = guests.get(id);
  if (entry) entry.state.revision++;
  if (entry && !entry.host.isDestroyed()) entry.host.send('work-browser-guest-protection', { ...entry.state });
}
export function readGuestProtection(host: WebContents, id: unknown): WorkBrowserGuestProtection | null {
  if (typeof id !== 'number') return null;
  const entry = guests.get(id);
  return entry?.host === host && !entry.guest.isDestroyed() ? { ...entry.state } : null;
}
/** Guest IPC can only raise protection. Navigation lifecycle is the sole reset authority. */
export function markGuestProtection(sender: WebContents, channel: 'ready' | 'dirty'): void {
  const entry = guests.get(sender.id);
  if (!entry || entry.guest !== sender) return;
  if (channel === 'dirty') entry.state.dirty = true;
  else entry.state.ready = true;
  publish(sender.id);
}
export function attachGuestLifecycle(guest: WebContents, host: WebContents): void {
  const state: WorkBrowserGuestProtection = { webContentsId: guest.id, revision: 0, ready: false, dirty: false, audible: false, downloads: 0 };
  guests.set(guest.id, { guest, host, state });
  guest.on('did-start-navigation', (_event, _url, inPlace, mainFrame) => {
    if (inPlace || !mainFrame) return;
    state.ready = false;
    state.dirty = false;
    publish(guest.id);
  });
  guest.on('before-input-event', (_event, input) => {
    if (input.type !== 'keyDown' || /^(?:Tab|Escape|Arrow.*|PageUp|PageDown|Home|End|Shift|Control|Alt|Meta)$/.test(input.key)) return;
    state.dirty = true;
    publish(guest.id);
  });
  guest.on('media-started-playing', () => {
    state.audible = true;
    publish(guest.id);
  });
  guest.on('media-paused', () => {
    state.audible = guest.isCurrentlyAudible();
    publish(guest.id);
  });
  // Chromium may report audible briefly after pause; the later state event
  // releases protection when that decay completes on the actual guest.
  guest.on('audio-state-changed', (event) => {
    state.audible = event.audible;
    publish(guest.id);
  });
  guest.once('destroyed', () => {
    guests.delete(guest.id);
  });
  if (!sessions.has(guest.session)) {
    sessions.add(guest.session);
    guest.session.on('will-download', (_event, item, owner) => {
      const entry = owner && guests.get(owner.id);
      if (!entry) return;
      entry.state.downloads++;
      publish(owner.id);
      item.once('done', () => {
        entry.state.downloads = Math.max(0, entry.state.downloads - 1);
        publish(owner.id);
      });
    });
  }
  publish(guest.id);
}
