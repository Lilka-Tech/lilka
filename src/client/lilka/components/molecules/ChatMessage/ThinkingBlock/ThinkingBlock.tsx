import { useAutoScroll } from '@client/lilka/hooks/useAutoScroll';
import type React from 'react';
import { CollapsibleBlock } from '@/client/lilka/components/molecules/CollapsibleBlock';

export const ThinkingBlock: React.FC<{ text: string; isActive: boolean }> = ({ text, isActive }) => {
  const { containerRef: bodyRef } = useAutoScroll([text]);

  // Active: serif italic body ("pensando…") with the existing pulse indicator.
  // Idle: checkmark + editorial label.
  // CollapsibleBlock only accepts string icon/label, so styling is applied
  // to the body. Label text is lowercased to match the editorial register.
  return (
    <CollapsibleBlock
      variant="thinking"
      icon={isActive ? '\u00B7\u00B7\u00B7' : '\u2713'}
      label={isActive ? 'pensando\u2026' : 'pensamento'}
      isActive={isActive}
    >
      <div ref={bodyRef} className="max-h-[200px] overflow-y-auto font-editorial italic text-sm leading-[1.7] text-fg-muted [white-space:pre-wrap]">
        {text || '\u2026'}
      </div>
    </CollapsibleBlock>
  );
};
