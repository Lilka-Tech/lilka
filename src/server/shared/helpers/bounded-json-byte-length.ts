import { types } from 'node:util';
/** Exact JSON UTF-8 sizing for DTO data, without allocating the encoded document.
 * A result above stopAfterBytes is an oversize sentinel, not an exact size.
 * Traversal holds only a depth-bounded ancestor set; aliases are counted again. */
export function boundedJsonByteLength(value: unknown, stopAfterBytes = Number.MAX_SAFE_INTEGER): number {
  if (!Number.isSafeInteger(stopAfterBytes) || stopAfterBytes < 0) throw new RangeError('Invalid JSON byte limit');
  let bytes = 0,
    nodes = 0;
  const maxNodes = Math.min(4194304, Math.max(1024, stopAfterBytes + 1));
  const ancestors = new Set<object>();
  const fail = (message: string): never => {
    const error = new Error(message);
    Object.assign(error, { code: 'STREAM_CAPACITY_EXCEEDED' });
    throw error;
  };
  const add = (count: number) => {
    bytes += count;
    if (!Number.isSafeInteger(bytes)) fail('JSON byte count overflow');
  };
  const string = (text: string) => {
    if (bytes + text.length + 2 > stopAfterBytes) {
      bytes = stopAfterBytes + 1;
      return;
    }
    add(2);
    for (let i = 0; i < text.length && bytes <= stopAfterBytes; i++) {
      const c = text.charCodeAt(i);
      if (c === 34 || c === 92 || c === 8 || c === 9 || c === 10 || c === 12 || c === 13) add(2);
      else if (c < 32) add(6);
      else if (c < 128) add(1);
      else if (c < 2048) add(2);
      else if (c >= 0xd800 && c <= 0xdbff) {
        const next = text.charCodeAt(i + 1);
        if (next >= 0xdc00 && next <= 0xdfff) {
          add(4);
          i++;
        } else add(6);
      } else if (c >= 0xdc00 && c <= 0xdfff) add(6);
      else add(3);
    }
  };
  const codec = (item: object) => {
    let prototype: object | null = item,
      level = 0;
    for (; prototype && level < 64; level++, prototype = Object.getPrototypeOf(prototype)) {
      if (types.isProxy(prototype)) fail('Proxy prototype is not a JSON DTO');
      const descriptor = Object.getOwnPropertyDescriptor(prototype, 'toJSON');
      if (descriptor && (!('value' in descriptor) || typeof descriptor.value === 'function')) fail('Custom JSON codec requires an explicit bounded contract');
    }
    if (prototype) fail('JSON prototype depth exceeded');
  };
  const omitted = (item: unknown) => item === undefined || typeof item === 'function' || typeof item === 'symbol';
  const visit = (item: unknown, depth: number): void => {
    if (bytes > stopAfterBytes) return;
    if (++nodes > maxNodes) fail('JSON node count exceeds bounded shape');
    if (depth > 64) fail('JSON depth exceeds 64');
    if (item === null) {
      add(4);
      return;
    }
    switch (typeof item) {
      case 'string':
        string(item);
        return;
      case 'boolean':
        add(item ? 4 : 5);
        return;
      case 'number':
        add(Number.isFinite(item) ? String(Object.is(item, -0) ? 0 : item).length : 4);
        return;
      // biome-ignore lint/suspicious/noFallthroughSwitchClause: grouped unsupported primitive literals.
      case 'bigint':
        fail('BigInt is not a JSON DTO');
      case 'undefined':
      case 'function':
      case 'symbol':
        add(4);
        return;
    }
    const object = item as object;
    let checked: object | null = object,
      checkedDepth = 0;
    while (checked && checkedDepth++ < 64) {
      if (types.isProxy(checked)) fail('Proxy is not a JSON DTO');
      checked = Object.getPrototypeOf(checked);
    }
    if (checked) fail('JSON prototype depth exceeded');
    if (types.isBigIntObject(object)) fail('Boxed BigInt is not a JSON DTO');
    if (ancestors.has(object)) fail('Cyclic JSON DTO');
    if (item instanceof Date) {
      if (
        Object.getPrototypeOf(item) !== Date.prototype ||
        Object.hasOwn(item, 'toJSON') ||
        Object.hasOwn(item, 'toISOString') ||
        Object.hasOwn(item, 'valueOf') ||
        Object.hasOwn(item, Symbol.toPrimitive)
      )
        fail('Custom Date codec requires an explicit bounded contract');
      const time = Date.prototype.getTime.call(item);
      if (Number.isFinite(time)) string(Date.prototype.toISOString.call(item));
      else add(4);
      return;
    }
    if (Buffer.isBuffer(item)) {
      if (Object.getPrototypeOf(item) !== Buffer.prototype || Object.hasOwn(item, 'toJSON')) fail('Custom Buffer codec requires an explicit bounded contract');
      add(27);
      for (let i = 0; i < item.length && bytes <= stopAfterBytes; i++) add((i ? 1 : 0) + (item[i] < 10 ? 1 : item[i] < 100 ? 2 : 3));
      return;
    }
    codec(object);
    if (item instanceof Number || item instanceof Boolean || item instanceof String) {
      if (
        Object.hasOwn(item, 'valueOf') ||
        Object.hasOwn(item, 'toString') ||
        Object.hasOwn(item, Symbol.toPrimitive) ||
        ![Number.prototype, Boolean.prototype, String.prototype].includes(Object.getPrototypeOf(item))
      )
        fail('Custom boxed JSON primitive requires an explicit bounded contract');
    }
    if (item instanceof Number) {
      visit(Number.prototype.valueOf.call(item), depth + 1);
      return;
    }
    if (item instanceof Boolean) {
      visit(Boolean.prototype.valueOf.call(item), depth + 1);
      return;
    }
    if (item instanceof String) {
      visit(String.prototype.valueOf.call(item), depth + 1);
      return;
    }
    ancestors.add(object);
    try {
      if (Array.isArray(item)) {
        add(2);
        for (let i = 0; i < item.length && bytes <= stopAfterBytes; i++) {
          if (i) add(1);
          let target: object | null = item,
            descriptor: PropertyDescriptor | undefined,
            levels = 0;
          while (target && levels++ < 64) {
            if (types.isProxy(target)) fail('Proxy array prototype is not a JSON DTO');
            descriptor = Object.getOwnPropertyDescriptor(target, String(i));
            if (descriptor) break;
            target = Object.getPrototypeOf(target);
          }
          if (target && !descriptor) fail('JSON array prototype depth exceeded');
          if (descriptor && !('value' in descriptor)) fail('JSON accessor is not a DTO');
          visit(descriptor?.value, depth + 1);
        }
      } else {
        add(2);
        let first = true;
        for (const key in object) {
          if (bytes > stopAfterBytes) break;
          if (!Object.hasOwn(object, key)) continue;
          if (++nodes > maxNodes) fail('JSON node count exceeds bounded shape');
          const descriptor = Object.getOwnPropertyDescriptor(object, key);
          if (!descriptor?.enumerable) continue;
          if (!('value' in descriptor)) fail('JSON accessor is not a DTO');
          if (omitted(descriptor.value)) continue;
          if (!first) add(1);
          first = false;
          string(key);
          add(1);
          visit(descriptor.value, depth + 1);
        }
      }
    } finally {
      ancestors.delete(object);
    }
  };
  if (omitted(value)) fail('Root value has no JSON document');
  visit(value, 0);
  return bytes > stopAfterBytes ? stopAfterBytes + 1 : bytes;
}
