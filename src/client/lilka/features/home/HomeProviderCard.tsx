import type { CSSProperties } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Inline } from '@/client/lilka/components/ui/layout';
import { Text } from '@/client/lilka/components/ui/text';
import { t as uiText } from '@/client/lilka/i18n';

const setupStripStyle: CSSProperties = { padding: '12px 16px', borderBottom: '1px solid var(--lk-divider)' };
const copyStyle: CSSProperties = { flex: '1 1 240px', minWidth: 0 };

/** Inline provider setup prompt shown on Home before the first model exists. */
export function HomeProviderCard({ onConfigure }: { onConfigure: () => void }) {
  return (
    <div style={setupStripStyle}>
      <Inline gap={10} align="center" wrap>
        <div style={copyStyle}>
          <Text as="div" size={13} weight={600}>
            {uiText('home.provider.title')}
          </Text>
          <Text as="div" size={12} tone="muted">
            {uiText('home.provider.description')}
          </Text>
        </div>
        <Button size="sm" variant="primary" onClick={onConfigure}>
          {uiText('home.provider.action')}
        </Button>
      </Inline>
    </div>
  );
}
