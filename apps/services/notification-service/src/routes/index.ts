import { Router } from "express";
import { exampleRouter } from "../modules/example/example.routes.js";

export const apiRouter = Router();

apiRouter.use("/api/v1/notification", exampleRouter);
