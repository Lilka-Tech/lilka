import type { CSSProperties } from 'react';
import { trpc } from '@/client/lilka/service';

const badgeStyle: CSSProperties = {
  position: 'absolute',
  top: -4,
  right: -4,
  width: 16,
  height: 16,
  borderRadius: '50%',
  background: 'var(--lk-danger, #ef4444)',
  color: 'white',
  fontSize: 10,
  fontWeight: 700,
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
};

export function InboxBadge() {
  const { data } = trpc.notificationRouter.countUnread.useQuery(undefined, { refetchInterval: 30_000 });
  if (!data || data.count === 0) return null;
  return <span style={badgeStyle}>{data.count > 9 ? '9+' : data.count}</span>;
}
