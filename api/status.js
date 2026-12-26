import { env, json } from "./_lib.js";

/** Tells the Connect page which optional services this deployment has turned on. Never returns a secret. */
export function GET() {
  const telegram = env("TELEGRAM_BOT_TOKEN") && env("TELEGRAM_WEBHOOK_SECRET");
  const whatsapp = env("WHATSAPP_TOKEN") && env("WHATSAPP_PHONE_NUMBER_ID") && env("WHATSAPP_APP_SECRET") && env("WHATSAPP_VERIFY_TOKEN");
  return json({
    telegram: telegram ? { username: env("TELEGRAM_BOT_USERNAME").replace(/^@/, "") } : null,
    whatsapp: whatsapp ? { number: env("WHATSAPP_NUMBER").replace(/\D/g, "") } : null,
    api: !!env("SPAM_SENTRY_API_KEY"),
  });
}
