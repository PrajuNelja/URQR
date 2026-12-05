import { AlertTriangle, RotateCcw } from "lucide-react";
import { Button } from "../Buttons/Button";

interface RouteErrorFallbackProps {
  error: unknown;
  reset?: () => void;
  title?: string;
}

export function RouteErrorFallback({
  error,
  reset,
  title = "Something went wrong",
}: RouteErrorFallbackProps) {
  const errorMessage =
    error instanceof Error
      ? error.message
      : typeof error === "string"
        ? error
        : "An unexpected error occurred while loading this screen.";

  return (
    <div
      role="alert"
      className="flex h-full min-h-[320px] w-full flex-col items-center justify-center p-6 text-center font-sans"
      data-testid="route-error-boundary"
    >
      <div className="w-full max-w-md rounded-2xl border border-border bg-surface p-6 shadow-md">
        <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-error-bg text-error">
          <AlertTriangle size={24} aria-hidden="true" />
        </div>
        <h3 className="mb-1 text-lg font-bold text-text">{title}</h3>
        <p className="mb-4 text-xs text-text-secondary leading-relaxed">
          {errorMessage}
        </p>
        <div className="flex items-center justify-center gap-3">
          {reset && (
            <Button
              variant="outline"
              size="sm"
              onClick={reset}
              leftIcon={<RotateCcw size={14} />}
            >
              Try Again
            </Button>
          )}
          <Button
            variant="primary"
            size="sm"
            onClick={() => window.location.reload()}
          >
            Reload Page
          </Button>
        </div>
      </div>
    </div>
  );
}
