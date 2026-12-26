import { useSyncExternalStore } from "react";
import type { Corrections, Result, Verdict } from "./engine/classify.ts";
import { loadClassifier } from "./engine/load.ts";
import type { MailAttachment, MailLink } from "./engine/mail.ts";
import type { Signal } from "./engine/signals.ts";

export type Folder = "inbox" | "spam" | "trash";
export type Source = "text" | "image" | "mail" | "chat" | "sample";
export interface Draft {
  source: Source;
  fromName: string;
  fromEmail: string;
  replyTo: string;
  subject: string;
  text: string;
  links: MailLink[];
  attachments: MailAttachment[];
  authFailures: string[];
  date: string;
  /** Where it lives in a connected mailbox. */
  remote?: { provider: "gmail" | "outlook"; id: string };
}
export interface Message extends Draft {
  id: string;
  read: boolean;
  folder: Folder;
  /** Where to put it back when restored from the trash. */
  restoreTo: Folder;
  verdict: Verdict;
  probability: number;
  reasons: string[];
  /** What the person said it was, when they disagreed or confirmed. */
  marked?: "spam" | "clean";
}
type Senders = Record<string, "trusted" | "blocked">;
interface State {
  ready: boolean;
  /** False when the browser refuses storage, e.g. some private windows. */
  persistent: boolean;
  messages: Message[];
  corrections: Corrections;
  senders: Senders;
}

let state: State = { ready: false, persistent: true, messages: [], corrections: {}, senders: {} };
const listeners = new Set<() => void>();
const set = (patch: Partial<State>) => {
  state = { ...state, ...patch };
  listeners.forEach((l) => l());
};
export const getState = () => state;
export const useStore = () =>
  useSyncExternalStore((l) => {
    listeners.add(l);
    return () => listeners.delete(l);
  }, getState);

/* ---- IndexedDB ---- */

const sort = (m: Message[]) => m.sort((a, b) => b.date.localeCompare(a.date));

let db: IDBDatabase | null = null;
const done = (tx: IDBTransaction) =>
  new Promise<void>((ok, fail) => {
    tx.oncomplete = () => ok();
    tx.onerror = tx.onabort = () => fail(tx.error);
  });
const all = <T>(r: IDBRequest<T>) => new Promise<T>((ok, fail) => ((r.onsuccess = () => ok(r.result)), (r.onerror = () => fail(r.error))));

const opened = (async () => {
  try {
    db = await new Promise<IDBDatabase>((ok, fail) => {
      const r = indexedDB.open("spam-sentry", 1);
      r.onupgradeneeded = () => {
        r.result.createObjectStore("messages", { keyPath: "id" });
        r.result.createObjectStore("settings");
      };
      r.onsuccess = () => ok(r.result);
      r.onerror = () => fail(r.error);
    });
    const tx = db.transaction(["messages", "settings"]);
    const [messages, corrections, senders] = await Promise.all([
      all<Message[]>(tx.objectStore("messages").getAll()),
      all<Corrections | undefined>(tx.objectStore("settings").get("corrections")),
      all<Senders | undefined>(tx.objectStore("settings").get("senders")),
    ]);
    set({ ready: true, messages: sort(messages), corrections: corrections ?? {}, senders: senders ?? {} });
  } catch {
    set({ ready: true, persistent: false });
  }
})();

async function write(fn: (tx: IDBTransaction) => void) {
  if (!db) return;
  try {
    const tx = db.transaction(["messages", "settings"], "readwrite");
    fn(tx);
    await done(tx);
  } catch {
    set({ persistent: false });
  }
}

/* ---- Scanning ---- */

export const input = (d: Draft) => ({
  text: d.subject ? `${d.subject}\n\n${d.text}` : d.text,
  fromName: d.fromName, fromEmail: d.fromEmail, replyTo: d.replyTo,
  links: d.links, attachments: d.attachments, authFailures: d.authFailures,
});

function senderSignal(d: Draft): Signal[] {
  const known = d.fromEmail && Object.hasOwn(state.senders, d.fromEmail) ? state.senders[d.fromEmail] : null;
  if (known === "blocked") return [{ id: "blocked", label: "You blocked this sender", detail: d.fromEmail, weight: 8, spans: [] }];
  // A forged address shouldn't inherit trust.
  if (known === "trusted" && !d.authFailures.length) return [{ id: "trusted", label: "You trust this sender", detail: d.fromEmail, weight: -5, spans: [] }];
  return [];
}

