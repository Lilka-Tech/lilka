import React, { type ReactNode } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { t as uiText } from '@/client/lilka/i18n';
import { logger } from '@/client/lilka/lib/logger';
import { Stack } from '@/client/lilka/components/ui/layout';
import { Text } from '@/client/lilka/components/ui/text';

interface Props {
  children: ReactNode;
}

interface State {
  hasError: boolean;
  error?: Error;
}

export class GlobalErrorBoundary extends React.Component<Props, State> {
  constructor(props: Props) {
    super(props);
    this.state = { hasError: false };
  }

  static getDerivedStateFromError(error: Error): State {
    return { hasError: true, error };
  }

  componentDidCatch(error: Error, errorInfo: React.ErrorInfo) {
    logger.error('GlobalErrorBoundary caught a fatal error:', error, errorInfo);
  }

  render() {
    if (this.state.hasError) {
      return (
        <main
          aria-labelledby="global-error-title"
          style={{
            minHeight: '100vh',
            width: '100vw',
            display: 'grid',
            placeItems: 'center',
            padding: 20,
            boxSizing: 'border-box',
            background: 'var(--lk-bg)',
            color: 'var(--lk-fg)',
          }}
        >
          <Stack as="section"
            gap={12}
            padding={24}
            align="center"
            style={{
              width: 'min(100%, 520px)',
              border: '1px solid color-mix(in oklab, var(--lk-err) 34%, var(--lk-border))',
              borderRadius: 'var(--lk-r-lg)',
              background: 'var(--lk-panel)',
              textAlign: 'center',
              boxShadow: 'var(--lk-sh-1)',
            }}
          >
            <div
              style={{
                width: 40,
                height: 40,
                borderRadius: 'var(--lk-r-lg)',
                display: 'grid',
                placeItems: 'center',
                background: 'var(--lk-err-soft)',
                color: 'var(--lk-err)',
                border: '1px solid color-mix(in oklab, var(--lk-err) 30%, var(--lk-border))',
              }}
            >
              <Icon name="Flag" size="md" />
            </div>
            <Text as="h1" id="global-error-title" size={16} leading={1.3} weight={700} tone="default" style={{ margin: 0 }}>
              {uiText('components.lilka.encountered.a.fatal.error.e683b0')}
            </Text>
            <Text as="p" size={13} leading={1.5} tone="secondary" style={{ margin: 0 }}>
              {uiText('components.reload.the.workspace.to.restore.the.interface.if.the.d00460')}
            </Text>
            <pre
              style={{
                width: '100%',
                maxHeight: 160,
                overflow: 'auto',
                margin: '4px 0 0',
                padding: 12,
                boxSizing: 'border-box',
                borderRadius: 'var(--lk-r-md)',
                border: '1px solid var(--lk-border)',
                background: 'var(--lk-bg-2)',
                color: 'var(--lk-fg-2)',
                textAlign: 'left',
                fontSize: 11,
                lineHeight: 1.45,
                fontFamily: 'var(--lk-ff-mono)',
                whiteSpace: 'pre-wrap',
                overflowWrap: 'anywhere',
              }}
            >
              {this.state.error?.message}
            </pre>
            <Button variant="primary" size="sm" leftIcon={<Icon name="Refresh" size="sm" />} onClick={() => window.location.reload()}>
              {uiText('components.reload.workspace.6ec9b3')}
            </Button>
          </Stack>
        </main>
      );
    }

    return this.props.children;
  }
}
