import { cloneElement, isValidElement, type ReactElement } from 'react';

export interface TooltipProps {
  /** Text to render inside the tooltip bubble. */
  label: string;
  /** Single React element to attach the tooltip to. Receives `data-tip`. */
  children: ReactElement;
}

type TipProps = { 'data-tip'?: string };

/**
 * Tooltip — CSS-only tooltip that injects a `data-tip` attribute onto its
 * single child. The visual bubble is rendered via the `[data-tip]::after`
 * pseudo-element defined in `globals.css` — no JS hover handling.
 */
export const Tooltip = ({ label, children }: TooltipProps) => {
  if (!isValidElement(children)) {
    return children;
  }
  return cloneElement(children as ReactElement<TipProps>, { 'data-tip': label });
};
