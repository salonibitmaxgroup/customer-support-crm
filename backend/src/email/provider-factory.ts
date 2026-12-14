import { google } from "googleapis";
import { EMAIL_PROVIDER, EmailConfigurationModel } from "@crm/database";
import { decryptSecret } from "../lib/encryption.js";
import { GoogleGmailProvider, type GmailSender } from "./google-provider.js";
import { RelayEmailProvider, type RelayFetch, type SmtpRelaySettings } from "./relay-provider.js";
import { SmtpEmailProvider } from "./smtp-provider.js";
import type { EmailProvider } from "./types.js";

export interface SmtpEnvironmentSettings {
  host: string;
  port: number;
  secure: boolean;
  requireTLS: boolean;
  user?: string;
  password?: string;
  fromEmail: string;
  fromName?: string;
  connectionTimeout?: number;
  greetingTimeout?: number;
  socketTimeout?: number;
}

export interface EmailEnvironment {
  encryptionKey?: string;
  googleClientId?: string;
  googleClientSecret?: string;
  googleRedirectUri?: string;
  smtp?: SmtpEnvironmentSettings;
  /** When set, delivery goes through the protected Vercel SMTP relay. */
  smtpRelay?: SmtpRelaySettings;
}

export interface EmailProviderBundle {
  provider: EmailProvider;
  fromEmail: string;
  fromName?: string;
  source: "ENVIRONMENT" | "TENANT";
}

export interface ProviderFactories {
  smtp?: ConstructorParameters<typeof SmtpEmailProvider>[1];
  gmailSender?: (refreshToken: string) => GmailSender;
  relay?: RelayFetch;
}

type ConfigFilter = Parameters<typeof EmailConfigurationModel.findOne>[0];

const asConfigFilter = (filter: Record<string, unknown>): ConfigFilter =>
  filter as unknown as ConfigFilter;

const createGmailSenderFactory =
  (clientId: string, clientSecret: string, redirectUri: string) =>
  (refreshToken: string): GmailSender => {
    const oauth = new google.auth.OAuth2(clientId, clientSecret, redirectUri);
    oauth.setCredentials({ refresh_token: refreshToken });
    const gmail = google.gmail({ version: "v1", auth: oauth });
    return {
      getProfileEmail: async () => {
        const userinfo = await google.oauth2({ version: "v2", auth: oauth }).userinfo.get();
        return userinfo.data.email ?? undefined;
      },
      sendRaw: async (raw: string) => {
        await gmail.users.messages.send({ userId: "me", requestBody: { raw } });
      },
    };
  };

/**
 * Build the email provider for one request.
 *
 * Environment SMTP always wins: a tenant can never override the server's
 * SMTP settings. A tenant-connected Google account is kept as a backward
 * compatible fallback when no environment SMTP is configured.
 */
export async function createEmailProvider(
  env: EmailEnvironment,
  tenantId?: string,
  factories: ProviderFactories = {},
): Promise<EmailProviderBundle | null> {
  // A configured relay takes priority: on Render Free, direct SMTP egress is
  // blocked, but the existing delivery flow and provider contract stay intact.
  if (env.smtpRelay !== undefined) {
    const relay = env.smtpRelay;
    return {
      provider: new RelayEmailProvider(relay, factories.relay),
      fromEmail: relay.fromEmail ?? "",
      ...(relay.fromName === undefined ? {} : { fromName: relay.fromName }),
      source: "ENVIRONMENT",
    };
  }

  if (env.smtp !== undefined) {
    const smtp = env.smtp;
    return {
      provider: new SmtpEmailProvider(
        {
          host: smtp.host,
          port: smtp.port,
          secure: smtp.secure,
          requireTLS: smtp.requireTLS,
          ...(smtp.user === undefined ? {} : { user: smtp.user }),
          ...(smtp.password === undefined ? {} : { password: smtp.password }),
          fromEmail: smtp.fromEmail,
          ...(smtp.fromName === undefined ? {} : { fromName: smtp.fromName }),
          ...(smtp.connectionTimeout === undefined
            ? {}
            : { connectionTimeout: smtp.connectionTimeout }),
          ...(smtp.greetingTimeout === undefined
            ? {}
            : { greetingTimeout: smtp.greetingTimeout }),
          ...(smtp.socketTimeout === undefined ? {} : { socketTimeout: smtp.socketTimeout }),
        },
        factories.smtp,
      ),
      fromEmail: smtp.fromEmail,
      ...(smtp.fromName === undefined ? {} : { fromName: smtp.fromName }),
      source: "ENVIRONMENT",
    };
  }

  if (tenantId === undefined) return null;

  const config = await EmailConfigurationModel.findOne(asConfigFilter({ tenantId }));

  // A tenant-configured SMTP mailbox is used when the server has no SMTP.
  if (config?.provider === EMAIL_PROVIDER.SMTP && config.smtp !== undefined) {
    const smtp = config.smtp;
    let password: string | undefined;
    if (smtp.passwordEncrypted !== undefined) {
      // Without the key the stored password cannot be used.
      if (!env.encryptionKey) return null;
      password = decryptSecret(smtp.passwordEncrypted, env.encryptionKey);
    }
    return {
      provider: new SmtpEmailProvider(
        {
          host: smtp.host,
          port: smtp.port,
          secure: smtp.secure,
          requireTLS: smtp.requireTLS,
          ...(smtp.user === undefined ? {} : { user: smtp.user }),
          ...(password === undefined ? {} : { password }),
          fromEmail: smtp.fromEmail,
          ...(smtp.fromName === undefined ? {} : { fromName: smtp.fromName }),
        },
        factories.smtp,
      ),
      fromEmail: smtp.fromEmail,
      ...(smtp.fromName === undefined ? {} : { fromName: smtp.fromName }),
      source: "TENANT",
    };
  }

  // Backward compatibility: a tenant-connected Google account.
  const googleConfig = config?.google;
  if (
    config?.provider !== EMAIL_PROVIDER.GOOGLE ||
    !googleConfig?.refreshTokenEncrypted ||
    !googleConfig.email ||
    !env.encryptionKey ||
    !env.googleClientId ||
    !env.googleClientSecret ||
    !env.googleRedirectUri
  ) {
    return null;
  }

  const refreshToken = decryptSecret(googleConfig.refreshTokenEncrypted, env.encryptionKey);
  const createSender =
    factories.gmailSender ??
    createGmailSenderFactory(env.googleClientId, env.googleClientSecret, env.googleRedirectUri);

  return {
    provider: new GoogleGmailProvider(
      { refreshToken, fromEmail: googleConfig.email },
      createSender,
    ),
    fromEmail: googleConfig.email,
    source: "TENANT",
  };
}
