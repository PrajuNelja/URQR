import { setupWorker } from "msw/browser";
import { adminMockHandlers } from "./handlers";

export const worker = setupWorker(...adminMockHandlers);
