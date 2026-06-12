import { Hono } from "hono";
import { serveStatic } from "hono/bun";
import { getSignedCookie, setSignedCookie } from "hono/cookie";
import { config } from "./config.ts";
import { leadsRoute } from "./routes/leads.ts";
import { projectsRoute } from "./routes/projects.ts";
import { inboundEmailRoute } from "./routes/inboundEmail.ts";
import { whatsappWebhook } from "./integrations/whatsapp/webhook.ts";
import { leadgenWebhook } from "./integrations/meta/leadgenWebhook.ts";
import { isWhatsAppLive } from "./integrations/whatsapp/client.ts";
import { startBoss, QUEUES } from "./jobs/queue.ts";
import { runAutoResponse } from "./jobs/autoResponse.ts";
import { runFollowups } from "./jobs/followups.ts";

const app = new Hono();

app.get("/health", (c) =>
  c.json({ ok: true, whatsapp: isWhatsAppLive ? "live" : "stub", time: new Date().toISOString() }),
);

// ── Webhooks (authenticated by signature/shared key, NOT by session) ──────────
app.route("/webhooks/whatsapp", whatsappWebhook);
app.route("/webhooks/meta/leadgen", leadgenWebhook);
app.route("/webhooks/email", inboundEmailRoute);

// ── Session auth: single shared login (Phase 0). Skipped entirely when AUTH_PASSWORD unset. ──
const SESSION_COOKIE = "gf_session";

app.post("/api/login", async (c) => {
  if (!config.AUTH_PASSWORD) return c.json({ ok: true, auth: "disabled" });
  const { password } = (await c.req.json()) as { password?: string };
  if (password !== config.AUTH_PASSWORD) return c.json({ error: "wrong password" }, 401);
  await setSignedCookie(c, SESSION_COOKIE, "ok", config.AUTH_SECRET, {
    httpOnly: true,
    sameSite: "Lax",
    maxAge: 60 * 60 * 24 * 30,
    path: "/",
  });
  return c.json({ ok: true });
});

app.use("/api/*", async (c, next) => {
  if (!config.AUTH_PASSWORD) return next();
  const session = await getSignedCookie(c, config.AUTH_SECRET, SESSION_COOKIE);
  if (session !== "ok") return c.json({ error: "unauthorized" }, 401);
  return next();
});

// ── API ───────────────────────────────────────────────────────────────────────
app.route("/api/leads", leadsRoute);
app.route("/api/projects", projectsRoute);

// ── SPA (client/dist built by `bun run client:build`) ────────────────────────
app.use("/*", serveStatic({ root: "./client/dist" }));
app.get("*", serveStatic({ path: "./client/dist/index.html" }));

// ── Boot ──────────────────────────────────────────────────────────────────────
const boss = await startBoss();
await boss.work(QUEUES.autoResponse, async (jobs) => {
  for (const job of jobs) await runAutoResponse(job.data as { leadId: string });
});
await boss.work(QUEUES.followups, async () => {
  await runFollowups();
});

console.log(`GodFather listening on :${config.PORT} (whatsapp: ${isWhatsAppLive ? "LIVE" : "stub"})`);

export default {
  port: config.PORT,
  fetch: app.fetch,
};
