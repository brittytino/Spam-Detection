# Connecting other services

Everything here is optional. Replace `https://your-site` with the address the app runs on.

| Service | Who sets it up | Where messages go |
| :--- | :--- | :--- |
| Gmail, Outlook | Anyone, once | From Google or Microsoft straight to the browser |
| WhatsApp chat export, browser extension | Nobody | Stay in the browser |
| Telegram bot, WhatsApp bot, API | Site owner | Through the site's server, not stored or logged by it |

## Quick setup

You create the accounts and copy their keys, and the script does the rest: it checks each key, makes the random secrets, and points the bots at your site.

```bash
npm run setup                             # asks for keys, writes .env.local
# import .env.local in Vercel, then deploy
npm run setup -- link https://your-site   # links Telegram and WhatsApp, tests the API
```

The sections below say where to find each key, and how to do it by hand. `.env.local` holds secrets: git ignores it, so don't share it.

Set environment variables in Vercel under Project → Settings → Environment Variables, then redeploy.

## Gmail

1. In [Google Cloud Console](https://console.cloud.google.com/), create a project and enable the **Gmail API**.
2. Set up the OAuth consent screen as **External**, and add each person's address as a test user.
3. Create an OAuth client ID of type **Web application**, with authorized redirect URI `https://your-site/connect`.
4. Paste the client ID on the Connect page. To set it for every visitor, use the variable `VITE_GOOGLE_CLIENT_ID` instead.

Reading Gmail is a restricted permission. Until Google verifies the app, only the test users you add can connect, and they see a warning first. Opening it to the public needs Google's verification, which can include a paid security assessment.

## Outlook

1. In the [Microsoft Entra admin center](https://entra.microsoft.com/), register an application for **accounts in any organizational directory and personal Microsoft accounts**.
2. Add a redirect URI of type **Single-page application**: `https://your-site/connect`.
3. Under API permissions, add the delegated Microsoft Graph permission `Mail.Read`, and `Mail.ReadWrite` if you want to move spam.
4. Paste the application (client) ID on the Connect page, or set `VITE_MICROSOFT_CLIENT_ID`.

Some workplaces need an administrator to approve the app.

## Telegram bot

1. Message [@BotFather](https://t.me/BotFather), send `/newbot` and copy the token.
2. Set `TELEGRAM_BOT_TOKEN`, `TELEGRAM_BOT_USERNAME`, and `TELEGRAM_WEBHOOK_SECRET` (a long random string of letters and digits you make up).
3. After redeploying, point Telegram at the site:

```bash
curl "https://api.telegram.org/bot<TOKEN>/setWebhook" \
  -d url=https://your-site/api/telegram \
  -d secret_token=<TELEGRAM_WEBHOOK_SECRET> \
  -d 'allowed_updates=["message"]'
```

## WhatsApp bot

WhatsApp gives no app access to personal chats. This is a separate business number that people forward messages to.

1. In [Meta for Developers](https://developers.facebook.com/), create an app and add **WhatsApp**.
2. Set `WHATSAPP_TOKEN` (a permanent system-user token), `WHATSAPP_PHONE_NUMBER_ID`, `WHATSAPP_APP_SECRET`, `WHATSAPP_NUMBER` (with country code), and `WHATSAPP_VERIFY_TOKEN` (any random string).
3. For the setup script, also copy the app ID and the WhatsApp Business account ID. By hand: after redeploying, set the webhook to `https://your-site/api/whatsapp` with the same verify token, and subscribe to `messages`.

Check Meta's current pricing and its policy on bots before opening it to the public. `WHATSAPP_API_VERSION` changes the API version from the default, `v27.0`.

## API

Set `SPAM_SENTRY_API_KEY` to a long random string.

```bash
curl https://your-site/api/check \
  -H "Authorization: Bearer $SPAM_SENTRY_API_KEY" \
  -H "Content-Type: application/json" \
  -d '{"text": "Your parcel is on hold. Pay the fee at usps-redelivery.top/pay"}'
```

```json
{ "verdict": "spam", "probability": 0.999, "reasons": [{ "label": "Link imitates USPS", "detail": "usps-redelivery.top does not belong to them." }] }
```

`verdict` is `spam`, `unsure` or `clean`. Raw email source works too. The limit is 200 kB per request.
