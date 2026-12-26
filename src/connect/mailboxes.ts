/**
 * Gmail and Outlook, called straight from the browser. Tokens stay in this tab
 * (sessionStorage) and expire after about an hour; there is no server in between.
 */
import { useSyncExternalStore } from "react";
import { assemble, htmlToText, type Bodies, type Headers } from "../engine/mail.ts";
import { fromMail } from "../files.ts";
import { addMessages, deletedRemotes, getState, type Draft, type Message } from "../store.ts";

export type Provider = "gmail" | "outlook";
export const NAMES: Record<Provider, string> = { gmail: "Gmail", outlook: "Outlook" };
export interface Preferences { clientId: string; amount: number; auto: boolean; move: boolean }
interface Token { value: string; expires: number; canMove: boolean }

const BUILT_IN: Record<Provider, string> = {
  gmail: import.meta.env.VITE_GOOGLE_CLIENT_ID ?? "",
  outlook: import.meta.env.VITE_MICROSOFT_CLIENT_ID ?? "",
};
export const hasBuiltIn = (p: Provider) => !!BUILT_IN[p];
const ID_SHAPE: Record<Provider, RegExp> = { gmail: /^[\w-]+\.apps\.googleusercontent\.com$/, outlook: /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i };
export const validId = (p: Provider, id: string) => ID_SHAPE[p].test(id.trim());

const listeners = new Set<() => void>();
let version = 0;
const changed = () => { version++; listeners.forEach((l) => l()); };
export const useMailboxes = () => useSyncExternalStore((l) => { listeners.add(l); return () => listeners.delete(l); }, () => version);

const read = <T,>(s: Storage, key: string): T | null => { try { return JSON.parse(s.getItem(key) ?? "null") as T; } catch { return null; } };

export function preferences(p: Provider): Preferences {
  const saved = read<Partial<Preferences>>(localStorage, `connect:${p}`);
  return { amount: 100, auto: false, move: false, ...saved, clientId: saved?.clientId || BUILT_IN[p] };
}
export function setPreferences(p: Provider, patch: Partial<Preferences>) {
  localStorage.setItem(`connect:${p}`, JSON.stringify({ ...preferences(p), ...patch }));
  changed();
}
function token(p: Provider): Token | null {
  const t = read<Token>(sessionStorage, `token:${p}`);
  return t && t.expires > Date.now() + 30_000 ? t : null;
}
export const connected = (p: Provider) => !!token(p);
export const canMove = (p: Provider) => !!token(p)?.canMove;
function forget(p: Provider) { sessionStorage.removeItem(`token:${p}`); changed(); }

export async function disconnect(p: Provider) {
  const t = token(p);
  forget(p);
  if (p === "gmail" && t) await fetch("https://oauth2.googleapis.com/revoke", { method: "POST", body: new URLSearchParams({ token: t.value }) }).catch(() => {});
}

/* ---- Signing in ---- */

const SCOPES = {
  gmail: { read: "https://www.googleapis.com/auth/gmail.readonly", move: "https://www.googleapis.com/auth/gmail.modify" },
  outlook: { read: "https://graph.microsoft.com/Mail.Read", move: "https://graph.microsoft.com/Mail.ReadWrite" },
};
export const redirectUri = () => `${location.origin}/connect`;
const base64url = (b: Uint8Array) => btoa(String.fromCharCode(...b)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const random = () => base64url(crypto.getRandomValues(new Uint8Array(32)));

export async function signIn(p: Provider) {
  const { clientId, move } = preferences(p);
  const pending = { provider: p, state: random(), verifier: random(), move };
  sessionStorage.setItem("signin", JSON.stringify(pending));
  const common = { client_id: clientId, redirect_uri: redirectUri(), scope: SCOPES[p][move ? "move" : "read"], state: pending.state };
  if (p === "gmail") return location.assign(`https://accounts.google.com/o/oauth2/v2/auth?${new URLSearchParams({ ...common, response_type: "token" })}`);
  const challenge = base64url(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(pending.verifier))));
  location.assign(`https://login.microsoftonline.com/common/oauth2/v2.0/authorize?${new URLSearchParams({ ...common, response_type: "code", response_mode: "fragment", code_challenge: challenge, code_challenge_method: "S256" })}`);
}

