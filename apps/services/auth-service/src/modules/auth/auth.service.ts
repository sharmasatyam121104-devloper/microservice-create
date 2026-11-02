import { serviceName } from "../../config/env.js";
import type { AuthServiceStatus } from "./auth.types.js";

export function getAuthServiceStatus(): AuthServiceStatus {
  return {
    service: serviceName,
    status: "ready",
    message:
      "The auth service foundation is running. Add registration, login, token, and session modules here.",
  };
}
