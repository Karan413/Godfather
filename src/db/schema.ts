import {
  boolean,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
} from "drizzle-orm/pg-core";

// Statuses live in src/domain/leadStateMachine.ts (single source of truth).
// Columns stay `text` so the funnel can evolve without enum migrations.

export const users = pgTable("users", {
  id: text("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  name: text("name").notNull(),
  email: text("email").notNull().unique(),
  phone: text("phone"),
  role: text("role").notNull().default("sales"), // founder | sales | viewer
  passwordHash: text("password_hash"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const projects = pgTable("projects", {
  id: text("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  name: text("name").notNull(),
  slug: text("slug").notNull().unique(),
  developerName: text("developer_name"),
  locality: text("locality"),
  city: text("city"),
  reraNumber: text("rera_number"),
  possessionDate: text("possession_date"),
  status: text("status").notNull().default("active"), // active | paused | completed
  commissionPct: text("commission_pct"),
  mandateType: text("mandate_type"), // sole | co
  // Curated, human-approved facts — the ONLY thing AI features may quote from.
  knowledge: jsonb("knowledge").$type<Record<string, unknown>>().default({}),
  amenities: jsonb("amenities").$type<string[]>().default([]),
  usps: jsonb("usps").$type<string[]>().default([]),
  brandKit: jsonb("brand_kit").$type<Record<string, unknown>>().default({}),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const unitTypes = pgTable("unit_types", {
  id: text("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  projectId: text("project_id").notNull().references(() => projects.id),
  label: text("label").notNull(), // e.g. "2BHK-A"
  carpetAreaSqft: integer("carpet_area_sqft"),
  priceMin: integer("price_min"),
  priceMax: integer("price_max"),
  floorPlanUrl: text("floor_plan_url"),
  countTotal: integer("count_total"),
});

export const documents = pgTable("documents", {
  id: text("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  projectId: text("project_id").notNull().references(() => projects.id),
  kind: text("kind").notNull(), // brochure | floor_plan | image | price_list
  url: text("url").notNull(), // R2 key or external URL
  parsedText: text("parsed_text"),
  parsedAt: timestamp("parsed_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const campaigns = pgTable("campaigns", {
  id: text("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  projectId: text("project_id").notNull().references(() => projects.id),
  channel: text("channel").notNull(), // meta | portal_99acres | portal_magicbricks | portal_housing | local | other
  name: text("name").notNull(),
  status: text("status").notNull().default("draft"), // draft | live | paused | ended
  budgetTotal: integer("budget_total"),
  budgetDaily: integer("budget_daily"),
  externalId: text("external_id"), // Meta campaign id
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const leads = pgTable(
  "leads",
  {
    id: text("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
    projectId: text("project_id").notNull().references(() => projects.id),
    phone: text("phone").notNull(), // normalized E.164, e.g. +91XXXXXXXXXX
    name: text("name"),
    email: text("email"),
    language: text("language"), // hi | en | hinglish
    source: text("source").notNull(), // meta | portal_99acres | portal_magicbricks | portal_housing | csv | manual | email | walk_in | referral
    sourceCampaignId: text("source_campaign_id").references(() => campaigns.id),
    sourceMeta: jsonb("source_meta").$type<Record<string, unknown>>().default({}),
    status: text("status").notNull().default("new"),
    score: integer("score"),
    qualification: jsonb("qualification").$type<Record<string, unknown>>().default({}),
    assignedTo: text("assigned_to").references(() => users.id),
    optInWhatsapp: boolean("opt_in_whatsapp").notNull().default(true),
    optInAt: timestamp("opt_in_at", { withTimezone: true }),
    optedOut: boolean("opted_out").notNull().default(false),
    nextFollowupAt: timestamp("next_followup_at", { withTimezone: true }),
    followupsSent: integer("followups_sent").notNull().default(0),
    lostReason: text("lost_reason"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("leads_project_phone_unique").on(t.projectId, t.phone),
    index("leads_status_idx").on(t.status),
    index("leads_next_followup_idx").on(t.nextFollowupAt),
  ],
);

export const conversations = pgTable(
  "conversations",
  {
    id: text("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
    leadId: text("lead_id").notNull().references(() => leads.id),
    channel: text("channel").notNull().default("whatsapp"), // whatsapp | call | email
    mode: text("mode").notNull().default("bot"), // bot | human
    // WhatsApp 24h customer-service window: refreshed on every inbound message.
    sessionExpiresAt: timestamp("session_expires_at", { withTimezone: true }),
    botState: jsonb("bot_state").$type<Record<string, unknown>>().default({}),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("conversations_lead_idx").on(t.leadId)],
);

export const messages = pgTable(
  "messages",
  {
    id: text("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
    conversationId: text("conversation_id").notNull().references(() => conversations.id),
    direction: text("direction").notNull(), // in | out
    sender: text("sender").notNull(), // bot | human | lead
    body: text("body"),
    mediaUrl: text("media_url"),
    templateName: text("template_name"),
    waMessageId: text("wa_message_id"),
    waStatus: text("wa_status"), // sent | delivered | read | failed
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("messages_conversation_idx").on(t.conversationId),
    uniqueIndex("messages_wa_id_unique").on(t.waMessageId),
  ],
);

export const activities = pgTable(
  "activities",
  {
    id: text("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
    leadId: text("lead_id").notNull().references(() => leads.id),
    userId: text("user_id").references(() => users.id),
    type: text("type").notNull(), // call | note | status_change | task | system
    outcome: text("outcome"),
    body: text("body"),
    dueAt: timestamp("due_at", { withTimezone: true }),
    completedAt: timestamp("completed_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("activities_lead_idx").on(t.leadId)],
);

export const waTemplates = pgTable("wa_templates", {
  id: text("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  name: text("name").notNull(),
  language: text("language").notNull(), // en | hi
  category: text("category").notNull().default("utility"),
  body: text("body").notNull(),
  purpose: text("purpose").notNull(), // opener | followup_24h | followup_72h | followup_7d | session_resume
  status: text("status").notNull().default("pending"), // pending | approved | rejected
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

// Raw inbound archive: idempotency backbone + replay/debugging. Store first, process async.
export const webhookEvents = pgTable(
  "webhook_events",
  {
    id: text("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
    source: text("source").notNull(), // meta_leadgen | whatsapp | email
    externalId: text("external_id").notNull(),
    payload: jsonb("payload").$type<Record<string, unknown>>().notNull(),
    processedAt: timestamp("processed_at", { withTimezone: true }),
    error: text("error"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("webhook_events_source_external_unique").on(t.source, t.externalId)],
);