/** Completes a sign-in when the provider sends the person back. Returns who connected, or null if this isn't a return. */
export async function finishSignIn(): Promise<Provider | null> {
  const answer = new URLSearchParams(location.hash.slice(1) || location.search.slice(1));
  if (!answer.has("state")) return null;
  history.replaceState(history.state, "", "/connect"); // Take the token out of the address bar and history.
  const pending = read<{ provider: Provider; state: string; verifier: string; move: boolean }>(sessionStorage, "signin");
  sessionStorage.removeItem("signin");
  if (!pending || pending.state !== answer.get("state")) throw new Error("That sign-in didn't start here, so it was ignored. Try connecting again.");
  const p = pending.provider;
  if (answer.has("error")) throw new Error(answer.get("error") === "access_denied" ? `${NAMES[p]} wasn't connected because access wasn't granted.` : `${NAMES[p]} refused the sign-in: ${answer.get("error_description") ?? answer.get("error")}`);
  let value = answer.get("access_token"), seconds = Number(answer.get("expires_in")), scope = answer.get("scope") ?? "";
  if (p === "outlook") {
    const res = await fetch("https://login.microsoftonline.com/common/oauth2/v2.0/token", {
      method: "POST",
      body: new URLSearchParams({ client_id: preferences(p).clientId, grant_type: "authorization_code", code: answer.get("code") ?? "", redirect_uri: redirectUri(), code_verifier: pending.verifier }),
    });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(`Outlook refused the sign-in: ${body.error_description?.split("\n")[0] ?? res.status}`);
    ({ access_token: value, expires_in: seconds, scope } = body);
  }
  if (!value) throw new Error(`${NAMES[p]} didn't complete the sign-in. Try again.`);
  // Google lets people untick permissions on its consent screen.
  if (p === "gmail" && !/gmail\.(?:readonly|modify)/.test(scope)) throw new Error("Gmail connected without permission to read mail. Connect again and leave that box ticked.");
  sessionStorage.setItem(`token:${p}`, JSON.stringify({ value, expires: Date.now() + (seconds || 3600) * 1000, canMove: /gmail\.modify|Mail\.ReadWrite/i.test(scope) } satisfies Token));
  changed();
  return p;
}

/* ---- Requests ---- */

async function call<T>(p: Provider, url: string, init: RequestInit = {}): Promise<T> {
  const t = token(p);
  if (!t) { forget(p); throw new Error(`Your ${NAMES[p]} sign-in has expired. Connect again to carry on.`); }
  for (let attempt = 0; ; attempt++) {
    const res = await fetch(url, { ...init, headers: { Authorization: `Bearer ${t.value}`, ...(p === "outlook" && { Prefer: 'IdType="ImmutableId"' }), ...init.headers } });
    if (res.ok) { const s = await res.text(); return (s ? JSON.parse(s) : null) as T; }
    const body = await res.text();
    const busy = res.status === 429 || res.status >= 500 || (res.status === 403 && /rateLimitExceeded/i.test(body));
    if (busy && attempt < 4) { await new Promise((ok) => setTimeout(ok, (Number(res.headers.get("retry-after")) || 2 ** attempt) * 1000)); continue; }
    if (res.status === 401) { forget(p); throw new Error(`Your ${NAMES[p]} sign-in has expired. Connect again to carry on.`); }
    let why = "";
    try { why = JSON.parse(body).error?.message ?? ""; } catch { /* Not JSON. */ }
    throw new Error(`${NAMES[p]} returned an error (${res.status}). ${why}`.trim());
  }
}

async function each<A, B>(items: A[], width: number, fn: (a: A) => Promise<B>, tick: (n: number) => void): Promise<B[]> {
  const out: B[] = new Array(items.length);
  let next = 0, finished = 0;
  await Promise.all(Array.from({ length: Math.min(width, items.length) }, async () => {
    while (next < items.length) { const i = next++; out[i] = await fn(items[i]); tick(++finished); }
  }));
  return out;
}

/* ---- Gmail ---- */

const GMAIL = "https://gmail.googleapis.com/gmail/v1/users/me/messages";
interface GmailPart { mimeType?: string; filename?: string; headers?: { name: string; value: string }[]; body?: { data?: string }; parts?: GmailPart[] }
export interface GmailMessage { id: string; internalDate?: string; payload?: GmailPart }

export function fromGmail(m: GmailMessage): Draft {
  const into: Bodies = { plain: [], html: [], attachments: [] };
  const walk = (part: GmailPart) => {
    const type = part.mimeType ?? "";
    if (part.filename) into.attachments.push({ name: part.filename, type });
    else if (part.body?.data && (type === "text/plain" || type === "text/html")) {
      const bin = atob(part.body.data.replace(/-/g, "+").replace(/_/g, "/"));
      into[type === "text/html" ? "html" : "plain"].push(new TextDecoder().decode(Uint8Array.from(bin, (c) => c.charCodeAt(0))));
    }
    part.parts?.forEach(walk);
  };
  if (m.payload) walk(m.payload);
  const mail = assemble(headerMap(m.payload?.headers), into);
  return { ...fromMail({ ...mail, date: m.internalDate ? new Date(+m.internalDate).toISOString() : mail.date }), remote: { provider: "gmail", id: m.id } };
}
function headerMap(list: { name: string; value: string }[] = []): Headers {
  const h: Headers = Object.create(null);
  for (const { name, value } of list) (h[name.toLowerCase()] ??= []).push(value);
  return h;
}

