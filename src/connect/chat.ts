import type { Draft } from "../store.ts";

// Android: "12/03/26, 10:15 - Name: text"   iPhone: "[12/03/2026, 10:15:20] Name: text"
const LINE = /^\u200e?\[?(\d{1,4})[/.-](\d{1,2})[/.-](\d{1,4}),?\s+(\d{1,2})[:.](\d{2})(?:[:.](\d{2}))?\s*([ap])?\.?\s?m?\.?\]?\s*(?:-\s)?(.*)$/i;
const SKIP = /^\u200e?(?:<media omitted>|<attached: .*>|(?:image|video|audio|sticker|gif|document) omitted|this message was deleted\.?|you deleted this message\.?|null)$/i;

/** Reads a WhatsApp "Export chat" file. Returns nothing if the text isn't one. */
export function readChat(text: string, limit: number): Draft[] {
  const rows: { d: string[]; name: string; text: string }[] = [];
  let open = false;
  for (const line of text.replace(/\r\n?/g, "\n").replace(/[\u202f\u00a0]/g, " ").split("\n")) {
    const m = LINE.exec(line);
    if (m) {
      const colon = m[8].indexOf(": ");
      // No name means a notice such as "Messages are end-to-end encrypted".
      open = colon > 0;
      if (open) rows.push({ d: m.slice(1, 8), name: m[8].slice(0, colon).replace(/^[\u200e~\s]+/, ""), text: m[8].slice(colon + 2) });
    } else if (open && rows.length) rows.at(-1)!.text += `\n${line}`;
  }
  // 13/02 can only be day first, 02/13 only month first. If every date fits both ways, use the reader's own order.
  const monthFirst = rows.some((r) => +r.d[1] > 12) || (!rows.some((r) => +r.d[0] > 12) && /^1\D/.test(new Intl.DateTimeFormat(undefined).format(new Date(2026, 0, 22))));
  return rows
    .map((r) => ({ ...r, text: r.text.replace(/\u200e/g, "").trim() }))
    .filter((r) => r.text.length >= 12 && !SKIP.test(r.text))
    .slice(-limit)
    .flatMap((r) => {
      const [a, b, c, h, min, s, half] = r.d;
      const [y, mo, d] = a.length === 4 ? [+a, +b, +c] : monthFirst ? [+c, +a, +b] : [+c, +b, +a];
      const hour = half ? (+h % 12) + (half.toLowerCase() === "p" ? 12 : 0) : +h;
      const date = new Date(y < 100 ? 2000 + y : y, mo - 1, d, hour, +min, +(s ?? 0));
      if (Number.isNaN(date.getTime())) return [];
      return [{ source: "chat" as const, fromName: r.name, fromEmail: "", replyTo: "", subject: "", text: r.text, links: [], attachments: [], authFailures: [], date: date.toISOString() }];
    });
}
