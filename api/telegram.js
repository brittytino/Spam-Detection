import { HELP, reply } from "../server/engine.js";
import { env, json, parse, read, same } from "./_lib.js";

/** Telegram webhook: replies to each message with a verdict. Messages are not stored or logged. */
export async function POST(request) {
  const token = env("TELEGRAM_BOT_TOKEN"), secret = env("TELEGRAM_WEBHOOK_SECRET");
  if (!token || !secret) return json({ error: "The Telegram bot is not set up." }, 503);
  if (!same(request.headers.get("x-telegram-bot-api-secret-token"), secret)) return json({ error: "Not from Telegram." }, 401);
  const body = await read(request, 500_000);
  const message = body && parse(body)?.message;
  // In groups the bot stays quiet, so it never replies to people who didn't ask.
  if (message?.chat?.type === "private") {
    const text = message.text ?? message.caption ?? "";
    const answer = !text || /^\/(start|help)\b/.test(text) ? HELP : reply(text);
    // Replying through the webhook response saves a second request.
    return json({ method: "sendMessage", chat_id: message.chat.id, text: answer, link_preview_options: { is_disabled: true } });
  }
  return json({ ok: true });
}
