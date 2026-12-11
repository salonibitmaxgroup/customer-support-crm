import type { RequestHandler } from "express";
import { getEmailSettingsEnvironment } from "../email/email-environment.js";
import { HttpError } from "../lib/http-error.js";
import { requireTenantContext } from "../lib/tenant-context.js";
import {
  notificationPreferencesSchema,
  smtpConfigurationSchema,
  testEmailSchema,
} from "../lib/email-validation.js";
import { parseBody } from "../lib/validation.js";
import {
  createGoogleAuthorizationUrl,
  disconnectGoogle,
  getEmailConfigurationStatus,
  handleGoogleCallback,
  saveSmtpConfiguration,
  sendTestEmail,
  testEmailProvider,
  updateNotificationPreferences,
} from "../services/email-config.service.js";

const firstQueryValue = (value: unknown): string | undefined =>
  typeof value === "string" ? value : undefined;

/** GET /api/email/config */
export const getEmailConfigurationHandler: RequestHandler = async (req, res) => {
  const actor = requireTenantContext(req);
  res.status(200).json(await getEmailConfigurationStatus(actor, getEmailSettingsEnvironment()));
};


/** PATCH /api/email/notifications */
export const updateNotificationPreferencesHandler: RequestHandler = async (req, res) => {
  const actor = requireTenantContext(req);
  const input = parseBody(notificationPreferencesSchema, req.body);
  res
    .status(200)
    .json(await updateNotificationPreferences(actor, input, getEmailSettingsEnvironment()));
};

/** PATCH /api/email/smtp */
export const saveSmtpSettingsHandler: RequestHandler = async (req, res) => {
  const actor = requireTenantContext(req);
  const input = parseBody(smtpConfigurationSchema, req.body);
  res
    .status(200)
    .json(await saveSmtpConfiguration(actor, input, getEmailSettingsEnvironment()));
};

/** POST /api/email/test-connection */
export const testEmailProviderHandler: RequestHandler = async (req, res) => {
  const actor = requireTenantContext(req);
  res.status(200).json(await testEmailProvider(actor, getEmailSettingsEnvironment()));
};

/** POST /api/email/test */
export const sendTestEmailHandler: RequestHandler = async (req, res) => {
  const actor = requireTenantContext(req);
  const input = parseBody(testEmailSchema, req.body ?? {});
  const recipient = input.to ?? req.authUser?.email;
  if (!recipient) {
    throw new HttpError(400, "VALIDATION_ERROR", "A recipient email is required");
  }
  res
    .status(200)
    .json(await sendTestEmail(actor, recipient, getEmailSettingsEnvironment()));
};

/** GET /api/email/google/authorize */
export const googleAuthorizeHandler: RequestHandler = async (req, res) => {
  const actor = requireTenantContext(req);
  res
    .status(200)
    .json(await createGoogleAuthorizationUrl(actor, getEmailSettingsEnvironment()));
};

/** GET /api/email/google/callback (public, protected by signed state) */
export const googleCallbackHandler: RequestHandler = async (req, res) => {
  const environment = getEmailSettingsEnvironment();
  try {
    const redirectUrl = await handleGoogleCallback(
      {
        code: firstQueryValue(req.query.code),
        state: firstQueryValue(req.query.state),
        error: firstQueryValue(req.query.error),
      },
      environment,
    );
    res.redirect(redirectUrl);
  } catch {
    // Never echo OAuth details back to the browser.
    res.redirect(environment.webUrl + "/settings/email?google=error");
  }
};

/** POST /api/email/google/disconnect */
export const googleDisconnectHandler: RequestHandler = async (req, res) => {
  const actor = requireTenantContext(req);
  res.status(200).json(await disconnectGoogle(actor, getEmailSettingsEnvironment()));
};

