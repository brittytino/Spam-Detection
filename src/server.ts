/** The detector for the bots and the API. Bundled into server/engine.js by `npm run build:server`. */
import { Classifier, type Verdict } from "./engine/classify.ts";
import { looksLikeRawMail, parseMail } from "./engine/mail.ts";
import model from "./engine/model.json" with { type: "json" };

let classifier: Classifier | undefined;
export interface Check { verdict: Verdict; probability: number; reasons: { label: string; detail: string }[] }

export function check(text: string): Check {
  classifier ??= new Classifier(model);
  let input: Parameters<Classifier["classify"]>[0] = { text };
  if (looksLikeRawMail(text)) {
    const m = parseMail(Array.from(new TextEncoder().encode(text), (b) => String.fromCharCode(b)).join(""));
    input = { ...m, text: `${m.subject}\n\n${m.text}` };
  }
  const r = classifier.classify(input);
  const reasons = r.signals.filter((s) => s.weight > 0).sort((a, b) => b.weight - a.weight).map(({ label, detail }) => ({ label, detail }));
  return { verdict: r.verdict, probability: Math.round(r.probability * 1000) / 1000, reasons };
}

const LEAD: Record<Verdict, string> = {
  spam: "🔴 This looks like spam. Don't tap links, reply or pay.",
  unsure: "🟡 Unsure. Check with the sender through a number or site you already know.",
  clean: "🔵 Nothing here stands out as spam. Still be careful with anything asking for money or codes.",
};
export const HELP = "Forward or paste a message here and I'll tell you if it looks like a scam. I can only read text, in English.";

/** A chat reply. */
export function reply(text: string): string {
  const r = check(text);
  const why = r.reasons.slice(0, 4).map((x) => `• ${x.label}: ${x.detail}`);
  return [LEAD[r.verdict], `${Math.round(r.probability * 100)}% likely to be spam.`, ...(why.length ? ["", ...why] : [])].join("\n");
}
