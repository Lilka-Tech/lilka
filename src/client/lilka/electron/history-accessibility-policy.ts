import type { AccessibilityTreeResult, AxNode } from '@/server/lilka/tools/outbound/tools/system/computer-use/types';

function hasSensitiveNode(node: AxNode): boolean {
  return /password|secure/i.test(node.role) || (node.children ?? []).some(hasSensitiveNode);
}

/** A title mismatch cannot turn a positive password signal into permission. */
export function historyAccessibilityPolicy(result: AccessibilityTreeResult | null | undefined, title: string) {
  const sensitive = !!result?.ok && hasSensitiveNode(result.tree);
  return { sensitive, tree: !sensitive && result?.ok && result.tree.name === title ? result.tree : null };
}

/** Bound allocations while walking, rather than constructing a full tree string. */
export function historyAccessibilityText(root: AxNode, maxChars = 100_000): string {
  return historyAccessibilityTextCapture(root, maxChars).text;
}

export function historyAccessibilityTextCapture(root: AxNode, maxChars = 100_000): { text: string; limitReached: boolean } {
  if (!Number.isInteger(maxChars) || maxChars < 1 || maxChars > 100_000) throw new Error('Invalid accessibility text budget');
  const frames: Iterator<AxNode>[] = [[root][Symbol.iterator]()];
  const parts: string[] = [];
  let remaining = maxChars;
  while (frames.length && remaining > 0) {
    const frame = frames[frames.length - 1];
    if (!frame) break;
    const next = frame.next();
    if (next.done) {
      frames.pop();
      continue;
    }
    for (const value of [next.value.name, next.value.value]) {
      if (!value || remaining === 0) continue;
      if (parts.length) {
        parts.push('\n');
        remaining--;
      }
      if (!remaining) break;
      let end = Math.min(value.length, remaining);
      if (end < value.length && end > 0) {
        const prev = value[end - 1];
        const curr = value[end];
        if (prev && curr && /[\uD800-\uDBFF]/.test(prev) && /[\uDC00-\uDFFF]/.test(curr)) end--;
      }
      const part = value.slice(0, end);
      parts.push(part);
      remaining -= part.length;
      if (end < value.length) return { text: parts.join(''), limitReached: true };
    }
    if (remaining > 0 && next.value.children?.length) frames.push(next.value.children[Symbol.iterator]());
  }
  return { text: parts.join(''), limitReached: remaining === 0 };
}
