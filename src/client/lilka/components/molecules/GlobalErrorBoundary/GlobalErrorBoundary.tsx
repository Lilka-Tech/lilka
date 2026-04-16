import React, { type ReactNode } from 'react';
import { logger } from '@/client/lilka/lib/logger';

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
        <div className="flex h-screen w-screen flex-col items-center justify-center bg-[var(--surface-basis)] p-4">
          <div className="flex max-w-2xl flex-col items-center justify-center gap-4 rounded-xl border border-[var(--error)] bg-[var(--surface-container)] p-8 text-center shadow-2xl">
            <h1 className="text-2xl font-bold text-[var(--error)]">Application Crash</h1>
            <p className="text-[var(--on-surface-variant)] text-base">Lilka encountered a fatal error and could not continue executing.</p>
            <pre className="mt-4 w-full overflow-auto rounded bg-[var(--surface-container-highest)] p-4 text-left text-xs text-[var(--on-surface)]">
              {this.state.error?.message}
            </pre>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="mt-4 rounded bg-[var(--primary)] px-6 py-2 font-medium text-[var(--on-primary)] transition-colors hover:bg-[var(--primary-hover)]"
            >
              Reload Application
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
