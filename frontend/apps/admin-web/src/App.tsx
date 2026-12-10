import { QueryClientProvider } from "@tanstack/react-query";
import { RouterProvider } from "@tanstack/react-router";
import { adminQueryClient } from "./lib/queryClient";
import { adminRouter } from "./lib/router";

export function App() {
  return (
    <QueryClientProvider client={adminQueryClient}>
      <RouterProvider router={adminRouter} />
    </QueryClientProvider>
  );
}

export default App;
