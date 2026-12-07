import { cloneElement, isValidElement, type ReactElement, type ReactNode } from 'react';

export interface TooltipProps {
  /** Text to render inside the tooltip bubble. */
  label: string;
  /** Single React element to attach the tooltip to. Receives `data-tip`. */
  children: ReactElement;
}

type TipProps = { 'data-tip'?: string; 'aria-label'?: string; 'aria-labelledby'?: string; children?: ReactNode };

/** True when the node already exposes readable text to assistive tech. */
function hasVisibleText(node: ReactNode): boolean {
  if (node == null || typeof node === 'boolean') return false;
  if (typeof node === 'string' || typeof node === 'number') return String(node).trim().length > 0;
  if (Array.isArray(node)) return node.some(hasVisibleText);
  if (isValidElement<TipProps>(node)) return hasVisibleText(node.props.children);
  return false;
}

/**
 * Tooltip — CSS-only tooltip that injects a `data-tip` attribute onto its
 * single child. The visual bubble is rendered via the `[data-tip]::after`
 * pseudo-element defined in `globals.css` — no JS hover handling.
 *
 * When the child has no readable text (icon-only control) and no explicit
 * aria-label, the tooltip label becomes its accessible name.
 */
export const Tooltip = ({ label, children }: TooltipProps) => {
  if (!isValidElement(children)) {
    return children;
  }
  const props = children.props as TipProps;
  const named = Boolean(props['aria-label'] || props['aria-labelledby'] || hasVisibleText(props.children));
  return cloneElement(children as ReactElement<TipProps>, { 'data-tip': label, ...(named ? {} : { 'aria-label': label }) });
};
