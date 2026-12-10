import { Component, type ErrorInfo, type ReactNode } from "react";
import { AlertTriangle, RotateCcw } from "lucide-react";
import { captureBoundaryException } from "../lib/sentry";

interface Props {
  children?: ReactNode;
  fallback?: ReactNode;
}

interface State {
  hasError: boolean;
  error: Error | null;
}

export class ErrorBoundary extends Component<Props, State> {
  public state: State = {
    hasError: false,
    error: null,
  };

  public static getDerivedStateFromError(error: Error): State {
    return { hasError: true, error };
  }

  public componentDidCatch(error: Error, errorInfo: ErrorInfo) {
    console.error("Uncaught admin-web error caught by boundary:", error, errorInfo);
    captureBoundaryException(error, errorInfo, "admin-web");
  }

  private handleReset = () => {
    this.setState({ hasError: false, error: null });
  };

  public render() {
    if (this.state.hasError) {
      if (this.props.fallback) {
        return this.props.fallback;
      }

      return (
        <div
          role="alert"
          data-testid="admin-error-boundary-fallback"
          className="flex min-h-screen flex-col items-center justify-center bg-[var(--urqr-bg)] p-6 text-center"
        >
          <div className="w-full max-w-md rounded-2xl border border-[var(--urqr-border)] bg-[var(--urqr-surface)] p-8 shadow-lg">
            <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-full bg-[var(--urqr-error-bg)] text-[var(--urqr-error)]">
              <AlertTriangle className="w-7 h-7" aria-hidden="true" />
            </div>

            <h1 className="mb-2 text-lg font-bold text-[var(--urqr-text)]">
              Something went wrong
            </h1>
            <p className="mb-6 text-xs text-[var(--urqr-text-secondary)]">
              An unexpected error occurred in the Master Admin console. Your session and data remain safe.
            </p>

            {import.meta.env.DEV && this.state.error && (
              <div className="mb-6 overflow-x-auto rounded bg-[var(--urqr-error-bg)] p-3 text-left text-xs text-[var(--urqr-error)]">
                <code>{this.state.error.message}</code>
              </div>
            )}

            <button
              type="button"
              onClick={this.handleReset}
              className="w-full h-10 rounded-lg bg-[var(--urqr-primary)] text-white text-xs font-bold inline-flex items-center justify-center gap-2 cursor-pointer"
            >
              <RotateCcw className="w-4 h-4" aria-hidden="true" />
              <span>Try Again</span>
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
