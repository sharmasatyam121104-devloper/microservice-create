import { Router } from "express";
import { getStatus } from "./auth.controller.js";

export const authRouter = Router();

authRouter.get("/status", getStatus);