async function gmailInbox(amount: number, known: Set<string>, tick: (n: number, of: number) => void) {
  const ids: string[] = [];
  let page = "";
  do {
    const r = await call<{ messages?: { id: string }[]; nextPageToken?: string }>("gmail", `${GMAIL}?${new URLSearchParams({ labelIds: "INBOX", maxResults: String(Math.min(100, amount - ids.length)), ...(page && { pageToken: page }) })}`);
    ids.push(...(r.messages ?? []).map((m) => m.id));
    page = r.nextPageToken ?? "";
  } while (page && ids.length < amount);
  const fresh = ids.filter((id) => !known.has(id));
  return each(fresh, 6, async (id) => fromGmail(await call<GmailMessage>("gmail", `${GMAIL}/${id}?format=full`)), (n) => tick(n, fresh.length));
}

/* ---- Outlook ---- */

const GRAPH = "https://graph.microsoft.com/v1.0/me";
type Person = { emailAddress?: { name?: string; address?: string } };
export interface GraphMessage {
  id: string; subject?: string | null; from?: Person | null; replyTo?: Person[]; receivedDateTime?: string; hasAttachments?: boolean;
  body?: { contentType?: string; content?: string }; internetMessageHeaders?: { name: string; value: string }[];
}

export function fromGraph(m: GraphMessage, attachments: { name?: string | null; contentType?: string | null }[] = []): Draft {
  const mail = assemble(headerMap(m.internetMessageHeaders), { plain: [], html: [], attachments: [] });
  const content = m.body?.content ?? "";
  const body = m.body?.contentType?.toLowerCase() === "html" ? htmlToText(content) : { text: content.trim(), links: [] };
  return {
    source: "mail", fromName: m.from?.emailAddress?.name ?? "", fromEmail: (m.from?.emailAddress?.address ?? "").toLowerCase(), replyTo: (m.replyTo?.[0]?.emailAddress?.address ?? "").toLowerCase(),
    subject: m.subject ?? "", ...body, authFailures: mail.authFailures, attachments: attachments.map((a) => ({ name: a.name ?? "unnamed", type: a.contentType ?? "" })),
    date: m.receivedDateTime ? new Date(m.receivedDateTime).toISOString() : new Date().toISOString(), remote: { provider: "outlook", id: m.id },
  };
}

async function outlookInbox(amount: number, known: Set<string>, tick: (n: number, of: number) => void) {
  const found: GraphMessage[] = [];
  let seen = 0;
  let url: string | undefined = `${GRAPH}/mailFolders/inbox/messages?$top=${Math.min(50, amount)}&$orderby=receivedDateTime desc&$select=id,subject,from,replyTo,receivedDateTime,hasAttachments,body,internetMessageHeaders`;
  while (url && seen < amount) {
    const r: { value: GraphMessage[]; "@odata.nextLink"?: string } = await call("outlook", url);
    const page = r.value.slice(0, amount - seen);
    seen += page.length;
    found.push(...page.filter((m) => !known.has(m.id)));
    url = r["@odata.nextLink"];
    // The token is only ever sent to Microsoft Graph.
    if (url && !url.startsWith("https://graph.microsoft.com/")) url = undefined;
    if (page.length && page.every((m) => known.has(m.id))) break;
  }
  return each(found, 4, async (m) => {
    // Attachment names are a bonus: don't lose the message over them.
    const files = m.hasAttachments ? await call<{ value: { name?: string; contentType?: string }[] }>("outlook", `${GRAPH}/messages/${encodeURIComponent(m.id)}/attachments?$select=name,contentType`).catch(() => null) : null;
    return fromGraph(m, files?.value);
  }, (n) => tick(n, found.length));
}

/* ---- What the app uses ---- */

const running = new Map<Provider, Promise<Message[]>>();

/** Fetches mail not seen before, scores it and files it. Changes nothing in the mailbox itself. */
export function sync(p: Provider, tick: (n: number, of: number) => void = () => {}): Promise<Message[]> {
  const job = running.get(p) ?? (async () => {
    const known = new Set([...deletedRemotes(), ...getState().messages.flatMap((m) => (m.remote?.provider === p ? [m.remote.id] : []))]);
    const { amount } = preferences(p);
    return addMessages(await (p === "gmail" ? gmailInbox : outlookInbox)(amount, known, tick));
  })().finally(() => running.delete(p));
  running.set(p, job);
  return job;
}

export const spamFrom = (p: Provider, messages: Message[]) => messages.filter((m) => m.remote?.provider === p && m.folder === "spam");

/** Moves messages to the account's own spam folder. Returns the ones that moved. */
export async function moveToSpam(p: Provider, messages: Message[]): Promise<Message[]> {
  if (p === "gmail") {
    await call("gmail", `${GMAIL}/batchModify`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ ids: messages.map((m) => m.remote!.id), addLabelIds: ["SPAM"], removeLabelIds: ["INBOX"] }) });
    return messages;
  }
  const moved = await each(messages, 4, (m) =>
    call("outlook", `${GRAPH}/messages/${encodeURIComponent(m.remote!.id)}/move`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ destinationId: "junkemail" }) }).then(() => m, () => null), () => {});
  const ok = moved.filter((m) => m !== null);
  if (!ok.length && messages.length) throw new Error("Outlook couldn't move those messages.");
  return ok;
}
