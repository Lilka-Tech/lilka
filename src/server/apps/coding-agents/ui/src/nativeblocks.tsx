import { getProperty, NativeblocksManager } from '@nativeblocks/nativeblocks-react';
import type { FC } from 'react';

function value(block: any, key: string): string {
  const property = getProperty(block, key);
  return property.valueDesktop || property.valueTablet || property.valueMobile || '';
}

const TextBlock: FC<any> = ({ block }) => (
  <p
    style={{
      margin: 0,
      color: value(block, 'foregroundColor') || '#111827',
      fontSize: `${value(block, 'fontSize') || '15'}px`,
      fontWeight: value(block, 'fontWeight') || '400',
      lineHeight: 1.45,
    }}
  >
    {value(block, 'text')}
  </p>
);

const ColumnBlock: FC<any> = ({ block, index, onSubBlock }) => {
  const children = onSubBlock?.(block?.subBlocks ?? new Map(), block?.slots?.get('content') ?? { slot: 'content' }, index);
  return <div style={{ display: 'flex', flexDirection: 'column', gap: 6, minWidth: 0 }}>{children as never}</div>;
};

let initialized = false;

export function initializeNativeblocks(): void {
  if (initialized) return;
  initialized = true;
  NativeblocksManager.initialize({
    edition: {
      type: 'COMMUNITY',
      frameData: new Map([['/home', `${window.location.origin}/sdui/frames/home.json`]]),
    },
  });
  NativeblocksManager.getInstance().provideBlock('TEXT', TextBlock).provideBlock('COLUMN', ColumnBlock);
}
