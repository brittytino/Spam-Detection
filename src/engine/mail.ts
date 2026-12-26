/** A small RFC 5322 / MIME reader. Takes a binary (latin-1) string, returns plain text only. */
export interface MailLink {
  href: string;
  label: string;
}
export interface MailAttachment {
  name: string;
  type: string;
}
export interface ParsedMail {
  fromName: string;
  fromEmail: string;
  replyTo: string;
  to: string;
  subject: string;
  date: string | null;
  text: string;
  links: MailLink[];
  attachments: MailAttachment[];
  /** Checks the receiving server recorded as failed: "spf", "dkim", "dmarc". */
  authFailures: string[];
}

const bytes = (bin: string) => Uint8Array.from(bin, (c) => c.charCodeAt(0) & 0xff);

function decodeCharset(bin: string, charset: string): string {
  try {
    return new TextDecoder(charset || "utf-8").decode(bytes(bin));
  } catch {
    return new TextDecoder("utf-8").decode(bytes(bin));
  }
}

const fromBase64 = (s: string) => {
  const clean = s.replace(/[^A-Za-z0-9+/]/g, "");
  try {
    return atob(clean.slice(0, clean.length - (clean.length % 4 === 1 ? 1 : 0)));
  } catch {
    return "";
  }
};
const fromQuoted = (s: string) =>
  s.replace(/=[ \t]*\r?\n/g, "").replace(/=([0-9a-f]{2})/gi, (_, h) => String.fromCharCode(parseInt(h, 16)));

export function decodeHeader(value: string): string {
  const joined = value.replace(/(=\?[^?]+\?[bq]\?[^?]*\?=)\s+(?==\?)/gi, "$1");
  let found = false;
  const out = joined.replace(/=\?([^?*]+)(?:\*[^?]*)?\?([bq])\?([^?]*)\?=/gi, (_, cs, enc, data) => {
    found = true;
    return decodeCharset(enc.toLowerCase() === "b" ? fromBase64(data) : fromQuoted(data.replace(/_/g, " ")), cs);
  });
  // Raw 8-bit header: UTF-8 if the bytes are valid, otherwise leave it alone.
  if (!found && /[\x80-\xff]/.test(out) && !/[\u0100-\uffff]/.test(out)) {
    try {
      return new TextDecoder("utf-8", { fatal: true }).decode(bytes(out)).trim();
    } catch {
      // Already decoded, or latin-1.
    }
  }
  return out.trim();
}

const ENTITIES: Record<string, string> = {
  amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", copy: "©", reg: "®", trade: "™", pound: "£", euro: "€",
  yen: "¥", ndash: "–", mdash: "—", hellip: "…", rsquo: "’", lsquo: "‘", rdquo: "”", ldquo: "“", bull: "•", zwnj: "", middot: "·",
};
const codePoint = (n: number) => (n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : "");
const entities = (s: string) =>
  s.replace(/&(?:#x([0-9a-f]+)|#(\d+)|([a-z]+));?/gi, (all, hex, dec, name) =>
    hex ? codePoint(parseInt(hex, 16)) : dec ? codePoint(+dec) : (ENTITIES[name.toLowerCase()] ?? all),
  );

const stripTags = (s: string) => entities(s.replace(/<[^>]*>/g, " ")).replace(/\s+/g, " ").trim();

export function htmlToText(html: string): { text: string; links: MailLink[] } {
  const links: MailLink[] = [];
  const cleaned = html
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/<(script|style|head|title)\b[\s\S]*?<\/\1\s*>/gi, " ");
  for (const m of cleaned.matchAll(/<a\b[^>]*?\bhref\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))[^>]*>([\s\S]*?)<\/a\s*>/gi)) {
    const href = entities(m[1] ?? m[2] ?? m[3] ?? "").trim();
    if (/^https?:/i.test(href)) links.push({ href, label: stripTags(m[4]) });
  }
  const text = entities(
    cleaned
      .replace(/[ \t\r\n]+/g, " ")
      .replace(/<br\s*\/?>/gi, "\n")
      .replace(/<\/(p|div|tr|h[1-6]|li|table|blockquote)\s*>/gi, "\n")
      .replace(/<\/t[dh]\s*>/gi, " ")
      .replace(/<[^>]*>/g, ""),
  );
  return { text: tidy(text), links };
}

const tidy = (s: string) =>
  s.replace(/\r\n?/g, "\n").replace(/[ \t\u00a0]+/g, " ").replace(/ ?\n ?/g, "\n").replace(/\n{3,}/g, "\n\n").trim();

export type Headers = Record<string, string[]>;

function split(raw: string): [Headers, string] {
  const m = /\r?\n\r?\n/.exec(raw);
  const head = m ? raw.slice(0, m.index) : raw;
  const headers: Headers = Object.create(null);
  for (const line of head.replace(/\r?\n[ \t]+/g, " ").split(/\r?\n/)) {
    const h = /^([\w-]+):\s*(.*)$/.exec(line);
    if (h) (headers[h[1].toLowerCase()] ??= []).push(h[2]);
  }
  return [headers, m ? raw.slice(m.index + m[0].length) : ""];
}

