import { z } from "zod";
import { config } from "../config.ts";
import { normalizePhone } from "../domain/phone.ts";

const parsedLeadSchema = z.object({
  name: z.string().nullable(),
  phone: z.string().nullable(),
  email: z.string().nullable(),
  portal: z.enum(["99acres", "magicbricks", "housing", "other"]).default("other"),
  projectHint: z.string().nullable(),
  message: z.string().nullable(),
});

export type ParsedLeadEmail = z.infer<typeof parsedLeadSchema>;

/**
 * One Haiku prompt handles lead-alert emails from all three portals — beats brittle
 * per-portal regexes. Falls back to regex extraction when no API key is configured.
 */
export async function parseLeadEmail(subject: string, body: string): Promise<ParsedLeadEmail> {
  if (!config.ANTHROPIC_API_KEY) return regexFallback(subject, body);

  const res = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: {
      "x-api-key": config.ANTHROPIC_API_KEY,
      "anthropic-version": "2023-06-01",
      "content-type": "application/json",
    },
    body: JSON.stringify({
      model: "claude-haiku-4-5-20251001",
      max_tokens: 500,
      system:
        "You extract real-estate buyer leads from Indian property portal notification emails (99acres, MagicBricks, Housing.com). " +
        'Reply with ONLY a JSON object: {"name": string|null, "phone": string|null, "email": string|null, ' +
        '"portal": "99acres"|"magicbricks"|"housing"|"other", "projectHint": string|null, "message": string|null}. ' +
        "projectHint is the property/project name the buyer asked about. No prose, no markdown fences.",
      messages: [{ role: "user", content: `Subject: ${subject}\n\n${body.slice(0, 6000)}` }],
    }),
  });

  if (!res.ok) {
    console.error(`[emailParser] Claude API ${res.status}: ${await res.text()}`);
    return regexFallback(subject, body);
  }

  const data = (await res.json()) as { content?: { type: string; text?: string }[] };
  const text = data.content?.find((c) => c.type === "text")?.text ?? "";
  try {
    const cleaned = text.replace(/^```(?:json)?\s*|\s*```$/g, "").trim();
    return parsedLeadSchema.parse(JSON.parse(cleaned));
  } catch (err) {
    console.error("[emailParser] unparseable LLM output:", text, err);
    return regexFallback(subject, body);
  }
}

function regexFallback(subject: string, body: string): ParsedLeadEmail {
  const text = `${subject}\n${body}`;
  const phoneMatch = text.match(/(?:\+91[\s-]?)?[6-9]\d{4}[\s-]?\d{5}/);
  const emailMatch = text.match(/[\w.+-]+@[\w-]+\.[\w.]+/);
  const portal = /99\s?acres/i.test(text)
    ? ("99acres" as const)
    : /magic\s?bricks/i.test(text)
      ? ("magicbricks" as const)
      : /housing\.com/i.test(text)
        ? ("housing" as const)
        : ("other" as const);
  return {
    name: null,
    phone: phoneMatch ? normalizePhone(phoneMatch[0]) : null,
    email: emailMatch?.[0] ?? null,
    portal,
    projectHint: null,
    message: null,
  };
}
