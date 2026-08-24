/** Mirrors server `isScopeIntegrated` for Cowork/chat filtering. */
export function isScopeIntegrated(scope: {
  status: string;
  readOnly?: boolean;
  integratedAt?: string | Date | null;
}): boolean {
  return scope.status === 'integrated' || Boolean(scope.readOnly) || Boolean(scope.integratedAt);
}
