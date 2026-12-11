import { Router } from "express";
import {
  createCustomerHandler,
  deleteCustomerHandler,
  getCustomerHandler,
  listCustomersHandler,
  updateCustomerHandler,
} from "../controllers/customer.controller.js";
import { authenticate } from "../middleware/authenticate.js";

export interface CustomerRouterOptions {
  jwtSecret: string;
}

export function createCustomerRouter({ jwtSecret }: CustomerRouterOptions): Router {
  const router = Router();

  // Every customer endpoint requires a verified access token.
  router.use(authenticate(jwtSecret));

  router.get("/", listCustomersHandler);
  router.post("/", createCustomerHandler);
  router.get("/:id", getCustomerHandler);
  router.patch("/:id", updateCustomerHandler);
  router.delete("/:id", deleteCustomerHandler);

  return router;
}
