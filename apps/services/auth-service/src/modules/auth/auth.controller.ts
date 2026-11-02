import type { Request, Response } from "express";
import type { ApiSuccessResponse } from "@microservice-scapfold/shared-types";
import { getAuthServiceStatus } from "./auth.service.js";
import type { AuthServiceStatus } from "./auth.types.js";

export function getStatus(_request: Request, response: Response): void {
  const status = getAuthServiceStatus();
  const body: ApiSuccessResponse<AuthServiceStatus> = { data: status };

  response.status(200).json(body);
}
