import { QueryClientProvider } from "@tanstack/react-query";
import { RouterProvider } from "@tanstack/react-router";
import { ErrorBoundary } from "./components/ErrorBoundary";
import { adminQueryClient } from "./lib/queryClient";
import { adminRouter } from "./lib/router";

export function App() {
  return (
    <ErrorBoundary>
      <QueryClientProvider client={adminQueryClient}>
        <RouterProvider router={adminRouter} />
      </QueryClientProvider>
    </ErrorBoundary>
  );
}

export default App;
