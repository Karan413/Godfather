import { z } from "zod";

const envSchema = z.object({
  DATABASE_URL: z.string().min(1),
  PORT: z.coerce.number().default(3000),

  // Single shared login for Phase 0. Auth is skipped entirely when unset (local dev).
  AUTH_PASSWORD: z.string().optional(),
  AUTH_SECRET: z.string().default("dev-secret-change-me"),

  // WhatsApp Cloud API — when unset, the stub transport logs instead of sending.
  WA_ACCESS_TOKEN: z.string().optional(),
  WA_PHONE_NUMBER_ID: z.string().optional(),

  // Meta app (leadgen webhooks + lead retrieval)
  META_APP_SECRET: z.string().optional(),
  META_VERIFY_TOKEN: z.string().default("godfather-verify"),
  META_PAGE_ACCESS_TOKEN: z.string().optional(),

  // Claude API (email parsing; bot in Phase 1)
  ANTHROPIC_API_KEY: z.string().optional(),

  // Shared secret in the Postmark/Resend inbound webhook URL (?key=...)
  INBOUND_EMAIL_KEY: z.string().optional(),
});

export const config = envSchema.parse(process.env);

export const GRAPH_API = "https://graph.facebook.com/v21.0";
