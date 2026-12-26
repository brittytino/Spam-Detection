import { useEffect, useRef, useState } from "react";
import { labelOf } from "../engine/classify.ts";
import { eraseEverything, exportBackup, forgetLearning, importBackup, setSender, useStore } from "../store.ts";
import { messageOf, toast } from "../toast.ts";

interface InstallPrompt extends Event { prompt(): Promise<void> }

/** Opens the selected text in Spam Sentry. The text travels after "#", which browsers never send to a server. */
const bookmark = () => `javascript:(()=>{const t=String(getSelection()).slice(0,8000);window.open(${JSON.stringify(`${location.origin}/scan`)}+(t?"#t="+encodeURIComponent(t):""),"_blank","noopener")})()`;

export default function Settings() {
  const { messages, corrections, senders } = useStore();
  const [install, setInstall] = useState<InstallPrompt | null>(null);
  const button = useRef<HTMLAnchorElement>(null);
  const picker = useRef<HTMLInputElement>(null);
  useEffect(() => {
    button.current?.setAttribute("href", bookmark()); // React refuses javascript: links, and this one is meant to be dragged.
    const ready = (e: Event) => { e.preventDefault(); setInstall(e as InstallPrompt); };
    addEventListener("beforeinstallprompt", ready);
    return () => removeEventListener("beforeinstallprompt", ready);
  }, []);
  const learned = Object.entries(corrections).filter(([, v]) => Math.abs(v) > 0.02).sort((a, b) => Math.abs(b[1]) - Math.abs(a[1]));
  const people = Object.entries(senders).sort();

  function download() {
    const url = URL.createObjectURL(new Blob([exportBackup()], { type: "application/json" }));
    Object.assign(document.createElement("a"), { href: url, download: "spam-sentry-backup.json" }).click();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
  }
  async function restore(f?: File) {
    if (!f) return;
    try { toast(`Backup restored: ${await importBackup(await f.text())} new messages`); }
    catch (e) { toast(messageOf(e), { bad: true }); }
  }

  return (
    <main className="page settings">
      <h1>Settings</h1>
      <section>
        <h2>Check from any page</h2>
        <div>
          <p>Drag this button to your bookmarks bar. Select text in your webmail, press it, and the text opens here already checked.</p>
          <a ref={button} className="btn" onClick={(e) => { e.preventDefault(); toast("Drag this to your bookmarks bar"); }}>Check in Spam Sentry</a>
        </div>
      </section>
      <section>
        <h2>Install it</h2>
        <div>
          <p>Works offline once installed. On Android you can also send texts and screenshots here from the Share menu.</p>
          {install ? <button className="btn" onClick={() => { void install.prompt(); setInstall(null); }}>Install Spam Sentry</button> : <p className="hint">Use your browser's menu: “Install” or “Add to Home Screen”.</p>}
        </div>
      </section>
      <section>
        <h2>Senders</h2>
        <div>
          {people.length === 0 ? <p>Senders you trust or block from the mailbox appear here.</p> : (
            <ul className="people">{people.map(([email, as]) => <li key={email}><span>{email}</span><b>{as === "trusted" ? "Trusted" : "Blocked"}</b><button className="link" onClick={() => setSender(email, null)}>Remove</button></li>)}</ul>
          )}
        </div>
      </section>
      <section>
        <h2>What it learned from you</h2>
        <div>
          {learned.length === 0 ? <p>When you tell it a verdict was wrong, it adjusts how much those words count. Nothing learned yet.</p> : (
            <>
              <p>Your answers changed the weight of {learned.length} words and phrases. The biggest changes:</p>
              <p className="learned">{learned.slice(0, 14).map(([k, v]) => <span key={k} className={v > 0 ? "spam" : "clean"}>{labelOf(k)} <b>{v > 0 ? "more spammy" : "less spammy"}</b></span>)}</p>
              <button className="btn ghost" onClick={() => { if (confirm("Forget everything it learned from your answers?")) { void forgetLearning(); toast("Back to the original detector"); } }}>Forget all of it</button>
            </>
          )}
        </div>
      </section>
      <section>
        <h2>Your data</h2>
        <div>
          <p>{messages.length} {messages.length === 1 ? "message" : "messages"} saved in this browser. A backup includes your messages, senders and what it learned.</p>
          <div className="actions">
            <button className="btn ghost" onClick={download}>Download backup</button>
            <button className="btn ghost" onClick={() => picker.current?.click()}>Restore backup</button>
            <button className="btn danger" onClick={() => { if (confirm("Delete every saved message, sender, learned word and connection from this browser?")) { void eraseEverything(); toast("Everything deleted"); } }}>Delete everything</button>
            <input ref={picker} type="file" hidden accept="application/json,.json" onChange={(e) => { void restore(e.target.files?.[0]); e.target.value = ""; }} />
          </div>
        </div>
      </section>
    </main>
  );
}
