/**
 * Sets up the optional connections.
 *
 *   npm run setup                              asks for keys, checks them, writes .env.local
 *   npm run setup -- link https://your-site    after deploying: points Telegram and WhatsApp at the site
 *
 * Press Enter to skip a service. Keys go only to the service they belong to and to .env.local, which git ignores.
 */
import { randomBytes } from "node:crypto";
import { chmodSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { createInterface } from "node:readline";
import { parseEnv } from "node:util";

const FILE = new URL("../.env.local", import.meta.url);
const saved = existsSync(FILE) ? parseEnv(readFileSync(FILE, "utf8")) : {};
const secret = () => randomBytes(24).toString("hex");
const GRAPH = `https://graph.facebook.com/${saved.WHATSAPP_API_VERSION || "v27.0"}`;
let failures = 0;
const good = (m) => console.log(`  ✓ ${m}`);
const bad = (m) => { failures++; console.log(`  ✗ ${m}`); };

/** Calls a service. Errors carry the service's own message and never the address, which can contain a token. */
async function ask(url, options = {}) {
  let res;
  try { res = await fetch(url, { ...options, signal: AbortSignal.timeout(20_000) }); } catch { throw new Error("couldn't be reached. Check your connection."); }
  const body = await res.json().catch(() => ({}));
  if (!res.ok || body.ok === false) throw new Error(body.description ?? body.error?.message ?? (typeof body.error === "string" ? body.error : `answered with status ${res.status}`));
  return body;
}
const post = (url, fields, headers = {}) => ask(url, { method: "POST", body: new URLSearchParams(fields), headers });

async function collect() {
  const lines = createInterface({ input: process.stdin });
  const answers = lines[Symbol.asyncIterator]();
  const env = { ...saved };
  const question = async (name, label, shape = /./) => {
    for (;;) {
      process.stdout.write(`  ${label}${saved[name] ? " [Enter keeps the saved one]" : ""}: `);
      const { value = "", done } = await answers.next();
      const v = value.trim();
      if (!v || done) return env[name] ?? "";
      if (shape.test(v)) return (env[name] = v);
      console.log("  That doesn't look right. Try again, or press Enter to skip.");
    }
  };
  console.log("Press Enter to skip anything. docs/connect.md says where to find each key.\n\nGmail");
  await question("VITE_GOOGLE_CLIENT_ID", "Google client ID", /^[\w-]+\.apps\.googleusercontent\.com$/);
  console.log("\nOutlook");
  await question("VITE_MICROSOFT_CLIENT_ID", "Microsoft client ID", /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i);
  console.log("\nTelegram bot");
  if (await question("TELEGRAM_BOT_TOKEN", "Bot token from @BotFather", /^\d+:[\w-]{30,}$/)) {
    env.TELEGRAM_WEBHOOK_SECRET ||= secret();
    try {
      env.TELEGRAM_BOT_USERNAME = (await ask(`https://api.telegram.org/bot${env.TELEGRAM_BOT_TOKEN}/getMe`)).result.username;
      good(`Token works. Your bot is @${env.TELEGRAM_BOT_USERNAME}`);
    } catch (e) { bad(`Telegram: ${e.message}`); }
  }
  console.log("\nWhatsApp bot");
  if (await question("WHATSAPP_TOKEN", "Permanent access token")) {
    await question("WHATSAPP_PHONE_NUMBER_ID", "Phone number ID", /^\d+$/);
    await question("WHATSAPP_BUSINESS_ACCOUNT_ID", "WhatsApp Business account ID", /^\d+$/);
    await question("WHATSAPP_APP_ID", "App ID", /^\d+$/);
    await question("WHATSAPP_APP_SECRET", "App secret", /^[0-9a-f]+$/i);
    env.WHATSAPP_VERIFY_TOKEN ||= secret();
    try {
      const phone = await ask(`${GRAPH}/${env.WHATSAPP_PHONE_NUMBER_ID}?fields=display_phone_number`, { headers: { authorization: `Bearer ${env.WHATSAPP_TOKEN}` } });
      env.WHATSAPP_NUMBER = String(phone.display_phone_number ?? "").replace(/\D/g, "");
      good(`Token works for +${env.WHATSAPP_NUMBER}`);
    } catch (e) { bad(`WhatsApp: ${e.message}`); }
  }
  env.SPAM_SENTRY_API_KEY ||= secret();
  lines.close();
  writeFileSync(FILE, Object.entries(env).filter(([, v]) => v).map(([k, v]) => `${k}=${JSON.stringify(v)}`).join("\n") + "\n", { mode: 0o600 });
  chmodSync(FILE, 0o600);
  console.log(`\nSaved to .env.local, with an API key made for you.
Next:
  1. In Vercel: Project, Settings, Environment Variables, import .env.local, then deploy.
  2. Run: npm run setup -- link https://your-site`);
}

async function link(address) {
  let site;
  try { site = new URL(address); } catch { /* Handled below. */ }
  if (site?.protocol !== "https:") throw new Error("Give the site's address, for example: npm run setup -- link https://your-site.vercel.app");
  const env = saved;
  console.log(`Linking ${site.origin}\n`);
  let status;
  try { status = await ask(`${site.origin}/api/status`); good("Site is up"); }
  catch (e) { bad(`Site: ${e.message} Deploy first, and turn off Vercel's deployment protection for this address.`); return; }
  if (env.TELEGRAM_BOT_TOKEN) {
    try {
      if (!status.telegram) throw new Error("the site doesn't have the Telegram variables. Add them in Vercel and redeploy.");
      const bot = `https://api.telegram.org/bot${env.TELEGRAM_BOT_TOKEN}`;
      await post(`${bot}/setWebhook`, { url: `${site.origin}/api/telegram`, secret_token: env.TELEGRAM_WEBHOOK_SECRET, allowed_updates: '["message"]' });
      good(`Telegram linked. Message https://t.me/${env.TELEGRAM_BOT_USERNAME}`);
    } catch (e) { bad(`Telegram: ${e.message}`); }
  }
  if (env.WHATSAPP_TOKEN) {
    try {
      if (!status.whatsapp) throw new Error("the site doesn't have the WhatsApp variables. Add them in Vercel and redeploy.");
      await post(`${GRAPH}/${env.WHATSAPP_APP_ID}/subscriptions`, {
        object: "whatsapp_business_account", callback_url: `${site.origin}/api/whatsapp`, verify_token: env.WHATSAPP_VERIFY_TOKEN, fields: "messages", access_token: `${env.WHATSAPP_APP_ID}|${env.WHATSAPP_APP_SECRET}`,
      });
      await post(`${GRAPH}/${env.WHATSAPP_BUSINESS_ACCOUNT_ID}/subscribed_apps`, {}, { authorization: `Bearer ${env.WHATSAPP_TOKEN}` });
      good(`WhatsApp linked. Message https://wa.me/${env.WHATSAPP_NUMBER}`);
    } catch (e) { bad(`WhatsApp: ${e.message}`); }
  }
  if (env.SPAM_SENTRY_API_KEY) {
    try {
      const r = await ask(`${site.origin}/api/check`, { method: "POST", headers: { authorization: `Bearer ${env.SPAM_SENTRY_API_KEY}`, "content-type": "application/json" }, body: JSON.stringify({ text: "Pay the redelivery fee for your parcel at usps-redelivery.top/pay" }) });
      if (r.verdict !== "spam") throw new Error("gave an unexpected answer.");
      good("API works");
    } catch (e) { bad(`API: ${e.message}`); }
  }
  if (env.VITE_GOOGLE_CLIENT_ID || env.VITE_MICROSOFT_CLIENT_ID) console.log(`\n  Gmail and Outlook: add ${site.origin}/connect as the redirect address in Google Cloud and Microsoft Entra.`);
}

try {
  if (process.argv[2] === "link") await link(process.argv[3]);
  else await collect();
} catch (e) { bad(e.message); }
process.exitCode = failures ? 1 : 0;
