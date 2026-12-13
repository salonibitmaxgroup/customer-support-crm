import { google } from "googleapis";
import type { TenantUserContext } from "@crm/auth";
import type {
  AdminMailboxResponse,
  EmailConfigurationStatus,
  EmailOperationResult,
  GoogleAuthorizationResponse,
  UpdateNotificationPreferencesInput,
} from "@crm/contracts";
import {
  ACTIVITY_ACTION,
  ACTIVITY_ENTITY_TYPE,
  EMAIL_PROVIDER,
  EmailConfigurationModel,
} from "@crm/database";
import { HttpError } from "../lib/http-error.js";
import { encryptSecret, maskValue } from "../lib/encryption.js";
import { createOAuthState, verifyOAuthState } from "../lib/oauth-state.js";
import {
  createEmailProvider,
  type EmailEnvironment,
  type ProviderFactories,
} from "../email/provider-factory.js";
import { renderTestEmail } from "../email/templates.js";
import type { SmtpConfigurationBody } from "../lib/email-validation.js";
import { recordActivity } from "./activity.service.js";
import { publishDirectoryChanged } from "../realtime/publisher.js";

export interface EmailSettingsEnvironment extends EmailEnvironment {
  webUrl: string;
  stateSecret?: string;
  /** Names (never values) of SMTP variables that are missing. */
  missingSmtpVariables?: string[];
}

type ConfigFilter = Parameters<typeof EmailConfigurationModel.findOne>[0];

const asConfigFilter = (filter: Record<string, unknown>): ConfigFilter =>
  filter as unknown as ConfigFilter;

const requireAdmin = (actor: TenantUserContext): void => {
  if (actor.role !== "ADMIN") {
    throw new HttpError(403, "FORBIDDEN", "Only an admin can manage email settings");
  }
};


const googleMissing = (): HttpError =>
  new HttpError(400, "GOOGLE_NOT_CONFIGURED", "Google OAuth is not configured on the server");

const notConfigured = (): HttpError =>
  new HttpError(400, "EMAIL_NOT_CONFIGURED", "Email is not configured yet");

const defaultNotifications = () => ({
  ticketCreated: true,
  ticketAssigned: true,
  publicReply: true,
  statusChanged: true,
  priorityChanged: true,
});

export async function getEmailConfigurationStatus(
  actor: TenantUserContext,
  env: EmailSettingsEnvironment,
): Promise<EmailConfigurationStatus> {
  requireAdmin(actor);

  const config = await EmailConfigurationModel.findOne(
    asConfigFilter({ tenantId: actor.tenantId }),
  );
  const notifications = config?.notifications;
  // Environment SMTP wins. Otherwise a tenant SMTP mailbox saved by an admin
  // is used. Only masked, non-secret fields ever leave this function.
  const environmentSmtp = env.smtp;
  const tenantSmtp = config?.smtp;
  const missingVariables =
    environmentSmtp === undefined && tenantSmtp === undefined
      ? env.missingSmtpVariables
      : undefined;

  const smtp: NonNullable<EmailConfigurationStatus["smtp"]> =
    environmentSmtp !== undefined
      ? {
          configured: true,
          source: "ENVIRONMENT",
          host: environmentSmtp.host,
          port: environmentSmtp.port,
          secure: environmentSmtp.secure,
          requireTLS: environmentSmtp.requireTLS,
          ...(environmentSmtp.user === undefined
            ? {}
            : { user: maskValue(environmentSmtp.user) }),
          fromEmail: environmentSmtp.fromEmail,
          ...(environmentSmtp.fromName === undefined
            ? {}
            : { fromName: environmentSmtp.fromName }),
          hasPassword: environmentSmtp.password !== undefined,
          ...(missingVariables === undefined || missingVariables.length === 0
            ? {}
            : { missingVariables }),
        }
      : tenantSmtp !== undefined
        ? {
            configured: true,
            source: "TENANT",
            host: tenantSmtp.host,
            port: tenantSmtp.port,
            secure: tenantSmtp.secure,
            requireTLS: tenantSmtp.requireTLS,
            ...(tenantSmtp.user === undefined ? {} : { user: maskValue(tenantSmtp.user) }),
            fromEmail: tenantSmtp.fromEmail,
            ...(tenantSmtp.fromName === undefined ? {} : { fromName: tenantSmtp.fromName }),
            hasPassword: tenantSmtp.passwordEncrypted !== undefined,
          }
        : {
            configured: false,
            source: "ENVIRONMENT",
            port: 587,
            secure: false,
            requireTLS: true,
            hasPassword: false,
            ...(missingVariables === undefined || missingVariables.length === 0
              ? {}
              : { missingVariables }),
          };

  return {
    provider:
      environmentSmtp === undefined
        ? config?.provider ?? EMAIL_PROVIDER.SMTP
        : EMAIL_PROVIDER.SMTP,
    smtp,
    google: {
      configured: Boolean(
        env.googleClientId &&
          env.googleClientSecret &&
          env.googleRedirectUri &&
          env.stateSecret,
      ),
      connected: Boolean(config?.google?.refreshTokenEncrypted && config?.google?.email),
      ...(config?.google?.email === undefined ? {} : { email: config.google.email }),
      ...(config?.google?.connectedAt === undefined
        ? {}
        : { connectedAt: config.google.connectedAt.toISOString() }),
    },
    notifications: {
      ticketCreated: notifications?.ticketCreated ?? true,
      ticketAssigned: notifications?.ticketAssigned ?? true,
      publicReply: notifications?.publicReply ?? true,
      statusChanged: notifications?.statusChanged ?? true,
      priorityChanged: notifications?.priorityChanged ?? true,
    },
    enabled: config?.enabled ?? true,
    encryptionConfigured: Boolean(env.encryptionKey),
  };
}


