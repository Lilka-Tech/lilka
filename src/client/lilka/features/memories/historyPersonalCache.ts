import { hashKey, type QueryKey } from '@tanstack/react-query';

/** Client cache partition only. Never sent as server authorization. */
export function historyPersonalCacheHash(user: { sub?: string; email: string } | null) {
  const principal = user?.sub ? ['account', user.sub] : user ? ['mock', user.email.toLowerCase()] : ['offline'];
  return (key: QueryKey) => hashKey(['private-history', principal, key]);
}
