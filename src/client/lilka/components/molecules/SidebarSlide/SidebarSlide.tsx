import { type ReactNode, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';

interface SidebarSlideProps {
  /** When true, the panel slides out (Codex-style) and unmounts after the transition. */
  hidden: boolean;
  /** Which edge the panel is docked to; drives the slide direction. */
  side?: 'left' | 'right';
  /**
   * When true, the open wrapper does not pin a measured width — the child controls
   * width (e.g. resizable side panels, user-resizable conversation sidebar).
   */
  fluidWidth?: boolean;
  children: ReactNode;
}

/**
 * Slides a docked sidebar in/out horizontally (Codex-style) instead of the
 * abrupt mount/unmount the surfaces used before. The child stays mounted for
 * the duration of the exit transition so the closing animation can play, then
 * the wrapper unmounts it to keep the collapsed state weightless.
 *
 * The animation transitions the wrapper's `width` between the child's measured
 * pixel width and `0`. A pixel `width` transition interpolates reliably across
 * engines (unlike `grid-template-columns` with `fr` units, which does not
 * produce intermediate frames for fixed-width children), so both edges animate
 * identically in each direction. The inner element also slides via `transform`
 * for the Codex-style reveal. Honours `prefers-reduced-motion` via globals.css.
 */
// Keep in sync with the transition duration in globals.css (.lk-sidebar-slide).
const SLIDE_DURATION_MS = 240;

export function SidebarSlide({ hidden, side = 'left', fluidWidth = false, children }: SidebarSlideProps) {
  // Keep the child mounted while it is visible OR still transitioning out.
  const [mounted, setMounted] = useState(!hidden);
  // Drives the CSS class flip; separated from `mounted` so the enter animation
  // can start from the closed state after the node is first inserted.
  const [open, setOpen] = useState(!hidden);
  // True only once the open transition has fully settled. Used to drop the
  // clipping `overflow` so affordances just outside the panel stay interactive
  // without letting the entry slide spill over neighbours mid-animation.
  const [settled, setSettled] = useState(!hidden);
  // The measured natural width of the child, used as the "open" width so the
  // wrapper can interpolate between it and 0 during the transition.
  const [contentWidth, setContentWidth] = useState<number | null>(null);
  const innerRef = useRef<HTMLDivElement | null>(null);
  const rafRef = useRef<number | null>(null);
  const rafRef2 = useRef<number | null>(null);
  const timeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const cancelRafs = useCallback(() => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (rafRef2.current !== null) {
      cancelAnimationFrame(rafRef2.current);
      rafRef2.current = null;
    }
  }, []);

  // Measure the child's natural width whenever it is mounted and open so the
  // wrapper animates to/from a concrete pixel value. Kept in a layout effect so
  // the width is read before paint and never shows a wrong intermediate frame.
  useLayoutEffect(() => {
    if (fluidWidth || !mounted || !open) return;
    const node = innerRef.current;
    if (!node) return;
    const measure = () => {
      const width = node.scrollWidth;
      if (width > 0) setContentWidth(width);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    return () => observer.disconnect();
  }, [fluidWidth, mounted, open]);

  useEffect(() => {
    if (timeoutRef.current !== null) {
      clearTimeout(timeoutRef.current);
      timeoutRef.current = null;
    }
    cancelRafs();
    if (!hidden) {
      // Opening: mount closed first, then flip to open only after the browser
      // has actually painted the closed frame. A single rAF fires before paint
      // in React's commit cycle, so the closed frame can be skipped and the
      // panel "jumps" open. Double rAF guarantees a painted closed frame to
      // transition away from.
      setMounted(true);
      setOpen(false);
      setSettled(false);
      rafRef.current = requestAnimationFrame(() => {
        rafRef2.current = requestAnimationFrame(() => setOpen(true));
      });
      return cancelRafs;
    }
    // Closing: play the exit transition; unmount on transitionend, with a
    // timeout fallback because width transitionend is not always dispatched
    // when the node is removed mid-flight.
    setOpen(false);
    setSettled(false);
    timeoutRef.current = setTimeout(() => setMounted(false), SLIDE_DURATION_MS + 40);
    return () => {
      if (timeoutRef.current !== null) clearTimeout(timeoutRef.current);
    };
  }, [hidden, cancelRafs]);

  if (!mounted) return null;

  // When open, pin the wrapper to the measured content width so it can animate
  // to 0 on close (and from 0 on open). Until measured, fall back to `auto` so
  // the first paint is correct even before the ResizeObserver reports.
  const openWidth = contentWidth !== null ? `${contentWidth}px` : 'auto';
  const wrapperWidthStyle =
    !open ? ({ width: 0 } as const) : fluidWidth ? undefined : ({ width: openWidth } as const);

  return (
    <div
      className="lk-sidebar-slide"
      data-open={open ? 'true' : 'false'}
      data-settled={settled ? 'true' : 'false'}
      data-side={side}
      data-fluid-width={fluidWidth ? 'true' : undefined}
      style={wrapperWidthStyle}
      onTransitionEnd={(event) => {
        // Only react to the wrapper's own width transition, not bubbled ones.
        if (event.target !== event.currentTarget) return;
        if (event.propertyName !== 'width') return;
        if (open) setSettled(true);
        else setMounted(false);
      }}
    >
      <div className="lk-sidebar-slide__inner" ref={innerRef}>
        {children}
      </div>
    </div>
  );
}
