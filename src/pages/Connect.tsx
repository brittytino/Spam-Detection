import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { Link } from "react-router";
import { buildExtension } from "../connect/extension.ts";
import { canMove, connected, disconnect, finishSignIn, hasBuiltIn, moveToSpam, NAMES, preferences, redirectUri, setPreferences, signIn, spamFrom, sync, useMailboxes, validId, type Provider } from "../connect/mailboxes.ts";
import { readMailFile } from "../files.ts";
import { addMessages, update, useStore } from "../store.ts";
import { messageOf, toast } from "../toast.ts";

const GUIDE = "https://github.com/brittytino/browser-spam-scam-detector/blob/main/docs/connect.md";
interface Status { telegram: { username: string } | null; whatsapp: { number: string } | null; api: boolean }

function Service({ name, state, on, children }: { name: string; state: string; on?: boolean; children: ReactNode }) {
  return <section className={on ? "service on" : "service"} aria-label={name}><header><h2>{name}</h2><span>{state}</span></header><div>{children}</div></section>;
}

const SETUP: Record<Provider, ReactNode[]> = {
  gmail: ["In Google Cloud Console, create a project and turn on the Gmail API.", "Set up the consent screen and add your own address as a test user.", "Create an OAuth client ID of type “Web application”."],
  outlook: ["In the Microsoft Entra admin center, register a new application.", "Allow personal Microsoft accounts as well as work accounts.", "Add a redirect address of type “Single-page application”."],
};

function MailService({ p, blurb }: { p: Provider; blurb: string }) {
  useMailboxes();
  const { messages } = useStore();
  const id = useId();
  const pref = preferences(p);
  const on = connected(p);
  const [busy, setBusy] = useState("");
  const [draftId, setDraftId] = useState(pref.clientId);
  const name = NAMES[p];
  const spam = spamFrom(p, messages);

  async function run() {
    setBusy(`Reading ${name}`);
    try {
      const added = await sync(p, (n, of) => setBusy(`Fetched ${n} of ${of}`));
      toast(added.length ? `${added.length} new messages, ${added.filter((m) => m.folder === "spam").length} of them spam` : "No new messages");
    } catch (e) { toast(messageOf(e), { bad: true }); }
    setBusy("");
  }
  async function move() {
    if (!confirm(`Move ${spam.length} ${spam.length === 1 ? "message" : "messages"} to the spam folder in your ${name} account?`)) return;
    setBusy("Moving");
    try {
      const moved = await moveToSpam(p, spam);
      // They now live in the account's spam folder, so stop offering to move them.
      await Promise.all(moved.map((m) => update([m.id], { remote: undefined })));
      toast(`${moved.length} moved to spam in ${name}${moved.length < spam.length ? `, ${spam.length - moved.length} failed` : ""}`);
    } catch (e) { toast(messageOf(e), { bad: true }); }
    setBusy("");
  }

  return (
    <Service name={name} state={on ? "Connected" : pref.clientId ? "Ready to connect" : "Needs a client ID"} on={on}>
      <p>{blurb}</p>
      {!hasBuiltIn(p) && !on && (
        <details>
          <summary>{pref.clientId ? "Change client ID" : "One-time setup"}</summary>
          <ol>{SETUP[p].map((s, i) => <li key={i}>{s}</li>)}<li>Use this redirect address: <code>{redirectUri()}</code></li><li>Paste the client ID here. It isn't a secret, and it's saved in this browser.</li></ol>
          <form className="field" onSubmit={(e) => { e.preventDefault(); if (!validId(p, draftId)) return toast(`That doesn't look like a ${p === "gmail" ? "Google" : "Microsoft"} client ID`, { bad: true }); setPreferences(p, { clientId: draftId.trim() }); toast("Client ID saved"); }}>
            <label htmlFor={`${id}c`}>Client ID</label>
            <input id={`${id}c`} value={draftId} onChange={(e) => setDraftId(e.target.value)} autoComplete="off" spellCheck={false} />
            <button className="btn ghost">Save client ID</button>
          </form>
          <p><a href={GUIDE}>Step-by-step guide</a></p>
        </details>
      )}
      {pref.clientId && (
        <>
          <div className="field">
            <label htmlFor={`${id}n`}>How much to check</label>
            <select id={`${id}n`} value={pref.amount} onChange={(e) => setPreferences(p, { amount: +e.target.value })}>
              {[25, 100, 250, 500].map((n) => <option key={n} value={n}>Newest {n} messages</option>)}
            </select>
          </div>
          <label className="check"><input type="checkbox" checked={pref.auto} onChange={(e) => setPreferences(p, { auto: e.target.checked })} /><span>Check for new mail every 5 minutes while Spam Sentry is open</span></label>
          <label className="check"><input type="checkbox" checked={pref.move} onChange={(e) => { setPreferences(p, { move: e.target.checked }); if (on && e.target.checked && !canMove(p)) toast(`Connect ${name} again to allow this`); }} /><span>Let me move spam to {name}'s own spam folder. This asks {name} for permission to change mail as well as read it.</span></label>
          <div className="actions">
            {on && <button className="btn" disabled={!!busy} onClick={run}>{busy || "Check my inbox"}</button>}
            {(!on || (pref.move && !canMove(p))) && <button className="btn" disabled={!!busy} onClick={() => void signIn(p).catch((e) => toast(messageOf(e), { bad: true }))}>{on ? "Allow moving spam" : `Connect ${name}`}</button>}
            {on && <button className="btn ghost" onClick={() => { void disconnect(p); toast(`${name} disconnected`); }}>Disconnect</button>}
          </div>
          {on && spam.length > 0 && (
            <div className="found"><span><b>{spam.length} spam</b> found in {name}. <Link to="/mailbox">Look through it</Link></span>
              {pref.move && canMove(p) && <button className="btn" disabled={!!busy} onClick={move}>Move to {name} spam</button>}</div>
          )}
        </>
      )}
    </Service>
  );
}

