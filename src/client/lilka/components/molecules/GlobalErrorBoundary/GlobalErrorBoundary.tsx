import React, { type ReactNode } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { t as uiText } from '@/client/lilka/i18n';
import { logger } from '@/client/lilka/lib/logger';
import { Stack } from '@/client/lilka/components/ui/layout';
import { Text } from '@/client/lilka/components/ui/text';
import styles from './GlobalErrorBoundary.module.css';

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
        <main aria-labelledby="global-error-title" className={styles.fatal}>
          <Stack as="section"
            gap={12}
            padding={24}
            align="center"
            className={styles.card}
          >
            <div className={styles.iconBadge}>
              <Icon name="Flag" size="md" />
            </div>
            <Text as="h1" id="global-error-title" size={16} leading={1.3} weight={700} tone="default" className={styles.tight}>
              {uiText('components.lilka.encountered.a.fatal.error.e683b0')}
            </Text>
            <Text as="p" size={13} leading={1.5} tone="secondary" className={styles.tight}>
              {uiText('components.reload.the.workspace.to.restore.the.interface.if.the.d00460')}
            </Text>
            <pre className={styles.detail}>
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
