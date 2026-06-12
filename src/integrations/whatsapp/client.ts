// WhatsApp transport abstraction. Cloud API direct today; this interface is the
// swap-point if a quality flag ever forces a BSP fallback (AiSensy) — config change, not rewrite.

import { config, GRAPH_API } from "../../config.ts";

export interface SendResult {
  waMessageId: string;
}

export interface TemplateParams {
  name: string;
  language: string; // "en" | "hi"
  bodyParams?: string[]; // {{1}}, {{2}}, ...
  headerDocumentUrl?: string; // brochure PDF
  headerDocumentFilename?: string;
}

export interface WhatsAppTransport {
  sendTemplate(toE164: string, template: TemplateParams): Promise<SendResult>;
  sendText(toE164: string, body: string): Promise<SendResult>;
  sendDocument(toE164: string, url: string, caption?: string, filename?: string): Promise<SendResult>;
}

class CloudApiTransport implements WhatsAppTransport {
  constructor(
    private accessToken: string,
    private phoneNumberId: string,
  ) {}

  private async post(payload: Record<string, unknown>): Promise<SendResult> {
    const res = await fetch(`${GRAPH_API}/${this.phoneNumberId}/messages`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${this.accessToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ messaging_product: "whatsapp", ...payload }),
    });
    if (!res.ok) {
      const body = await res.text();
      throw new Error(`WhatsApp send failed (${res.status}): ${body}`);
    }
    const data = (await res.json()) as { messages?: { id: string }[] };
    const id = data.messages?.[0]?.id;
    if (!id) throw new Error("WhatsApp send returned no message id");
    return { waMessageId: id };
  }

  sendTemplate(to: string, t: TemplateParams): Promise<SendResult> {
    const components: Record<string, unknown>[] = [];
    if (t.headerDocumentUrl) {
      components.push({
        type: "header",
        parameters: [
          {
            type: "document",
            document: { link: t.headerDocumentUrl, filename: t.headerDocumentFilename ?? "brochure.pdf" },
          },
        ],
      });
    }
    if (t.bodyParams?.length) {
      components.push({
        type: "body",
        parameters: t.bodyParams.map((text) => ({ type: "text", text })),
      });
    }
    return this.post({
      to,
      type: "template",
      template: { name: t.name, language: { code: t.language }, components },
    });
  }

  sendText(to: string, body: string): Promise<SendResult> {
    return this.post({ to, type: "text", text: { body } });
  }

  sendDocument(to: string, url: string, caption?: string, filename?: string): Promise<SendResult> {
    return this.post({ to, type: "document", document: { link: url, caption, filename } });
  }
}

/** Logs instead of sending — used automatically when WA credentials are absent (local dev). */
class StubTransport implements WhatsAppTransport {
  private fake(kind: string, to: string, detail: string): SendResult {
    const id = `stub-${crypto.randomUUID()}`;
    console.log(`[wa-stub] ${kind} -> ${to}: ${detail} (${id})`);
    return { waMessageId: id };
  }
  async sendTemplate(to: string, t: TemplateParams): Promise<SendResult> {
    return this.fake("template", to, `${t.name}/${t.language} ${JSON.stringify(t.bodyParams ?? [])}`);
  }
  async sendText(to: string, body: string): Promise<SendResult> {
    return this.fake("text", to, body);
  }
  async sendDocument(to: string, url: string): Promise<SendResult> {
    return this.fake("document", to, url);
  }
}

export const whatsapp: WhatsAppTransport =
  config.WA_ACCESS_TOKEN && config.WA_PHONE_NUMBER_ID
    ? new CloudApiTransport(config.WA_ACCESS_TOKEN, config.WA_PHONE_NUMBER_ID)
    : new StubTransport();

export const isWhatsAppLive = Boolean(config.WA_ACCESS_TOKEN && config.WA_PHONE_NUMBER_ID);
