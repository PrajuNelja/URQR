import { RouterProvider } from "@tanstack/react-router";
import {
  createCustomerRouter,
  defaultCustomerRouter,
} from "./lib/router";

export function AppRouter({
  router = defaultCustomerRouter,
}: {
  router?: ReturnType<typeof createCustomerRouter>;
}) {
  return <RouterProvider router={router} />;
}

export default AppRouter;
