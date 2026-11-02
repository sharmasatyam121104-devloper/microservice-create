import { Router } from "express";
import { createExampleItem, getExampleItemById, listExampleItems } from "./example.controller.js";

export const exampleRouter = Router();

exampleRouter.post("/items", createExampleItem);
exampleRouter.get("/items", listExampleItems);
exampleRouter.get("/items/:id", getExampleItemById);
