import { looksLikeRawMail, parseMail, splitMbox, type ParsedMail } from "./engine/mail.ts";
import { readChat } from "./connect/chat.ts";
import { unzip } from "./zip.ts";
import { textDraft, type Draft } from "./store.ts";

export const MAX_MBOX = 1000;
const MAX_BYTES = 80 * 1024 * 1024;

export const fromMail = (m: ParsedMail): Draft => ({
  source: "mail", fromName: m.fromName, fromEmail: m.fromEmail, replyTo: m.replyTo, subject: m.subject, text: m.text,
  links: m.links, attachments: m.attachments, authFailures: m.authFailures, date: m.date ?? new Date().toISOString(),
});

export const isImage = (f: File) => f.type.startsWith("image/");

/** Reads bytes one-to-one into a string, so each part can be decoded with its own charset later. */
async function binary(f: Blob): Promise<string> {
  // TextDecoder("iso-8859-1") is really windows-1252 and would remap 0x80-0x9f.
  const b = new Uint8Array(await f.arrayBuffer());
  const out: string[] = [];
  for (let i = 0; i < b.length; i += 32768) out.push(String.fromCharCode(...b.subarray(i, i + 32768)));
  return out.join("");
}

/** Pasted text: understands a full message source as well as plain words. */
export function readPaste(text: string): Draft {
  if (!looksLikeRawMail(text)) return textDraft(text);
  const latin1 = Array.from(new TextEncoder().encode(text), (b) => String.fromCharCode(b)).join("");
  return fromMail(parseMail(latin1));
}

export async function readMailFile(f: File): Promise<Draft[]> {
  if (/\.msg$/i.test(f.name)) throw new Error("Outlook .msg files can't be read. In Outlook, save the message as .eml instead.");
  if (f.size > MAX_BYTES) throw new Error("That file is over 80 MB. Export a smaller folder or label and try again.");
  if (/\.zip$/i.test(f.name) || f.type === "application/zip") {
    const chat = (await unzip(await f.arrayBuffer(), (n) => /\.txt$/i.test(n)))[0];
    const drafts = chat && readChat(new TextDecoder().decode(chat.data), MAX_MBOX);
    if (drafts?.length) return drafts;
    throw new Error("That zip isn't a WhatsApp chat export.");
  }
  const raw = await binary(f);
  if (/\.mbox$/i.test(f.name) || /^From \S+.*\d{4}/.test(raw)) {
    const parts = splitMbox(raw, MAX_MBOX);
    if (parts.length) return parts.map((p) => fromMail(parseMail(p)));
  }
  if (looksLikeRawMail(raw)) return [fromMail(parseMail(raw))];
  if (/\.(txt|text)$/i.test(f.name) || f.type === "text/plain") {
    const text = await f.text();
    const chat = readChat(text, MAX_MBOX);
    return chat.length > 1 ? chat : [textDraft(text)];
  }
  throw new Error(`${f.name} isn't an email, a mailbox or an image.`);
}
