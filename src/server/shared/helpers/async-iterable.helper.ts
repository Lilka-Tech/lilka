/** Runtime shape checks shared by tool execution and stream plumbing. */
export function isAsyncIterable(value: unknown): value is AsyncIterable<unknown> {
  return value !== null && typeof value === 'object' && Symbol.asyncIterator in value;
}

/** True for `async function*` declarations, whose call returns an AsyncGenerator synchronously. */
export function isAsyncGeneratorFunction(value: unknown): value is (...args: never[]) => AsyncGenerator<unknown> {
  return typeof value === 'function' && Object.prototype.toString.call(value) === '[object AsyncGeneratorFunction]';
}