export async function updateNotificationPreferences(
  actor: TenantUserContext,
  input: UpdateNotificationPreferencesInput,
  env: EmailSettingsEnvironment,
): Promise<EmailConfigurationStatus> {
  requireAdmin(actor);

  const config = await EmailConfigurationModel.findOne(
    asConfigFilter({ tenantId: actor.tenantId }),
  );

  if (config) {
    Object.assign(config.notifications, input);
    await config.save();
  } else {
    await EmailConfigurationModel.create({
      tenantId: actor.tenantId,
      notifications: { ...defaultNotifications(), ...input },
    });
  }

  publishDirectoryChanged(actor.tenantId, "email", "updated");
  return getEmailConfigurationStatus(actor, env);
}

/** Save a tenant SMTP mailbox. The password is encrypted and never returned. */
export async function saveSmtpConfiguration(
  actor: TenantUserContext,
  input: SmtpConfigurationBody,
  env: EmailSettingsEnvironment,
): Promise<EmailConfigurationStatus> {
  requireAdmin(actor);
  if (env.smtp !== undefined) {
    throw new HttpError(
      409,
      "SMTP_MANAGED",
      "SMTP is configured by the server environment and cannot be changed here",
    );
  }
  if (input.password !== undefined && !env.encryptionKey) {
    throw new HttpError(
      400,
      "ENCRYPTION_NOT_CONFIGURED",
      "EMAIL_ENCRYPTION_KEY is required to store SMTP credentials",
    );
  }

  let config = await EmailConfigurationModel.findOne(
    asConfigFilter({ tenantId: actor.tenantId }),
  );
  const passwordEncrypted =
    input.password === undefined
      ? config?.smtp?.passwordEncrypted
      : encryptSecret(input.password, env.encryptionKey as string);
  const smtp = {
    host: input.host,
    port: input.port,
    secure: input.secure,
    requireTLS: input.requireTLS ?? true,
    ...(input.user === undefined ? {} : { user: input.user }),
    ...(passwordEncrypted === undefined ? {} : { passwordEncrypted }),
    fromEmail: input.fromEmail,
    ...(input.fromName === undefined ? {} : { fromName: input.fromName }),
  };

  if (config) {
    config.provider = EMAIL_PROVIDER.SMTP;
    config.set("smtp", smtp);
    await config.save();
  } else {
    config = await EmailConfigurationModel.create({
      tenantId: actor.tenantId,
      provider: EMAIL_PROVIDER.SMTP,
      smtp,
      notifications: defaultNotifications(),
      enabled: true,
    });
  }

  await recordActivity({
    actor,
    entityType: ACTIVITY_ENTITY_TYPE.SETTINGS,
    entityId: config._id,
    action: ACTIVITY_ACTION.MAILBOX_UPDATED,
    description: "SMTP settings updated",
  });
  publishDirectoryChanged(actor.tenantId, "email", "updated");

  return getEmailConfigurationStatus(actor, env);
}

