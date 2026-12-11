import { Router } from "express";
import {
  createLoginHandler,
  createMeHandler,
  createRefreshHandler,
  createSocketTokenHandler,
} from "../controllers/auth.controller.js";
import { authenticate } from "../middleware/authenticate.js";

export interface AuthRouterOptions {
  jwtSecret: string;
}

export function createAuthRouter({ jwtSecret }: AuthRouterOptions): Router {
  const router = Router();

  router.post("/login", createLoginHandler(jwtSecret));
  router.post("/refresh", createRefreshHandler(jwtSecret));
  router.get("/me", authenticate(jwtSecret), createMeHandler());
  router.post("/socket-token", authenticate(jwtSecret), createSocketTokenHandler(jwtSecret));

  return router;
}

