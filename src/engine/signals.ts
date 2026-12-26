import type { MailLink } from "./mail.ts";
import { INVISIBLE_RE, isDisguised, mixesAlphabets, tokenize } from "./tokenize.ts";

export interface Signal {
  id: string;
  label: string;
  detail: string;
  /** Added to the log-odds. Positive pushes towards spam. */
  weight: number;
  spans: [number, number][];
}

/**
 * Scams written to sound like a friend, a colleague or a parcel notice. When one
 * matches, friendly wording elsewhere can no longer clear the message by itself. The same
 * goes for a sender the person has blocked.
 */
export const SCRIPTED = new Set(["family", "giftcard", "lookalike", "sender", "extortion", "advance", "fee", "job", "blocked"]);

export interface SignalInput {
  text: string;
  fromName?: string;
  fromEmail?: string;
  replyTo?: string;
  links?: MailLink[];
  attachments?: { name: string }[];
  authFailures?: string[];
}

const SHORTENERS = new Set(["bit.ly", "tinyurl.com", "t.co", "goo.gl", "is.gd", "cutt.ly", "rb.gy", "ow.ly", "shorturl.at", "tiny.cc", "rebrand.ly", "t.ly", "s.id", "buff.ly"]);
const RISKY_TLD = /\.(?:top|xyz|icu|click|buzz|cam|rest|monster|cyou|sbs|cfd|bond|quest|lol|zip|mov|gq|tk|ml|cf|ga|vip|shop|live|online|site|support)$/;
const RISKY_FILE = /\.(?:exe|scr|js|jse|vbs|vbe|bat|cmd|com|pif|hta|lnk|iso|img|jar|ps1|msi|docm|xlsm|html?|svg)$/i;

/** Names people impersonate, with the domains that really belong to them. */
const BRANDS: Record<string, string[]> = {
  paypal: ["paypal.com", "paypal.me"], amazon: ["amazon.com", "amazon.co.uk", "amazon.in", "amazon.de", "amazon.ca", "amazonaws.com", "amazon.jobs"],
  apple: ["apple.com", "icloud.com"], microsoft: ["microsoft.com", "microsoftonline.com", "live.com", "office.com", "outlook.com"],
  netflix: ["netflix.com"], google: ["google.com", "gmail.com", "googlemail.com", "google.co.in", "google.co.uk"],
  facebook: ["facebook.com", "facebookmail.com", "fb.com"], instagram: ["instagram.com"], whatsapp: ["whatsapp.com", "whatsapp.net"],
  usps: ["usps.com", "usps.gov"], fedex: ["fedex.com"], dhl: ["dhl.com", "dhl.de", "dhl.co.uk"], ups: ["ups.com"], evri: ["evri.com"],
  coinbase: ["coinbase.com"], binance: ["binance.com"], docusign: ["docusign.com", "docusign.net"], linkedin: ["linkedin.com"],
  chase: ["chase.com"], wellsfargo: ["wellsfargo.com"], hsbc: ["hsbc.com", "hsbc.co.uk", "hsbc.co.in"], hdfc: ["hdfcbank.com", "hdfcbank.net", "hdfc.com"],
  icici: ["icicibank.com"], sbi: ["sbi.co.in", "onlinesbi.sbi", "onlinesbi.com"], irs: ["irs.gov"], hmrc: ["hmrc.gov.uk", "gov.uk"], spotify: ["spotify.com"],
};

const DISPLAY: Record<string, string> = {
  paypal: "PayPal", usps: "USPS", fedex: "FedEx", dhl: "DHL", ups: "UPS", whatsapp: "WhatsApp", docusign: "DocuSign", linkedin: "LinkedIn",
  wellsfargo: "Wells Fargo", hsbc: "HSBC", hdfc: "HDFC", icici: "ICICI", sbi: "SBI", irs: "the IRS", hmrc: "HMRC",
};
const nameOf = (brand: string) => DISPLAY[brand] ?? brand[0].toUpperCase() + brand.slice(1);