export async function scan(d: Draft): Promise<Result> {
  await opened;
  return (await loadClassifier()).classify(input(d), state.corrections, senderSignal(d));
}

export const textDraft = (text: string, source: Source = "text"): Draft => ({
  source, text, fromName: "", fromEmail: "", replyTo: "", subject: "", links: [], attachments: [], authFailures: [], date: new Date().toISOString(),
});

export function reasonsOf(r: Result): string[] {
  const fromSignals = r.signals.filter((s) => s.weight > 0).sort((a, b) => b.weight - a.weight).map((s) => s.label);
  return fromSignals.slice(0, 4);
}

/** Scores each message, files it, and returns how many were new. */
export async function addMessages(drafts: Draft[], onProgress?: (n: number) => void): Promise<Message[]> {
  await opened;
  const same = (d: Draft) => d.remote ? `${d.remote.provider}:${d.remote.id}` : `${d.fromEmail}|${d.subject}|${d.text.slice(0, 300)}|${d.source === "mail" || d.source === "chat" ? d.date : ""}`;
  const seen = new Set(state.messages.map(same));
  const added: Message[] = [];
  for (let i = 0; i < drafts.length; i++) {
    const d = drafts[i];
    if (!seen.has(same(d))) {
      seen.add(same(d));
      const r = await scan(d);
      const folder = r.verdict === "spam" ? "spam" : "inbox";
      added.push({ ...d, text: d.text.slice(0, 50_000), id: crypto.randomUUID(), read: false, folder, restoreTo: folder, verdict: r.verdict, probability: r.probability, reasons: reasonsOf(r) });
    }
    if (i % 20 === 19) {
      onProgress?.(i + 1);
      await new Promise((ok) => setTimeout(ok)); // Keep the page responsive on big imports.
    }
  }
  if (added.length) {
    set({ messages: sort([...state.messages, ...added]) });
    await write((tx) => added.forEach((m) => tx.objectStore("messages").put(m)));
  }
  return added;
}

export function update(ids: string[], patch: Partial<Message>) {
  const wanted = new Set(ids);
  const changed: Message[] = [];
  const messages = state.messages.map((m) => {
    if (!wanted.has(m.id)) return m;
    const next = { ...m, ...patch };
    changed.push(next);
    return next;
  });
  set({ messages });
  return write((tx) => changed.forEach((m) => tx.objectStore("messages").put(m)));
}

export const trash = (m: Message) => update([m.id], { folder: "trash", restoreTo: m.folder === "trash" ? m.restoreTo : m.folder });

const GONE = "connect:gone";
/** Mailbox messages deleted here for good, so the next sync doesn't bring them back. */
export const deletedRemotes = (): string[] => { try { return JSON.parse(localStorage.getItem(GONE) ?? "[]"); } catch { return []; } };

export function remove(ids: string[]) {
  const gone = new Set(ids);
  const remotes = state.messages.flatMap((m) => (gone.has(m.id) && m.remote ? [m.remote.id] : []));
  if (remotes.length) localStorage.setItem(GONE, JSON.stringify([...deletedRemotes(), ...remotes].slice(-3000)));
  set({ messages: state.messages.filter((m) => !gone.has(m.id)) });
  return write((tx) => ids.forEach((id) => tx.objectStore("messages").delete(id)));
}

/** Records a verdict from the person, adjusts the word weights, and returns the new result. */
export async function teach(d: Draft, spam: boolean): Promise<Result> {
  const c = await loadClassifier();
  await opened;
  const corrections = c.learn(input(d), spam, state.corrections);
  set({ corrections });
  await write((tx) => tx.objectStore("settings").put(corrections, "corrections"));
  return scan(d);
}

export async function mark(m: Message, spam: boolean) {
  const r = await teach(m, spam);
  const folder: Folder = spam ? "spam" : "inbox";
  await update([m.id], { folder, restoreTo: folder, marked: spam ? "spam" : "clean", probability: r.probability, verdict: r.verdict, reasons: reasonsOf(r) });
}

