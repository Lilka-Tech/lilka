import { type CSSProperties, useEffect, useState } from 'react';
import { useActiveRecordings } from '../state/recordingRegistry';

const wrapperStyle: CSSProperties = {
  position: 'fixed',
  bottom: 16,
  right: 16,
  zIndex: 1000,
  display: 'flex',
  flexDirection: 'column',
  gap: 6,
  alignItems: 'flex-end',
  pointerEvents: 'none',
};

const badgeStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: 8,
  padding: '6px 12px',
  borderRadius: 999,
  background: 'rgba(239, 68, 68, 0.12)',
  border: '1px solid rgba(239, 68, 68, 0.45)',
  color: '#ef4444',
  fontSize: 12,
  fontWeight: 600,
  boxShadow: '0 4px 16px rgba(0,0,0,0.18)',
  backdropFilter: 'blur(6px)',
};

const dotStyle: CSSProperties = { width: 9, height: 9, borderRadius: '50%', background: '#ef4444', animation: 'lk-rec-pulse 1s infinite' };
const timerStyle: CSSProperties = { fontFamily: 'monospace', color: 'var(--lk-fg-2)' };

function format(ms: number) {
  const s = Math.floor(ms / 1000);
  const m = Math.floor(s / 60);
  const h = Math.floor(m / 60);
  return `${h > 0 ? `${h}:` : ''}${(m % 60).toString().padStart(2, '0')}:${(s % 60).toString().padStart(2, '0')}`;
}

export function RecordingIndicator() {
  const recordings = useActiveRecordings();
  const [now, setNow] = useState(Date.now());

  useEffect(() => {
    if (recordings.length === 0) return;
    const interval = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(interval);
  }, [recordings.length]);

  // Warn before closing/navigating away while a capture is in progress.
  useEffect(() => {
    if (recordings.length === 0) return;
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [recordings.length]);

  if (recordings.length === 0) return null;

  const earliest = recordings.reduce((min, rec) => Math.min(min, rec.startedAt), Number.POSITIVE_INFINITY);

  return (
    <div style={wrapperStyle} aria-live="polite">
      <div style={badgeStyle}>
        <span style={dotStyle} />
        <span>
          {recordings.length === 1 ? 'Gravando' : `${recordings.length} gravações`}
          {recordings.length === 1 ? ` · ${recordings[0].label}` : ''}
        </span>
        <span style={timerStyle}>{format(now - earliest)}</span>
      </div>
      <style>{'@keyframes lk-rec-pulse { 0%, 100% { opacity: 1; } 50% { opacity: 0.35; } }'}</style>
    </div>
  );
}
