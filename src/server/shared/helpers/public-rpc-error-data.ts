/** Stack traces may contain local paths and private diagnostic values. */
export function publicRpcErrorData<T extends { stack?: string }>(data: T): Omit<T, 'stack'> {
  const { stack: _privateStack, ...publicData } = data;
  return publicData;
}
