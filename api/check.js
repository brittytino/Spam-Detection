import { check } from "../server/engine.js";
import { env, json, parse, read, same } from "./_lib.js";

/** POST {"text": "..."} with "Authorization: Bearer <SPAM_SENTRY_API_KEY>". Nothing is stored or logged. */
export async function POST(request) {
  const key = env("SPAM_SENTRY_API_KEY");
  if (!key) return json({ error: "The API is turned off. Set SPAM_SENTRY_API_KEY to turn it on." }, 503);
  if (!same(request.headers.get("authorization"), `Bearer ${key}`)) return json({ error: "Wrong or missing API key." }, 401, { "www-authenticate": "Bearer" });
  const body = await read(request, 200_000);
  if (!body) return json({ error: "Text is too long. The limit is 200 kB." }, 413);
  const text = parse(body)?.text;
  if (typeof text !== "string" || !text.trim()) return json({ error: 'Send JSON such as {"text": "message to check"}.' }, 400);
  return json(check(text));
}
