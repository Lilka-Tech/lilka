import React, { type ReactNode } from 'react';
import { logger } from '@/client/lilka/lib/logger';

interface Props {
  children: ReactNode;
  name?: string;
}

interface State {
  hasError: boolean;
  error?: Error;
}

export class ErrorBoundary extends React.Component<Props, State> {
  constructor(props: Props) {
    super(props);
    this.state = { hasError: false };
  }

  static getDerivedStateFromError(error: Error): State {
    return { hasError: true, error };
  }

  componentDidCatch(error: Error, errorInfo: React.ErrorInfo) {
    logger.error(`ErrorBoundary caught an error in ${this.props.name || 'Component'}:`, error, errorInfo);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="flex h-full w-full items-center justify-center bg-[var(--surface-basis)] p-4">
          <div className="flex max-w-lg flex-col items-center justify-center gap-4 rounded-xl border border-[var(--outline-variant)] bg-[var(--surface-container)] p-8 text-center shadow-lg">
            <h2 className="text-xl font-semibold text-[var(--error)]">Failed to load {this.props.name || 'feature'}</h2>
            <p className="text-sm text-[var(--on-surface-variant)]">An unexpected error occurred in this section of the application.</p>
            <pre className="mt-4 w-full overflow-auto rounded bg-[var(--surface-container-highest)] p-4 text-left text-xs text-[var(--on-surface)]">
              {this.state.error?.message}
            </pre>
            <button
              type="button"
              onClick={() => this.setState({ hasError: false, error: undefined })}
              className="mt-2 rounded bg-[var(--primary)] px-4 py-2 font-medium text-[var(--on-primary)] transition-colors hover:bg-[var(--primary-hover)]"
            >
              Try again
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
