import { HELP, reply } from "../server/engine.js";
import { env, json, parse, read, same, signed } from "./_lib.js";

/** Meta calls this once to confirm the webhook address. */
export function GET(request) {
  const q = new URL(request.url).searchParams, token = env("WHATSAPP_VERIFY_TOKEN");
  if (!token || q.get("hub.mode") !== "subscribe" || !same(q.get("hub.verify_token"), token)) return new Response("Forbidden", { status: 403 });
  return new Response(q.get("hub.challenge") ?? "", { headers: { "content-type": "text/plain" } });
}

/** WhatsApp Business webhook: replies to each message with a verdict. Messages are not stored or logged. */
export async function POST(request) {
  const token = env("WHATSAPP_TOKEN"), phone = env("WHATSAPP_PHONE_NUMBER_ID"), secret = env("WHATSAPP_APP_SECRET");
  if (!token || !phone || !secret) return json({ error: "The WhatsApp bot is not set up." }, 503);
  const body = await read(request, 3_000_000);
  if (!body || !signed(secret, body, request.headers.get("x-hub-signature-256"))) return json({ error: "Not from WhatsApp." }, 401);
  const values = (parse(body)?.entry ?? []).flatMap((e) => e.changes ?? []).map((c) => c.value);
  const messages = values.filter((v) => String(v?.metadata?.phone_number_id) === phone).flatMap((v) => v.messages ?? []);
  await Promise.all(messages.map(async (m) => {
    const text = m.text?.body ?? m.image?.caption ?? "";
    const res = await fetch(`https://graph.facebook.com/${env("WHATSAPP_API_VERSION") || "v27.0"}/${phone}/messages`, {
      method: "POST",
      headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
      body: JSON.stringify({ messaging_product: "whatsapp", to: m.from, context: { message_id: m.id }, type: "text", text: { preview_url: false, body: text ? reply(text) : HELP } }),
    }).catch(() => null);
    if (!res?.ok) console.error("WhatsApp reply failed with status", res?.status ?? "network error");
  }));
  return json({ ok: true });
}
