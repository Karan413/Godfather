import { Hono } from "hono";
import { desc, eq } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "../db/index.ts";

export const projectsRoute = new Hono();

projectsRoute.get("/", async (c) => {
  const rows = await db.query.projects.findMany({ orderBy: [desc(schema.projects.createdAt)] });
  return c.json(rows);
});

const projectSchema = z.object({
  name: z.string().min(1),
  slug: z
    .string()
    .min(1)
    .regex(/^[a-z0-9-]+$/),
  developerName: z.string().optional(),
  locality: z.string().optional(),
  city: z.string().optional(),
  reraNumber: z.string().optional(),
  commissionPct: z.string().optional(),
  mandateType: z.enum(["sole", "co"]).optional(),
});

projectsRoute.post("/", async (c) => {
  const parsed = projectSchema.safeParse(await c.req.json());
  if (!parsed.success) return c.json({ error: parsed.error.flatten() }, 400);
  const [project] = await db.insert(schema.projects).values(parsed.data).returning();
  return c.json(project, 201);
});

projectsRoute.patch("/:id", async (c) => {
  const id = c.req.param("id");
  const parsed = projectSchema.partial().safeParse(await c.req.json());
  if (!parsed.success) return c.json({ error: parsed.error.flatten() }, 400);
  const [project] = await db
    .update(schema.projects)
    .set(parsed.data)
    .where(eq(schema.projects.id, id))
    .returning();
  if (!project) return c.json({ error: "not found" }, 404);
  return c.json(project);
});
