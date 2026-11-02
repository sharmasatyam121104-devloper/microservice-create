import { Router } from "express";
import { userRouter } from "../modules/user/user.routes.js";

export const apiRouter = Router();

apiRouter.use("/api/v1/users", userRouter);