export async function createGoogleAuthorizationUrl(
  actor: TenantUserContext,
  env: EmailSettingsEnvironment,
): Promise<GoogleAuthorizationResponse> {
  requireAdmin(actor);
  if (
    !env.googleClientId ||
    !env.googleClientSecret ||
    !env.googleRedirectUri ||
    !env.stateSecret
  ) {
    throw googleMissing();
  }

  const oauth = new google.auth.OAuth2(
    env.googleClientId,
    env.googleClientSecret,
    env.googleRedirectUri,
  );
  const state = createOAuthState(
    { tenantId: actor.tenantId, userId: actor.userId },
    env.stateSecret,
  );

  return {
    authorizationUrl: oauth.generateAuthUrl({
      access_type: "offline",
      prompt: "consent",
      // Send mail, plus the account address shown in settings.
      scope: [
        "https://www.googleapis.com/auth/gmail.send",
        "https://www.googleapis.com/auth/userinfo.email",
      ],
      state,
    }),
  };
}

/**
 * Public OAuth callback. The signed state is the only identity evidence, so
 * the tenant is never taken from the query string directly.
 */
export async function handleGoogleCallback(
  params: { code?: string; state?: string; error?: string },
  env: EmailSettingsEnvironment,
): Promise<string> {
  const base = env.webUrl + "/settings/email";
  if (params.error !== undefined) return base + "?google=denied";
  if (!env.stateSecret) throw googleMissing();

  const state = params.state === undefined ? null : verifyOAuthState(params.state, env.stateSecret);
  if (!state) {
    throw new HttpError(400, "INVALID_STATE", "The Google sign-in request is invalid or expired");
  }
  if (params.code === undefined) return base + "?google=error";
  if (
    !env.googleClientId ||
    !env.googleClientSecret ||
    !env.googleRedirectUri ||
    !env.encryptionKey
  ) {
    return base + "?google=error";
  }

  const oauth = new google.auth.OAuth2(
    env.googleClientId,
    env.googleClientSecret,
    env.googleRedirectUri,
  );
  const { tokens } = await oauth.getToken(params.code);
  if (!tokens.refresh_token) return base + "?google=error";

  oauth.setCredentials(tokens);
  // gmail.send alone cannot read the Gmail profile, so ask the userinfo
  // endpoint covered by the email scope instead.
  const userinfo = await google.oauth2({ version: "v2", auth: oauth }).userinfo.get();
  const email = userinfo.data.email;
  if (!email) return base + "?google=error";

  const refreshTokenEncrypted = encryptSecret(tokens.refresh_token, env.encryptionKey);
  const config = await EmailConfigurationModel.findOne(
    asConfigFilter({ tenantId: state.tenantId }),
  );
  const googleConfig = { refreshTokenEncrypted, email, connectedAt: new Date() };

  if (config) {
    config.provider = EMAIL_PROVIDER.GOOGLE;
    config.google = googleConfig;
    await config.save();
  } else {
    await EmailConfigurationModel.create({
      tenantId: state.tenantId,
      provider: EMAIL_PROVIDER.GOOGLE,
      google: googleConfig,
      notifications: defaultNotifications(),
    });
  }

  publishDirectoryChanged(state.tenantId, "email", "updated");
  return base + "?google=connected";
}

