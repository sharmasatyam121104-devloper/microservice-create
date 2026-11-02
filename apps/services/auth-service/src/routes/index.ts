import { Router } from "express";
import { authRouter } from "../modules/auth/auth.routes.js";

export const apiRouter = Router();

apiRouter.use("/api/v1/auth", authRouter);
