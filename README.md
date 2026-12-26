# Spam Sentry

Check a text, a screenshot or an email for scams. The detector runs entirely in the browser: no server, no account, no API keys.

Live: https://mail-spam-detection.vercel.app

## What it does

- **Check** pasted text, images (OCR), `.eml` files or raw email source, and see which parts led to the verdict
- **Mailbox** that sorts `.eml` files or an `.mbox` export (up to 1,000 messages) into Inbox and Spam, with search, trash and undo
- **Learns** on the device when you correct a verdict, and lets you trust or block senders
- **Reports** on how much of your mail is spam, who sends it and what gives it away
- **Works offline**, installs as an app, accepts shares on Android, and has a bookmark button for checking selected text on any page
- **Backup and restore** as a single file

## Run it

Needs Node.js 22.18 or newer.

```bash
npm ci
npm run dev        # development server
npm run build      # type-check and build to dist/
npm run preview    # serve dist/ with the headers and rewrites from vercel.json
npm test           # detector and mail parser tests
npm run lint
```

`npm run test:e2e` drives the built app in Chromium. It needs Playwright, which isn't a project dependency: `npm i --no-save playwright && npx playwright install chromium`.

## Deploy

Import the repository in Vercel and deploy. `vercel.json` has every setting, there are no environment variables, and it is a static site, so it fits the free plan. If you use another domain, change the `og:image` address in `index.html`.

## How the detector works

A message gets a score from two parts, added together:

1. **Word model** (`src/engine/model.json`, 62 kB gzipped): logistic regression over 14,000 words and word pairs, trained on 30,156 public emails and texts.
2. **Rule checks** (`src/engine/signals.ts`): lookalike domains, mismatched links, forged senders, parcel fees, gift cards and other current scams.

On 3,845 held-out messages it catches 94.4% of spam and wrongly flags 1.2% of genuine mail. The limits: it is English only, and those messages are mostly from the 2000s. The newer rule checks are covered by hand-written examples in the tests, not by that score. See [training/README.md](training/README.md) to reproduce it.

## Layout

| Path | Contents |
| :--- | :--- |
| `src/engine/` | Tokeniser, word model, rule checks, email parser |
| `src/scene/` | The Three.js scene on the landing page |
| `src/pages/`, `src/components/` | Interface |
| `src/store.ts` | Messages and settings, kept in IndexedDB |
| `training/` | Training and evaluation scripts |

## License

[MIT](LICENSE)