const under = (host: string, domain: string) => host === domain || host.endsWith("." + domain);

export function hostOf(url: string): string {
  try {
    return new URL(/^https?:\/\//i.test(url) ? url : `https://${url}`).hostname.toLowerCase().replace(/^www\./, "");
  } catch {
    return "";
  }
}

/** Which brand a hostname imitates, if any: "paypa1-secure.com" gives "paypal". */
export function imitates(host: string): string | null {
  if (!host) return null;
  const parts = host.split(/[.-]/);
  const plain = parts.map((p) => p.replace(/0/g, "o").replace(/1/g, "l").replace(/3/g, "e").replace(/5/g, "s").replace(/rn/g, "m").replace(/vv/g, "w"));
  for (const [brand, real] of Object.entries(BRANDS)) {
    if (real.some((d) => under(host, d))) continue;
    const hit = brand.length <= 4 ? parts.length > 2 && parts.includes(brand) : [...parts, ...plain].some((p) => p === brand || (brand.length >= 6 && p.startsWith(brand)));
    // A bare "brand.<tld>" may be a regional site, so only count it on a risky TLD.
    if (hit && !(parts.length === 2 && parts[0] === brand && !RISKY_TLD.test(host))) return brand;
  }
  return null;
}

const URL_IN_TEXT = /(?:https?:\/\/|www\.)[^\s<>"')\]]+|\b[a-z0-9-]+(?:\.[a-z0-9-]+)+\/[^\s<>"')\]]+|\b[a-z0-9-]+(?:\.[a-z0-9-]+)*\.(?:com|net|org|info|top|xyz|icu|click|shop|online|site|live|ly|cc|vip)\b/gi;

interface Phrase { id: string; label: string; detail: string; weight: number; re: RegExp }

const PHRASES: Phrase[] = [
  { id: "secret", label: "Asks for a password, PIN or code", weight: 1.8,
    detail: "Real companies don't ask you to send these back.",
    re: /\b(?:confirm|verify|update|validate|enter|provide|send|share|reply with|give)\b(?:\s+\w+){0,4}\s+(?:password|passcode|pin|otp|cvv|ssn|social security(?: number)?|card (?:details|number)|bank details|seed phrase|recovery phrase|6[- ]digit code|verification code|login details|billing (?:details|information)|payment (?:details|information|method)|identity|kyc)\b/gi },
  { id: "threat", label: "Threatens to close or lock something", weight: 1.6,
    detail: "A deadline plus a loss is there to stop you checking.",
    re: /\b(?:account|access|card|mailbox|service|profile|wallet|package|parcel|subscription|sim|licen[cs]e|power|electricity)\b[^.!?\n]{0,50}\b(?:suspended|locked|limited|restricted|deactivated|terminated|disabled|blocked|on hold|will be (?:closed|returned|deleted|disconnected|suspended|cut))\b|\b(?:legal action|arrest warrant|final (?:notice|warning))\b/gi },
  { id: "fee", label: "Small fee to release a parcel", weight: 2.4,
    detail: "The common courier scam: the fee is a way to collect your card number.",
    re: /\b(?:parcel|package|delivery|shipment|customs|toll)\b[^\n]{0,90}\b(?:fee|charge|unpaid|payment of|pay)\b|\b(?:incomplete|incorrect|invalid) (?:delivery )?address\b|\bunpaid toll\b|\bredeliver(?:y)? fee\b/gi },
  { id: "prize", label: "Says you've won or been chosen", weight: 1.7,
    detail: "You can't win a draw you didn't enter.",
    re: /\byou(?:'ve| have|r number has|r email has)?\s+(?:been\s+)?(?:won|(?:randomly |specially )?(?:selected|chosen))\b|\b(?:claim|collect) your\s+(?:\w+\s+){0,3}(?:prize|reward|gift|winnings|bonus|refund|iphone|voucher)\b|\blucky winner\b/gi },
  { id: "giftcard", label: "Wants gift cards", weight: 2.2,
    detail: "Gift cards can't be traced or refunded, so they are a scammer's favourite payment.",
    re: /\b(?:buy|purchase|get|send|pick up|need)\b[^.!?\n]{0,40}\bgift ?cards?\b/gi },
  { id: "crypto", label: "Promises returns on crypto or trading", weight: 2.2,
    detail: "Guaranteed returns do not exist.",
    re: /\b(?:guaranteed|daily|weekly|risk[- ]free|double your|triple your)\s+(?:\w+\s+){0,2}(?:profits?|returns?|income|bitcoin|btc|crypto|investment|money)\b|\b(?:earn|make)\s+(?:up to\s+)?[$£€₹]\s?\d[\d,.]*k?\s*(?:\/|per |a |every |each )?\s*(?:day|daily|week|weekly|hour)\b/gi },
  { id: "job", label: "Too-easy job offer", weight: 2.0,
    detail: "Unsolicited, highly paid and no interview. Usually a task scam.",
    re: /\b(?:part[- ]time|remote|online|work from home)\b[^\n]{0,80}\b(?:whatsapp|telegram|no experience|per day|daily pay|a day)\b/gi },
  { id: "family", label: "\"New number\" money request", weight: 2.4,
    detail: "Someone posing as family. Ring the old number first.",
    re: /\b(?:hi|hey|hello)\s+(?:mum|mom|dad|grandma)\b[^\n]{0,120}\b(?:new number|broke|lost my phone|dropped my phone)\b/gi },
  { id: "advance", label: "Unclaimed fortune", weight: 2.4,
    detail: "The advance-fee scam: the money never arrives, the fees keep coming.",
    re: /\b(?:next of kin|unclaimed (?:funds?|inheritance)|beneficiary of|late client|transfer the sum|barrister)\b/gi },
  { id: "extortion", label: "Blackmail wording", weight: 2.8,
    detail: "Sent to millions of addresses. They almost never have anything.",
    re: /\b(?:recorded you|your webcam|hacked your (?:device|account|computer)|send (?:the )?(?:bitcoin|btc)|compromising (?:video|footage))\b/gi },
  { id: "code", label: "One-time code that warns you not to share it", weight: -2.6,
    detail: "Genuine codes say this. Scammers ask for the opposite.",
    re: /\b(?:do not|don't|never)\s+share\s+(?:this|it|your|the)\b[^.\n]{0,40}/gi },
];

export function findSignals(input: SignalInput): Signal[] {
  const { text } = input;
  const out: Signal[] = [];
  const add = (id: string, label: string, detail: string, weight: number, spans: [number, number][] = []) => out.push({ id, label, detail, weight, spans });

  for (const p of PHRASES) {
    const spans = [...text.matchAll(p.re)].map((m): [number, number] => [m.index, m.index + m[0].length]);
    if (spans.length) add(p.id, p.label, p.detail, p.weight, spans);
  }

  const urls = [...text.matchAll(URL_IN_TEXT)]
    .filter((m) => text[m.index - 1] !== "@")
    .map((m) => ({ host: hostOf(m[0].replace(/[.,;:!?]+$/, "")), span: [m.index, m.index + m[0].length] as [number, number] }));
  const targets = [...urls, ...(input.links ?? []).map((l) => ({ host: hostOf(l.href), span: null }))].filter((t) => t.host);
  const where = (test: (h: string) => boolean) => targets.filter((t) => test(t.host));
  const spansOf = (l: typeof targets) => l.flatMap((t) => (t.span ? [t.span] : []));

  const fake = where((h) => imitates(h) !== null);
  if (fake.length) add("lookalike", `Link imitates ${nameOf(imitates(fake[0].host)!)}`, `${fake[0].host} does not belong to them.`, 3.2, spansOf(fake));
  const ip = where((h) => /^\d+\.\d+\.\d+\.\d+$/.test(h));
  if (ip.length) add("ip", "Link goes to a bare IP address", `${ip[0].host} has no domain name behind it.`, 2.2, spansOf(ip));
  const puny = where((h) => h.includes("xn--"));
  if (puny.length) add("punycode", "Link uses lookalike letters", `${puny[0].host} contains characters that imitate ordinary ones.`, 2.2, spansOf(puny));
  const short = where((h) => SHORTENERS.has(h));
  if (short.length) add("shortener", "Shortened link hides where it goes", short[0].host, 1.1, spansOf(short));
  const tld = where((h) => RISKY_TLD.test(h) && !imitates(h));
  if (tld.length) add("tld", "Link uses a domain ending common in spam", tld[0].host, 1.1, spansOf(tld));

  const mismatch = (input.links ?? []).find((l) => {
    const shown = /^\s*(?:https?:\/\/)?(?:www\.)?((?:[a-z0-9-]+\.)+[a-z]{2,})(?:[/\s]|$)/i.exec(l.label)?.[1]?.toLowerCase();
    const real = hostOf(l.href);
    return shown && real && shown.split(".").slice(-2).join(".") !== real.split(".").slice(-2).join(".");
  });
  if (mismatch) add("mismatch", "Link text and destination differ", `Shows ${mismatch.label.slice(0, 40)}, opens ${hostOf(mismatch.href)}.`, 1.5);

  const tokens = tokenize(text);
  const odd = tokens.filter((t) => t.key[0] !== "#" && ((r) => mixesAlphabets(r) || (isDisguised(r) && r.length > 3) || (r.match(INVISIBLE_RE)?.length ?? 0) > 0)(text.slice(t.start, t.end)));
  if (odd.length) add("disguise", "Letters swapped to dodge filters", odd.slice(0, 3).map((t) => text.slice(t.start, t.end)).join(", "), 1.6, odd.map((t) => [t.start, t.end]));

  const words = tokens.filter((t) => t.key[0] !== "#" && t.end - t.start >= 4).map((t) => ({ t, raw: text.slice(t.start, t.end) }));
  const caps = words.filter((w) => w.raw === w.raw.toUpperCase() && w.raw !== w.raw.toLowerCase());
  if (caps.length >= 3 && caps.length / words.length > 0.2) add("caps", "Shouting in capitals", `${caps.length} of ${words.length} longer words`, 0.8, caps.map((c) => [c.t.start, c.t.end]));

  const { fromName = "", fromEmail = "", replyTo = "" } = input;
  const fromHost = fromEmail.split("@")[1] ?? "";
  if (fromHost) {
    const squashed = fromName.toLowerCase().replace(/[^a-z]/g, "");
    const claimed = Object.keys(BRANDS).find((b) => (b.length > 4 ? squashed.includes(b) : new RegExp(`\\b${b}\\b`, "i").test(fromName)));
    if (imitates(fromHost)) add("sender", `Sender address imitates ${nameOf(imitates(fromHost)!)}`, fromEmail, 3);
    else if (claimed && !BRANDS[claimed].some((d) => under(fromHost, d))) add("sender", `Says it's from ${nameOf(claimed)}, but isn't`, fromEmail, 2.4);
    else if (RISKY_TLD.test(fromHost)) add("sendertld", "Sender uses a domain ending common in spam", fromHost, 0.9);
    const replyHost = replyTo.split("@")[1] ?? "";
    if (replyHost && replyHost.split(".").slice(-2).join(".") !== fromHost.split(".").slice(-2).join(".") && /^(?:gmail|outlook|hotmail|yahoo|aol|proton(?:mail)?|mail)\./.test(replyHost))
      add("replyto", "Replies go to a different, free mailbox", replyTo, 1.4);
  }
  if (input.authFailures?.length) add("auth", `Failed ${input.authFailures.map((a) => a.toUpperCase()).join(", ")}`, "The server that received this could not confirm the sender.", input.authFailures.includes("dmarc") ? 1.8 : 0.8);
  const file = input.attachments?.find((a) => RISKY_FILE.test(a.name));
  if (file) add("file", "Attachment type that can run code", file.name, 2);
  return out;
}
