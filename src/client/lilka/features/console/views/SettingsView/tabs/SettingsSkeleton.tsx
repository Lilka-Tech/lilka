import type { CSSProperties } from 'react';

const shimmer: CSSProperties = {
  background: 'linear-gradient(90deg, var(--lk-bg-2) 25%, var(--lk-bg-3) 50%, var(--lk-bg-2) 75%)',
  backgroundSize: '200% 100%',
  animation: 'lk-shimmer 1.5s ease-in-out infinite',
  borderRadius: 6,
};

const cardStyle: CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  gap: 12,
  padding: 14,
  border: '1px solid var(--lk-border)',
  borderRadius: 'var(--lk-r-sm)',
  background: 'var(--lk-bg-2)',
};

function SkeletonLine({ width = '100%', height = 14 }: { width?: string | number; height?: number }) {
  return <div style={{ ...shimmer, width, height }} />;
}

export function SettingsSkeleton() {
  return (
    <div role="status" style={{ display: 'flex', flexDirection: 'column', gap: 14 }} aria-busy="true" aria-label="Carregando configurações de aparência">
      <style>{`@keyframes lk-shimmer { 0% { background-position: 200% 0; } 100% { background-position: -200% 0; } }`}</style>
      <div>
        <SkeletonLine width={120} height={16} />
        <div style={{ marginTop: 6 }}>
          <SkeletonLine width={280} height={12} />
        </div>
      </div>
      <div style={cardStyle}>
        <SkeletonLine width={100} height={13} />
        <SkeletonLine height={32} />
        <SkeletonLine width={90} height={28} />
      </div>
      <div style={cardStyle}>
        <SkeletonLine width={130} height={13} />
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 10 }}>
          <SkeletonLine height={52} />
          <SkeletonLine height={52} />
          <SkeletonLine height={52} />
        </div>
      </div>
      <div style={cardStyle}>
        <SkeletonLine width={80} height={13} />
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 10 }}>
          <SkeletonLine height={52} />
          <SkeletonLine height={52} />
          <SkeletonLine height={52} />
        </div>
      </div>
    </div>
  );
}

export function MarketplaceSkeleton() {
  return (
    <div role="status" style={cardStyle} aria-busy="true" aria-label="Carregando marketplace">
      <style>{`@keyframes lk-shimmer { 0% { background-position: 200% 0; } 100% { background-position: -200% 0; } }`}</style>
      <SkeletonLine width={120} height={13} />
      <div style={{ display: 'flex', gap: 6 }}>
        <SkeletonLine width={50} height={28} />
        <SkeletonLine width={80} height={28} />
        <SkeletonLine width={80} height={28} />
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: 10 }}>
        <SkeletonLine height={190} />
        <SkeletonLine height={190} />
        <SkeletonLine height={190} />
      </div>
    </div>
  );
}
