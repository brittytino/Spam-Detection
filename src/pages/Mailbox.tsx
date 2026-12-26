import { ArchiveRestore, ArrowLeft, Paperclip, ShieldAlert, ShieldCheck, Trash2, Upload } from "lucide-react";
import { Link } from "react-router";
import { useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import { ResultView, Tag } from "../components/Verdict.tsx";
import type { Result } from "../engine/classify.ts";
import { hostOf } from "../engine/signals.ts";
import { isImage, MAX_MBOX, readMailFile } from "../files.ts";
import { samples } from "../samples.ts";
import { addMessages, blockSender, input, mark, remove, scan, setSender, trash, update, useStore, type Folder, type Message } from "../store.ts";
import { messageOf, toast } from "../toast.ts";

const FOLDERS: [Folder, string][] = [["inbox", "Inbox"], ["spam", "Spam"], ["trash", "Trash"]];
const PAGE = 60;
const day = new Intl.DateTimeFormat(undefined, { day: "numeric", month: "short" });
const time = new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" });
const full = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" });
const when = (iso: string) => { const d = new Date(iso); return d.toDateString() === new Date().toDateString() ? time.format(d) : day.format(d); };
const titleOf = (m: Message) => m.subject || m.text.slice(0, 80) || "(empty)";
const whoOf = (m: Message) => m.fromName || m.fromEmail || (m.source === "image" ? "From a screenshot" : "Pasted text");

function Reader({ m, onClose }: { m: Message; onClose(): void }) {
  const { corrections, senders } = useStore();
  const [result, setResult] = useState<Result | null>(null);
  useEffect(() => {
    let live = true;
    scan(m).then((r) => live && setResult(r), () => live && toast("The detector couldn't load", { bad: true }));
    return () => { live = false; };
  }, [m, corrections, senders]);
  const sender = m.fromEmail ? senders[m.fromEmail] : undefined;
  const act = (spam: boolean) => { onClose(); void mark(m, spam).then(() => toast(spam ? "Moved to spam. It will learn from this." : "Moved to inbox. It will learn from this.")); };
  return (
    <article className="reader">
      <div className="tools">
        <button className="icon back" onClick={onClose} aria-label="Back to the list"><ArrowLeft /></button>
        {m.folder === "trash" ? (
          <>
            <button className="btn ghost" onClick={() => { onClose(); void update([m.id], { folder: m.restoreTo }); toast("Restored"); }}><ArchiveRestore /> Restore</button>
            <button className="btn ghost" onClick={() => { if (confirm("Delete this message for good?")) { onClose(); void remove([m.id]); } }}><Trash2 /> Delete for good</button>
          </>
        ) : (
          <>
            {m.folder === "spam" ? <button className="btn ghost" onClick={() => act(false)}><ShieldCheck /> Not spam</button> : <button className="btn ghost" onClick={() => act(true)}><ShieldAlert /> Spam</button>}
            <button className="btn ghost" onClick={() => { const from = m.folder; onClose(); void trash(m); toast("Moved to trash", { undo: () => void update([m.id], { folder: from }) }); }}><Trash2 /> Delete</button>
          </>
        )}
      </div>
      <h2>{titleOf(m)}</h2>
      <dl>
        <div><dt>From</dt><dd>{whoOf(m)}{m.fromName && m.fromEmail && <span> {m.fromEmail}</span>}</dd></div>
        {m.replyTo && m.replyTo !== m.fromEmail && <div><dt>Replies to</dt><dd>{m.replyTo}</dd></div>}
        <div><dt>Date</dt><dd>{full.format(new Date(m.date))}</dd></div>
        {m.links.length > 0 && <div><dt>Links to</dt><dd>{[...new Set(m.links.map((l) => hostOf(l.href)))].slice(0, 8).join(", ")}</dd></div>}
        {m.attachments.length > 0 && <div><dt>Attached</dt><dd>{m.attachments.map((a) => a.name).join(", ")}</dd></div>}
      </dl>
      {m.fromEmail && (
        <div className="teach">
          <span>{sender === "trusted" ? "You trust this sender." : sender === "blocked" ? "You blocked this sender." : "This sender:"}</span>
          {sender ? <button onClick={() => setSender(m.fromEmail, null)}>Undo</button> : <><button onClick={() => setSender(m.fromEmail, "trusted")}>Always trust</button><button onClick={() => { onClose(); void blockSender(m.fromEmail).then((undo) => toast(`Blocked ${m.fromEmail}`, { undo })); }}>Block</button></>}
        </div>
      )}
      {result && <ResultView result={result} text={input(m).text} />}
    </article>
  );
}

export default function Mailbox() {
  const { messages, ready, persistent } = useStore();
  const [folder, setFolder] = useState<Folder>("inbox");
  const [query, setQuery] = useState("");
  const [limit, setLimit] = useState(PAGE);
  const [openId, setOpenId] = useState<string | null>(null);
  const [busy, setBusy] = useState("");
  const picker = useRef<HTMLInputElement>(null);
  const listEl = useRef<HTMLUListElement>(null);
  const q = useDeferredValue(query.trim().toLowerCase());
  const list = useMemo(
    () => messages.filter((m) => m.folder === folder && (!q || `${m.fromName} ${m.fromEmail} ${m.subject} ${m.text}`.toLowerCase().includes(q))),
    [messages, folder, q],
  );
  const current = messages.find((m) => m.id === openId && m.folder === folder);
  const count = (f: Folder) => messages.filter((m) => m.folder === f).length;

  const choose = (m: Message) => { setOpenId(m.id); if (!m.read) void update([m.id], { read: true }); };
  const go = (f: Folder) => { setFolder(f); setOpenId(null); setLimit(PAGE); };

  async function bring(files: File[]) {
    try {
      setBusy("Opening");
      const read = await Promise.allSettled(files.filter((f) => !isImage(f)).map(readMailFile));
      const drafts = read.flatMap((r) => (r.status === "fulfilled" ? r.value : []));
      const failed = read.find((r) => r.status === "rejected");
      if (failed) toast(messageOf(failed.reason), { bad: true });
      else if (!read.length) toast("Screenshots go on the Check page", { bad: true });
      if (!drafts.length) return;
      const added = await addMessages(drafts, (n) => setBusy(`Checked ${n} of ${drafts.length}`));
      const spam = added.filter((m) => m.folder === "spam").length;
      const dupes = drafts.length - added.length;
      toast(`${added.length} added, ${spam} of them spam${dupes ? `. ${dupes} were already here` : ""}${drafts.length >= MAX_MBOX ? `. Only the first ${MAX_MBOX} were read` : ""}`);
    } catch (e) {
      toast(messageOf(e), { bad: true });
    } finally {
      setBusy("");
    }
  }
  async function loadSamples() {
    try { await addMessages(samples()); } catch { toast("The detector couldn't load. Check your connection.", { bad: true }); }
  }
  const step = (e: React.KeyboardEvent) => {
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
    const rows = [...listEl.current!.querySelectorAll("button")];
    const next = rows[rows.indexOf(document.activeElement as HTMLButtonElement) + (e.key === "ArrowDown" ? 1 : -1)];
    if (next) { e.preventDefault(); next.focus(); }
  };

  const importer = (
    <>
      <button className="btn" disabled={!!busy} onClick={() => picker.current?.click()}><Upload /> {busy || "Add email files"}</button>
      <input ref={picker} type="file" hidden multiple accept=".eml,.mbox,.txt,.zip,message/rfc822" onChange={(e) => { void bring([...(e.target.files ?? [])]); e.target.value = ""; }} />
    </>
  );
  if (!ready) return <main className="page" aria-busy="true" />;
  return (
    <main className="page wide" onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); void bring([...e.dataTransfer.files]); }}>
      <div className="heading"><h1>Mailbox</h1>{messages.length > 0 && importer}</div>
      {!persistent && <p className="hint">This browser isn't letting the page save anything, so messages will be gone when you close it.</p>}
      {messages.length === 0 ? (
        <div className="empty">
          <h2>Nothing here yet</h2>
          <p>Add .eml files, or an .mbox export from Gmail Takeout, Apple Mail or Thunderbird. Each message is checked and filed into Inbox or Spam.</p>
          <div className="actions"><Link className="btn" to="/connect">Connect Gmail or Outlook</Link>{importer}<button className="btn ghost" onClick={loadSamples}>Load sample messages</button></div>
        </div>
      ) : (
        <div className={current ? "mailbox reading" : "mailbox"}>
          <div className="listing">
            <div className="folders" role="group" aria-label="Folders">
              {FOLDERS.map(([f, name]) => <button key={f} aria-pressed={folder === f} onClick={() => go(f)}>{name} <span>{count(f)}</span></button>)}
            </div>
            <input id="search" type="search" placeholder={`Search ${folder}`} aria-label={`Search ${folder}`} value={query} onChange={(e) => { setQuery(e.target.value); setLimit(PAGE); }} />
            {folder === "trash" && list.length > 0 && !q && (
              <button className="link" onClick={() => { if (confirm(`Delete ${list.length} messages for good?`)) { setOpenId(null); void remove(list.map((m) => m.id)); } }}>Empty trash</button>
            )}
            {list.length === 0 && <p className="none">{q ? `No matches for “${query.trim()}” in ${folder}.` : `${FOLDERS.find(([f]) => f === folder)![1]} is empty.`}</p>}
            <ul ref={listEl} onKeyDown={step}>
              {list.slice(0, limit).map((m) => (
                <li key={m.id}>
                  <button className={m.read ? "" : "unread"} aria-current={m.id === openId} onClick={() => choose(m)}>
                    <span className="who">{whoOf(m)}</span>
                    <time dateTime={m.date}>{when(m.date)}</time>
                    <span className="subject">{titleOf(m)}</span>
                    {m.attachments.length > 0 && <Paperclip aria-label="Has attachment" />}
                    <Tag verdict={m.marked === "spam" ? "spam" : m.marked === "clean" ? "clean" : m.verdict} />
                    <span className="why">{m.reasons[0] ?? (m.subject ? m.text.slice(0, 90) : "")}</span>
                  </button>
                </li>
              ))}
            </ul>
            {list.length > limit && <button className="btn ghost more" onClick={() => setLimit(limit + PAGE)}>Show {Math.min(PAGE, list.length - limit)} more</button>}
          </div>
          <div className="pane">{current ? <Reader key={current.id} m={current} onClose={() => setOpenId(null)} /> : <p className="none">Choose a message to see why it was filed here.</p>}</div>
        </div>
      )}
    </main>
  );
}
