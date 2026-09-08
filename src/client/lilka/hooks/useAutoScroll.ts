import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';

const BOTTOM_THRESHOLD = 80;

/** Follow new content until the reader scrolls away; only their action resumes following. */
export function useAutoScroll(deps: unknown[], conversationKey?: string) {
  const containerRef = useRef<HTMLElement>(null);
  const endRef = useRef<HTMLDivElement>(null);
  const userScrolledUp = useRef(false);
  const [isUserAtTop, setIsUserAtTop] = useState(false);
  const [hasNewContent, setHasNewContent] = useState(false);

  const scrollToBottom = useCallback(() => {
    const el = containerRef.current;
    if (!el) return;
    userScrolledUp.current = false;
    setIsUserAtTop(false);
    setHasNewContent(false);
    el.scrollTop = el.scrollHeight;
  }, []);

  // biome-ignore lint/correctness/useExhaustiveDependencies: These keys intentionally reset or refresh state when the owning context changes.
  useLayoutEffect(() => {
    scrollToBottom();
  }, [conversationKey, scrollToBottom]);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const handleScroll = () => {
      const atBottom = el.scrollHeight - el.scrollTop - el.clientHeight < BOTTOM_THRESHOLD;
      userScrolledUp.current = !atBottom;
      setIsUserAtTop(!atBottom);
      if (atBottom) setHasNewContent(false);
    };
    el.addEventListener('scroll', handleScroll, { passive: true });
    return () => el.removeEventListener('scroll', handleScroll);
  }, []);

  // biome-ignore lint/correctness/useExhaustiveDependencies: These keys intentionally reset or refresh state when the owning context changes.
  useLayoutEffect(() => {
    if (userScrolledUp.current) {
      setHasNewContent(true);
      return;
    }
    const el = containerRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [...deps, conversationKey]);

  return { containerRef, endRef, isUserAtTop, hasNewContent, scrollToBottom };
}
