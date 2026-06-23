import { useCallback, useEffect, useRef } from 'react';

export const TEXTAREA_MIN_HEIGHT_PX = 44;
export const TEXTAREA_MAX_HEIGHT_VH = 30;
export const TEXTAREA_MAX_HEIGHT_PX = 200;

export function measureTextareaHeight(scrollHeight: number, minHeight: number, maxHeight: number): number {
  return Math.min(Math.max(scrollHeight, minHeight), maxHeight);
}

export function resolveTextareaMaxHeight(viewportHeight: number): number {
  return Math.min(viewportHeight * (TEXTAREA_MAX_HEIGHT_VH / 100), TEXTAREA_MAX_HEIGHT_PX);
}

export function useAutoResizeTextarea(value: string) {
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  const resizeTextarea = useCallback((textarea: HTMLTextAreaElement) => {
    const maxHeight = resolveTextareaMaxHeight(typeof window !== 'undefined' ? window.innerHeight : 800);
    textarea.style.height = '0';
    const nextHeight = measureTextareaHeight(textarea.scrollHeight, TEXTAREA_MIN_HEIGHT_PX, maxHeight);
    textarea.style.height = `${nextHeight}px`;
    textarea.style.overflowY = textarea.scrollHeight > maxHeight ? 'auto' : 'hidden';
  }, []);

  useEffect(() => {
    if (!textareaRef.current) return;
    if (!value) {
      textareaRef.current.style.height = '';
      textareaRef.current.style.overflowY = 'hidden';
      return;
    }
    resizeTextarea(textareaRef.current);
  }, [resizeTextarea, value]);

  return { textareaRef, resizeTextarea };
}