export default function Connect() {
  const [status, setStatus] = useState<Status | null>(null);
  const chat = useRef<HTMLInputElement>(null);
  const returned = useRef(false);

  useEffect(() => {
    if (!returned.current) {
      returned.current = true;
      finishSignIn().then((p) => p && toast(`${NAMES[p]} connected`), (e) => toast(messageOf(e), { bad: true }));
    }
    const stop = new AbortController();
    fetch("/api/status", { signal: stop.signal }).then((r) => (r.ok ? r.json() : null)).then(setStatus, () => {});
    return () => stop.abort();
  }, []);

  async function importChat(f?: File) {
    if (!f) return;
    try {
      const drafts = await readMailFile(f);
      if (drafts[0]?.source !== "chat") throw new Error("That file isn't a WhatsApp chat export.");
      const added = await addMessages(drafts);
      toast(`${added.length} chat messages checked, ${added.filter((m) => m.folder === "spam").length} look like spam. They're in your mailbox.`);
    } catch (e) { toast(messageOf(e), { bad: true }); }
  }
  async function extension() {
    try {
      const url = URL.createObjectURL(await buildExtension(location.origin));
      Object.assign(document.createElement("a"), { href: url, download: "spam-sentry-extension.zip" }).click();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
    } catch { toast("The extension couldn't be packed. Check your connection.", { bad: true }); }
  }

  const wa = status?.whatsapp, tg = status?.telegram;
  return (
    <main className="page">
      <h1>Connect</h1>
      <p className="lead">Turn on only what you want. Each one works by itself.</p>
      <div className="services">
        <MailService p="gmail" blurb="Reads your newest inbox mail, checks it and files it in your mailbox here. It goes from Google to this browser and nowhere else." />
        <MailService p="outlook" blurb="The same for Outlook.com, Hotmail and Microsoft 365. Mail goes from Microsoft to this browser and nowhere else." />
        <Service name="WhatsApp" state={wa ? "Bot is on" : "Chat import"} on={!!wa}>
          <p>WhatsApp doesn't let any app read your personal chats. To check one, open it in WhatsApp, choose “Export chat” without media, and add the file here. On Android you can also share a message to Spam Sentry once it's installed.</p>
          <div className="actions">
            <button className="btn" onClick={() => chat.current?.click()}>Add exported chat</button>
            <input ref={chat} type="file" hidden accept=".txt,.zip" aria-label="Exported chat" onChange={(e) => { void importChat(e.target.files?.[0]); e.target.value = ""; }} />
            {wa?.number && <a className="btn ghost" href={`https://wa.me/${wa.number}`}>Message the bot</a>}
          </div>
          <p className="hint">{wa ? "What you send the bot passes through WhatsApp and this site's server. It isn't stored here." : <>The site owner can also run a bot you forward messages to. <a href={`${GUIDE}#whatsapp-bot`}>How to set it up</a></>}</p>
        </Service>
        <Service name="Telegram" state={tg ? "Bot is on" : "Not set up"} on={!!tg}>
          <p>Forward a message to the bot and it replies with a verdict and the reasons.</p>
          {tg ? <>{tg.username && <a className="btn" href={`https://t.me/${tg.username}`}>Open the bot</a>}<p className="hint">What you send the bot passes through Telegram and this site's server. It isn't stored here.</p></>
            : <p className="hint">The site owner turns this on with a free bot token. <a href={`${GUIDE}#telegram-bot`}>How to set it up</a></p>}
        </Service>
        <Service name="Browser extension" state="Chrome and Edge">
          <p>Select text on any site, such as WhatsApp Web, Instagram or your webmail, then right-click and choose “Check in Spam Sentry”.</p>
          <button className="btn" onClick={extension}>Download extension</button>
          <details><summary>How to install it</summary><ol><li>Unzip the download.</li><li>Open <code>chrome://extensions</code> and turn on Developer mode.</li><li>Choose “Load unpacked” and pick the unzipped folder.</li></ol></details>
        </Service>
        <Service name="API" state={status?.api ? "On" : "Not set up"} on={status?.api}>
          <p>Check messages from your own app or automation, such as Zapier, Make or n8n.</p>
          <p><code>POST {location.origin}/api/check</code></p>
          <p className="hint">Send <code>{'{"text": "…"}'}</code> with the site owner's API key. Text sent this way is checked on the server and isn't stored. <a href={`${GUIDE}#api`}>Details</a></p>
        </Service>
      </div>
    </main>
  );
}
