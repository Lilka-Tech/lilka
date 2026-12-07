import React, { type ReactNode } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { t as uiText } from '@/client/lilka/i18n';
import { logger } from '@/client/lilka/lib/logger';
import { Stack } from '@/client/lilka/components/ui/layout';
import { Text } from '@/client/lilka/components/ui/text';

interface Props {
  feature: string;
  children: ReactNode;
}

interface State {
  hasError: boolean;
  error?: Error;
}

export class FeatureErrorBoundary extends React.Component<Props, State> {
  state: State = { hasError: false };

  static getDerivedStateFromError(error: Error): State {
    return { hasError: true, error };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo) {
    logger.error(`[${this.props.feature}] Error boundary caught:`, error, info);
  }

  private reset = () => this.setState({ hasError: false, error: undefined });

  render() {
    if (!this.state.hasError) return this.props.children;

    return (
      <div
        role="alert"
        aria-label={uiText('components.error.in.f74d01', { value0: this.props.feature })}
        style={{
          flex: 1,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          padding: 32,
          background: 'var(--lk-bg)',
          color: 'var(--lk-fg)',
        }}
      >
        <Stack gap={12} align="center" style={{ width: 'min(420px, 100%)', textAlign: 'center' }}>
          <div
            style={{
              width: 36,
              height: 36,
              borderRadius: 'var(--lk-r-md)',
              display: 'grid',
              placeItems: 'center',
              background: 'var(--lk-err-soft)',
              color: 'var(--lk-err)',
            }}
          >
            <Icon name="Flag" size="sm" />
          </div>
          <Text as="p" size={13} weight={600} style={{ margin: 0 }}>
            {this.props.feature} {uiText('components.encountered.an.error.27d249')}
          </Text>
          <pre
            style={{
              width: '100%',
              maxHeight: 100,
              overflow: 'auto',
              margin: 0,
              padding: 10,
              borderRadius: 'var(--lk-r-md)',
              border: '1px solid var(--lk-border)',
              background: 'var(--lk-bg-2)',
              color: 'var(--lk-fg-2)',
              textAlign: 'left',
              fontSize: 11,
              fontFamily: 'var(--lk-ff-mono)',
              whiteSpace: 'pre-wrap',
              overflowWrap: 'anywhere',
            }}
          >
            {this.state.error?.message}
          </pre>
          <Button variant="default" size="sm" leftIcon={<Icon name="Refresh" size="sm" />} onClick={this.reset}>
            {uiText('components.try.again.04fc24')}
          </Button>
        </Stack>
      </div>
    );
  }
}
