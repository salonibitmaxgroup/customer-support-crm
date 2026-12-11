import { Router } from "express";
import {
  createAgentHandler,
  deleteAgentHandler,
  getAgentHandler,
  listAgentsHandler,
  updateAgentHandler,
} from "../controllers/agent.controller.js";
import { authenticate } from "../middleware/authenticate.js";

export interface AgentRouterOptions {
  jwtSecret: string;
}

export function createAgentRouter({ jwtSecret }: AgentRouterOptions): Router {
  const router = Router();

  // Every agent endpoint requires a verified access token.
  router.use(authenticate(jwtSecret));

  router.get("/", listAgentsHandler);
  router.post("/", createAgentHandler);
  router.get("/:id", getAgentHandler);
  router.patch("/:id", updateAgentHandler);
  router.delete("/:id", deleteAgentHandler);

  return router;
}