/** Blocks a sender and moves their mail to spam. Returns a function that undoes both. */
export async function blockSender(email: string): Promise<() => void> {
  const moved = state.messages.filter((m) => m.fromEmail === email && m.folder === "inbox");
  await setSender(email, "blocked");
  for (const m of moved) {
    const r = await scan(m);
    await update([m.id], { folder: "spam", restoreTo: "spam", verdict: r.verdict, probability: r.probability, reasons: reasonsOf(r) });
  }
  return () => {
    void setSender(email, null);
    for (const m of moved) void update([m.id], m);
  };
}

export function setSender(email: string, as: "trusted" | "blocked" | null) {
  const senders = { ...state.senders };
  if (as) senders[email] = as;
  else delete senders[email];
  set({ senders });
  return write((tx) => tx.objectStore("settings").put(senders, "senders"));
}

export function forgetLearning() {
  set({ corrections: {} });
  return write((tx) => tx.objectStore("settings").delete("corrections"));
}

export function eraseEverything() {
  for (const p of ["gmail", "outlook"]) { localStorage.removeItem(`connect:${p}`); sessionStorage.removeItem(`token:${p}`); }
  localStorage.removeItem(GONE);
  set({ messages: [], corrections: {}, senders: {} });
  return write((tx) => {
    tx.objectStore("messages").clear();
    tx.objectStore("settings").clear();
  });
}

/* ---- Backup ---- */

export const exportBackup = () =>
  JSON.stringify({ app: "spam-sentry", version: 1, messages: state.messages, corrections: state.corrections, senders: state.senders });

const isText = (v: unknown): v is string => typeof v === "string";
const FOLDERS = ["inbox", "spam", "trash"];
function validMessage(v: unknown): v is Message {
  const m = v as Message;
  return (
    !!m && typeof m === "object" &&
    [m.id, m.text, m.subject, m.fromName, m.fromEmail, m.replyTo, m.date].every(isText) &&
    ["text", "image", "mail", "chat", "sample"].includes(m.source) && FOLDERS.includes(m.folder) && FOLDERS.includes(m.restoreTo) &&
    ["clean", "unsure", "spam"].includes(m.verdict) && typeof m.probability === "number" && typeof m.read === "boolean" &&
    Array.isArray(m.reasons) && m.reasons.every(isText) && Array.isArray(m.authFailures) && m.authFailures.every(isText) &&
    Array.isArray(m.links) && m.links.every((l) => l && isText(l.href) && isText(l.label)) &&
    Array.isArray(m.attachments) && m.attachments.every((a) => a && isText(a.name) && isText(a.type)) &&
    (m.remote === undefined || (["gmail", "outlook"].includes(m.remote?.provider) && isText(m.remote.id))) &&
    !Number.isNaN(Date.parse(m.date))
  );
}

export async function importBackup(json: string): Promise<number> {
  await opened;
  let data: { app?: string; messages?: unknown[]; corrections?: Corrections; senders?: Senders };
  try {
    data = JSON.parse(json);
  } catch {
    throw new Error("That file isn't a Spam Sentry backup.");
  }
  if (data?.app !== "spam-sentry" || !Array.isArray(data.messages)) throw new Error("That file isn't a Spam Sentry backup.");
  const have = new Set(state.messages.map((m) => m.id));
  const messages = data.messages.filter(validMessage).filter((m) => !have.has(m.id));
  const corrections = { ...Object.fromEntries(Object.entries(data.corrections ?? {}).filter(([, v]) => Number.isFinite(v)).map(([k, v]) => [k, Math.max(-0.6, Math.min(0.6, v))])), ...state.corrections };
  const senders = { ...Object.fromEntries(Object.entries(data.senders ?? {}).filter(([, v]) => v === "trusted" || v === "blocked")), ...state.senders };
  set({ messages: sort([...state.messages, ...messages]), corrections, senders });
  await write((tx) => {
    messages.forEach((m) => tx.objectStore("messages").put(m));
    tx.objectStore("settings").put(corrections, "corrections");
    tx.objectStore("settings").put(senders, "senders");
  });
  return messages.length;
}
