import { Router } from "express";
import { createUser, getUserById, listUsers } from "./user.controller.js";

export const userRouter = Router();

userRouter.post("/", createUser);
userRouter.get("/", listUsers);
userRouter.get("/:id", getUserById);