const param = (header: string, name: string) => {
  const m = new RegExp(`\\b${name}\\*?\\s*=\\s*(?:"([^"]*)"|([^;\\s]+))`, "i").exec(header);
  return m ? (m[1] ?? m[2]) : "";
};

export interface Bodies {
  plain: string[];
  html: string[];
  attachments: MailAttachment[];
}

function walk(raw: string, into: Bodies, depth = 0): Headers {
  const [headers, body] = split(raw);
  const type = headers["content-type"]?.[0] ?? "text/plain";
  const disposition = headers["content-disposition"]?.[0] ?? "";
  const boundary = param(type, "boundary");
  if (/^multipart\//i.test(type) && boundary && depth < 8) {
    for (const part of ("\n" + body).split(`\n--${boundary}`).slice(1)) {
      if (part.startsWith("--")) break;
      walk(part.replace(/^[^\n]*\n/, ""), into, depth + 1);
    }
    return headers;
  }
  if (/^message\/rfc822/i.test(type) && depth < 8) {
    walk(body, into, depth + 1);
    return headers;
  }
  const name = decodeHeader(param(disposition, "filename") || param(type, "name"));
  const mime = type.split(";")[0].trim().toLowerCase();
  if (name || /^attachment/i.test(disposition) || !mime.startsWith("text/")) {
    into.attachments.push({ name: name || "unnamed", type: mime });
    return headers;
  }
  const encoding = (headers["content-transfer-encoding"]?.[0] ?? "").trim().toLowerCase();
  const bin = encoding === "base64" ? fromBase64(body) : encoding === "quoted-printable" ? fromQuoted(body) : body;
  into[mime === "text/html" ? "html" : "plain"].push(decodeCharset(bin, param(type, "charset")));
  return headers;
}

export function parseAddress(value: string): { name: string; email: string } {
  const v = decodeHeader(value);
  const m = /^\s*(.*?)\s*<([^<>]*)>/.exec(v);
  if (m) return { name: m[1].replace(/^["']|["']$/g, "").trim(), email: m[2].trim().toLowerCase() };
  return { name: "", email: (/[^\s<>,"]+@[^\s<>,"]+/.exec(v)?.[0] ?? "").toLowerCase() };
}

export const looksLikeRawMail = (s: string) =>
  /^(?:from|to|subject|date|received|return-path|delivered-to|message-id|mime-version|x-[\w-]+):/im.test(s.slice(0, 400)) &&
  /^from:/im.test(s) &&
  /^(?:subject|date|message-id|received):/im.test(s) &&
  /\r?\n\r?\n/.test(s);

export function parseMail(raw: string): ParsedMail {
  const into: Bodies = { plain: [], html: [], attachments: [] };
  return assemble(walk(raw.replace(/^(?:From .*\r?\n|\s+)/, ""), into), into);
}

/** Turns headers (lower-case names) and decoded bodies into a message. */
export function assemble(h: Headers, into: Bodies): ParsedMail {
  const html = htmlToText(into.html.join("\n"));
  const plain = tidy(into.plain.join("\n\n"));
  const from = parseAddress(h.from?.[0] ?? "");
  const when = Date.parse((h.date?.[0] ?? "").replace(/\s*\([^)]*\)\s*$/, ""));
  const auth = [...(h["authentication-results"] ?? []), ...(h["received-spf"] ?? []).map((v) => `spf=${v}`)].join(" ");
  return {
    fromName: from.name,
    fromEmail: from.email,
    replyTo: h["reply-to"] ? parseAddress(h["reply-to"][0]).email : "",
    to: parseAddress(h.to?.[0] ?? "").email,
    subject: decodeHeader(h.subject?.[0] ?? ""),
    date: Number.isNaN(when) ? null : new Date(when).toISOString(),
    text: plain.length >= 20 || !html.text ? plain : html.text,
    links: html.links,
    attachments: into.attachments,
    authFailures: ["spf", "dkim", "dmarc"].filter((k) => new RegExp(`\\b${k}=(?:hard|soft)?fail`, "i").test(auth)),
  };
}

/** Splits an mbox export (Gmail Takeout, Thunderbird, Apple Mail) into raw messages. */
export function splitMbox(raw: string, limit: number): string[] {
  const starts = [...raw.matchAll(/(?:^|\n)From \S+.*\d{4}.*\r?\n(?=[\w-]+:)/g)].map((m) => m.index + (m[0][0] === "\n" ? 1 : 0));
  return starts
    .slice(0, limit)
    .map((s, i) => raw.slice(s, starts[i + 1] ?? raw.length).replace(/^[^\n]*\n/, "").replace(/^>(>*From )/gm, "$1"));
}