export async function disconnectGoogle(
  actor: TenantUserContext,
  env: EmailSettingsEnvironment,
): Promise<EmailConfigurationStatus> {
  requireAdmin(actor);

  const config = await EmailConfigurationModel.findOne(
    asConfigFilter({ tenantId: actor.tenantId }),
  );
  if (config) {
    config.set("google", undefined);
    if (config.provider === EMAIL_PROVIDER.GOOGLE) config.provider = EMAIL_PROVIDER.SMTP;
    await config.save();
  }

  publishDirectoryChanged(actor.tenantId, "email", "updated");
  return getEmailConfigurationStatus(actor, env);
}

export async function testEmailProvider(
  actor: TenantUserContext,
  env: EmailSettingsEnvironment,
  factories: ProviderFactories = {},
): Promise<EmailOperationResult> {
  requireAdmin(actor);

  const bundle = await createEmailProvider(env, actor.tenantId, factories);
  if (!bundle) throw notConfigured();

  const status = await bundle.provider.verify();
  return { ok: status.ok, message: status.message };
}

export async function sendTestEmail(
  actor: TenantUserContext,
  recipientEmail: string,
  env: EmailSettingsEnvironment,
  factories: ProviderFactories = {},
): Promise<EmailOperationResult> {
  requireAdmin(actor);

  const bundle = await createEmailProvider(env, actor.tenantId, factories);
  if (!bundle) throw notConfigured();

  const email = renderTestEmail("there", bundle.provider.name, env.webUrl + "/settings/email");
  const result = await bundle.provider.send({
    to: recipientEmail,
    subject: email.subject,
    html: email.html,
    text: email.text,
  });

  if (!result.ok) {
    return { ok: false, message: result.error ?? "The test email could not be sent" };
  }

  const acceptedCount = result.accepted?.length ?? 0;
  const rejectedCount = result.rejected?.length ?? 0;

  return {
    // SMTP acceptance only: this is not confirmed inbox delivery.
    ok: acceptedCount > 0,
    message:
      acceptedCount > 0
        ? "Message accepted by the SMTP server for " +
          acceptedCount +
          " recipient(s). Final inbox delivery is not confirmed."
        : "The SMTP server did not accept the recipient.",
    ...(result.messageId === undefined ? {} : { messageId: result.messageId }),
    acceptedCount,
    rejectedCount,
    ...(result.rejected === undefined || result.rejected.length === 0
      ? {}
      : { rejectedRecipients: result.rejected }),
    ...(result.responseCode === undefined ? {} : { responseCode: result.responseCode }),
  };
}





/** Admin mailbox overview. Secrets never leave the model. */
export async function getAdminMailbox(
  actor: TenantUserContext,
  env: EmailSettingsEnvironment,
): Promise<AdminMailboxResponse> {
  requireAdmin(actor);
  const config = await EmailConfigurationModel.findOne(
    asConfigFilter({ tenantId: actor.tenantId }),
  );
  return {
    enabled: config?.enabled ?? true,
    config: await getEmailConfigurationStatus(actor, env),
  };
}

/** Pause or resume outbound email without deleting the configuration. */
export async function setMailboxEnabled(
  actor: TenantUserContext,
  enabled: boolean,
  env: EmailSettingsEnvironment,
): Promise<AdminMailboxResponse> {
  requireAdmin(actor);
  let config = await EmailConfigurationModel.findOne(
    asConfigFilter({ tenantId: actor.tenantId }),
  );
  if (config) {
    config.enabled = enabled;
    await config.save();
  } else {
    config = await EmailConfigurationModel.create({
      tenantId: actor.tenantId,
      enabled,
      notifications: defaultNotifications(),
    });
  }

  await recordActivity({
    actor,
    entityType: ACTIVITY_ENTITY_TYPE.SETTINGS,
    entityId: config._id,
    action: ACTIVITY_ACTION.MAILBOX_UPDATED,
    description: enabled ? "Mailbox enabled" : "Mailbox disabled",
  });
  publishDirectoryChanged(actor.tenantId, "mailbox", enabled ? "activated" : "deactivated");

  return getAdminMailbox(actor, env);
}

