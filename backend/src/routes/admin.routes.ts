import { Router, type RequestHandler } from "express";
import {
  addTeamMemberHandler,
  createAdminUserHandler,
  createTeamHandler,
  getAdminOverviewHandler,
  getAdminReportsHandler,
  getAdminUserHandler,
  getMailboxHandler,
  getRoleOverviewHandler,
  getRoutingHandler,
  getTeamHandler,
  listAdminTicketsHandler,
  listAdminUsersHandler,
  listTeamsHandler,
  removeTeamMemberHandler,
  resetUserPasswordHandler,
  testMailboxHandler,
  unassignTicketHandler,
  updateAdminUserHandler,
  updateMailboxHandler,
  updateRoutingHandler,
  updateTeamHandler,
} from "../controllers/admin.controller.js";
import { authenticate } from "../middleware/authenticate.js";

export interface AdminRouterOptions {
  jwtSecret: string;
  /** Optional limiter for the sensitive password-reset action. */
  passwordResetLimiter?: RequestHandler;
}

/**
 * Tenant administration API. Every handler resolves the tenant from the
 * authenticated server context and the services enforce the ADMIN role.
 */
export function createAdminRouter({
  jwtSecret,
  passwordResetLimiter,
}: AdminRouterOptions): Router {
  const router = Router();
  router.use(authenticate(jwtSecret));

  router.get("/overview", getAdminOverviewHandler);
  router.get("/reports", getAdminReportsHandler);
  router.get("/roles", getRoleOverviewHandler);

  router.get("/users", listAdminUsersHandler);
  router.post("/users", createAdminUserHandler);
  router.get("/users/:id", getAdminUserHandler);
  router.patch("/users/:id", updateAdminUserHandler);
  router.post(
    "/users/:id/password",
    ...(passwordResetLimiter ? [passwordResetLimiter] : []),
    resetUserPasswordHandler,
  );

  router.get("/teams", listTeamsHandler);
  router.post("/teams", createTeamHandler);
  router.get("/teams/:id", getTeamHandler);
  router.patch("/teams/:id", updateTeamHandler);
  router.post("/teams/:id/members", addTeamMemberHandler);
  router.delete("/teams/:id/members/:agentId", removeTeamMemberHandler);

  router.get("/mailboxes", getMailboxHandler);
  router.patch("/mailboxes", updateMailboxHandler);
  router.post("/mailboxes/test", testMailboxHandler);

  router.get("/routing", getRoutingHandler);
  router.put("/routing", updateRoutingHandler);

  router.get("/tickets", listAdminTicketsHandler);
  router.patch("/tickets/:id/unassign", unassignTicketHandler);

  return router;
}

