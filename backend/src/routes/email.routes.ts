import { Router } from "express";
import {
  getEmailConfigurationHandler,
  googleAuthorizeHandler,
  googleCallbackHandler,
  googleDisconnectHandler,
  inboundEmailHandler,

  saveSmtpSettingsHandler,
  sendTestEmailHandler,
  testEmailProviderHandler,
  updateNotificationPreferencesHandler,
} from "../controllers/email.controller.js";
import { authenticate } from "../middleware/authenticate.js";

export interface EmailRouterOptions {
  jwtSecret: string;
}

export function createEmailRouter({ jwtSecret }: EmailRouterOptions): Router {
  const router = Router();

  // Public OAuth callback: Google redirects the browser here without a Bearer
  // token. The signed, short-lived state proves the tenant and stops CSRF.
  router.get("/google/callback", googleCallbackHandler);

  // Public inbound webhook: a shared secret proves the provider. It has no
  // tenant identity of its own; the recipient mailbox resolves the tenant.
  router.post("/inbound", inboundEmailHandler);

  // Everything else requires a verified access token.
  router.use(authenticate(jwtSecret));

  router.get("/config", getEmailConfigurationHandler);

  router.patch("/notifications", updateNotificationPreferencesHandler);
  router.patch("/smtp", saveSmtpSettingsHandler);
  router.post("/test-connection", testEmailProviderHandler);
  router.post("/test", sendTestEmailHandler);
  router.get("/google/authorize", googleAuthorizeHandler);
  router.post("/google/disconnect", googleDisconnectHandler);

  return router;
}
