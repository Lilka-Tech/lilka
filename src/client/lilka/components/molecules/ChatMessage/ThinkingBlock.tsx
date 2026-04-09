import type React from 'react';
import { useAutoScroll } from '../../../hooks/useAutoScroll';
import { CollapsibleBlock } from '../../atoms/CollapsibleBlock/CollapsibleBlock';

export const ThinkingBlock: React.FC<{ text: string; isActive: boolean }> = ({
  text,
  isActive,
}) => {
  const { containerRef: bodyRef } = useAutoScroll([text]);

  return (
    <CollapsibleBlock
      variant="thinking"
      icon={isActive ? '\u00B7\u00B7\u00B7' : '\u2713'}
      label={isActive ? 'Pensando...' : 'Pensamento'}
      isActive={isActive}
    >
      <div ref={bodyRef} className="thinking-body">
        {text || '...'}
      </div>
    </CollapsibleBlock>
  );
};
