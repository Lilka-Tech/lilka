import React, { type ReactNode } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { t as uiText } from '@/client/lilka/i18n';
import { logger } from '@/client/lilka/lib/logger';
import { Stack } from '@/client/lilka/components/ui/layout';
import { Text } from '@/client/lilka/components/ui/text';
import styles from './FeatureErrorBoundary.module.css';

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
        className={styles.container}
      >
        <Stack gap={12} align="center" className={styles.stack}>
          <div
            className={styles.iconBadge}
          >
            <Icon name="Flag" size="sm" />
          </div>
          <Text as="p" size={13} weight={600} className={styles.message}>
            {this.props.feature} {uiText('components.encountered.an.error.27d249')}
          </Text>
          <pre
            className={styles.detail}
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
